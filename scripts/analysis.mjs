// Аналіз: збирає дані з публічних API, генерує до 10 сетапів на добу і веде паперовий журнал.
// Запуск: node scripts/analysis.mjs state.json out.json  (GitHub Actions, раз на 15 хв)
import fs from 'node:fs';
import { archive, learnStep, pred } from './learn.mjs';

const [, , IN = 'state.json', OUT = 'out.json'] = process.argv;
const NOW = Date.now(), H = 36e5, D = 864e5, Q = 15 * 6e4;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const LIST = ['BTC','ETH','SOL','XRP','BNB','ADA','SUI','ZEC','XLM','AVAX','TAO','ONDO','WLD','AAVE','HYPE','NEAR','UNI','LINK','QNT','BCH','LTC','HBAR','TRX','APT','ICP','DOT','MORPHO','SKY','LDO','VVV'];
const CFG = {
  maxDay: 10,          // не більше 10 сетапів на добу (київська доба)
  maxPerRun: 3,        // не більше 3 нових за один запуск
  minScore: 65,        // поріг оцінки (картка + сповіщення)
  // 16.12.2026 (Богдан: «Роби»): живих карток і сповіщень немає, поки модель не пройде бектест (ядро на 180 днях PF 1,04;
  // журнал 65+ PF 0,71 — оцінка працювала навпаки). Усі кандидати йдуть лише в тіньовий журнал.
  live: false,
  shadowMin: 40,       // тіньовий журнал: від цієї оцінки, без сповіщень (з 13.12.2026)
  riskPct: 0.005,      // ризик 0,5% депозиту
  dep0: 945,
  // комісії MEXC Futures (14.12.2026): ліміт (вхід, TP1, TP2) — maker 0%; стоп/беззбиток/вихід за часом — taker 0,02% (стоп-маркет)
  feeMaker: 0, feeTaker: 0.0002,
  tp1R: 1.5, tp2R: 3, tp1Part: 0.3,
  pendingH: 6,         // ліміт живе 6 год
  tradeH: 24,          // відкрита угода закривається за ринком через 24 год
  minStop: 0.008, maxStop: 0.03,
  // тіньовий «короткий вихід» (тактика з відео 13.12): ті самі входи, але TP1 1R (30%, стоп у б/з), TP2 2R, вихід за ринком через 3 год
  alt: { tp1R: 1, tp2R: 2, tp1Part: 0.3, tradeH: 3 },
};

// R угоди з комісіями MEXC: вхід лімітом (maker) на весь номінал; частина TP1 — maker; залишок: TP2 — maker, стоп/беззбиток/час — taker
function calcR(s, part, tp1R, px, why) {
  const L = s.side === 'long' ? 1 : -1, risk = Math.abs(s.entry - s.stop);
  const rRest = L * (px - s.entry) / risk;
  const makerExit = /^TP2/.test(why || '');
  const fee = CFG.feeMaker + part * CFG.feeMaker + (1 - part) * (makerExit ? CFG.feeMaker : CFG.feeTaker);
  return +(part * tp1R + (1 - part) * rRest - fee / (s.stopPct / 100)).toFixed(3);
}

let state = {};
try { state = JSON.parse(fs.readFileSync(IN, 'utf8')); } catch { state = {}; }
state.setups ||= []; state.shadow ||= []; state.pb ||= []; state.wallets ||= null; state.wfill ||= {}; state.moves ||= []; state.log ||= [];
const diag = {};
// стіни зі стаканів (пише server/worker.mjs на сервері); на GitHub Actions файлу немає — чинник просто вимкнений
let WALLS = null;
try { if (process.env.WALLS_FILE) { const w = JSON.parse(fs.readFileSync(process.env.WALLS_FILE, 'utf8')); if (Date.now() - w.t < 15 * 60e3) WALLS = w; } } catch {}
const STRONG = { r: 5, age: 10 }; // «сильна стіна»: ≥ ×5 медіани і стоїть ≥ 10 хв

async function getJ(url, opt = {}, tries = 3) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { ...opt, signal: AbortSignal.timeout(30000) });
      if (r.status === 429) { await sleep(8000); continue; }
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.json();
    } catch (e) { if (i === tries - 1) throw e; await sleep(2000); }
  }
}
const HL = b => getJ('https://api.hyperliquid.xyz/info', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });

// ---------- індикатори ----------
const ema = (a, n) => { const k = 2 / (n + 1); let e = a[0]; const o = [e]; for (let i = 1; i < a.length; i++) { e = a[i] * k + e * (1 - k); o.push(e); } return o; };
function atr(c, n = 14) { let s = 0; const tr = []; for (let i = 1; i < c.length; i++) tr.push(Math.max(c[i].h - c[i].l, Math.abs(c[i].h - c[i - 1].c), Math.abs(c[i].l - c[i - 1].c))); const t = tr.slice(-n); for (const x of t) s += x; return s / t.length; }
function swings(c, k = 3) { const hi = [], lo = []; for (let i = k; i < c.length - k; i++) { let h = true, l = true; for (let j = 1; j <= k; j++) { if (c[i - j].h >= c[i].h || c[i + j].h > c[i].h) h = false; if (c[i - j].l <= c[i].l || c[i + j].l < c[i].l) l = false; } if (h) hi.push({ i, p: c[i].h, t: c[i].t }); if (l) lo.push({ i, p: c[i].l, t: c[i].t }); } return { hi, lo }; }
const to4h = c1 => { const m = new Map(); for (const x of c1) { const k = Math.floor(x.t / (4 * H)) * 4 * H; const y = m.get(k); if (!y) m.set(k, { t: k, o: x.o, h: x.h, l: x.l, c: x.c }); else { y.h = Math.max(y.h, x.h); y.l = Math.min(y.l, x.l); y.c = x.c; } } return [...m.values()].sort((a, b) => a.t - b.t); };
const pct = (arr, v) => arr.length ? arr.filter(x => x < v).length / arr.length : null;
const kyivDay = t => new Date(t + 2 * H).toISOString().slice(0, 10);
const fmt = (x) => +(+x).toPrecision(6);
// режим ринку за денними свічками BTC (такі самі правила, як на головній сторінці)
function regimeCalc(c) {
  const n = c.length; if (n < 61) return null;
  const cl = c.map(x => x.c), last = cl[n - 1];
  let path = 0; for (let i = n - 20; i < n; i++) path += Math.abs(cl[i] - cl[i - 1]);
  const er = path ? Math.abs(last - cl[n - 21]) / path : 0;
  const sma = e => { let t = 0; for (let i = e - 50; i < e; i++) t += cl[i]; return t / 50; };
  const s50 = sma(n), s50p = sma(n - 10);
  const w = c.slice(-30); let hi = -Infinity, lo = Infinity, ih = 0, il = 0;
  w.forEach((x, i) => { if (x.h >= hi) { hi = x.h; ih = i; } if (x.l <= lo) { lo = x.l; il = i; } });
  const sinceExt = Math.min(w.length - 1 - ih, w.length - 1 - il);
  let k = 'mixed';
  if (er < 0.3 && sinceExt >= 7) k = 'range';
  else if (er >= 0.3 && last > s50 && s50 > s50p) k = 'up';
  else if (er >= 0.3 && last < s50 && s50 < s50p) k = 'down';
  return { k, er: +er.toFixed(3), s50: fmt(s50), slope: +((s50 / s50p - 1) * 100).toFixed(2), hi: fmt(hi), lo: fmt(lo), sinceExt, last: fmt(last), t: c[n - 1].t };
}

async function main() {
  // ---------- ринки Hyperliquid ----------
  const [meta, ctxs] = await HL({ type: 'metaAndAssetCtxs' });
  const ctx = {}; meta.universe.forEach((u, i) => { ctx[u.name] = { ...ctxs[i], dec: u.szDecimals }; });
  const COINS = LIST.filter(c => ctx[c] && !meta.universe.find(u => u.name === c)?.isDelisted);
  diag.hl = { ok: true, coins: COINS.length, missing: LIST.filter(c => !COINS.includes(c)) };

  // ---------- режим ринку (BTC, денні свічки Hyperliquid, лише закриті) ----------
  let regime = null;
  try { const k = await HL({ type: 'candleSnapshot', req: { coin: 'BTC', interval: '1d', startTime: NOW - 200 * D, endTime: NOW } }); const d1 = k.map(x => ({ t: x.t, o: +x.o, h: +x.h, l: +x.l, c: +x.c })).filter(x => x.t + D <= NOW); regime = regimeCalc(d1); diag.regime = regime ? regime.k : 'мало даних'; } catch (e) { diag.regime = 'помилка: ' + e.message; }

  // ---------- свічки 1h ----------
  const C1 = {};
  for (const c of COINS) {
    try { const k = await HL({ type: 'candleSnapshot', req: { coin: c, interval: '1h', startTime: NOW - 320 * H, endTime: NOW } }); C1[c] = k.map(x => ({ t: x.t, o: +x.o, h: +x.h, l: +x.l, c: +x.c, v: +x.v })); } catch (e) { diag['c1_' + c] = e.message; }
    await sleep(900);
  }

  // ---------- натовп: Bybit (як у бектесті), резерв OKX ----------
  const crowd = {}; diag.crowd = { src: null, ok: 0, fail: 0 };
  for (const c of COINS) {
    let got = null;
    try { const j = await getJ(`https://api.bybit.com/v5/market/account-ratio?category=linear&symbol=${c}USDT&period=1d&limit=200`, {}, 1); const l = (j.result?.list || []).map(x => +x.buyRatio).reverse(); if (l.length > 30) { got = { v: l[l.length - 1], p: pct(l.slice(0, -1), l[l.length - 1]), src: 'Bybit' }; } } catch {}
    if (!got) try { const j = await getJ(`https://www.okx.com/api/v5/rubik/stat/contracts/long-short-account-ratio?ccy=${c}&period=1D`, {}, 1); const l = (j.data || []).map(x => { const r = +x[1]; return r / (1 + r); }).reverse(); if (l.length > 30) got = { v: l[l.length - 1], p: pct(l.slice(0, -1), l[l.length - 1]), src: 'OKX' }; } catch {}
    if (got) { crowd[c] = got; diag.crowd.ok++; diag.crowd.src = diag.crowd.src || got.src; if (diag.crowd.src !== got.src) diag.crowd.src = 'Bybit+OKX'; } else diag.crowd.fail++;
    await sleep(250);
  }

  // ---------- ETF (DefiLlama) ----------
  const etf = {};
  try { const fl = await getJ('https://etfs.llama.fi/flows'); for (const g of ['bitcoin', 'ethereum']) { const s = fl.filter(x => x.gecko_id === g).sort((a, b) => a.day < b.day ? -1 : 1); const l = s[s.length - 1]; if (l) etf[g === 'bitcoin' ? 'BTC' : 'ETH'] = { day: l.day.slice(0, 10), v: +l.total_flow_usd || 0, v5: s.slice(-5).reduce((p, x) => p + (+x.total_flow_usd || 0), 0), v3: s.slice(-3).reduce((p, x) => p + (+x.total_flow_usd || 0), 0), streak: (() => { let k = 0; const sg = Math.sign(+s[s.length - 1].total_flow_usd || 0); for (let i = s.length - 1; i >= 0 && sg && Math.sign(+s[i].total_flow_usd || 0) === sg; i--) k++; return sg * k; })() }; } diag.etf = { ok: true, ...Object.fromEntries(Object.entries(etf).map(([k, v]) => [k, v.day])) }; } catch (e) { diag.etf = { ok: false, err: e.message }; }

  // ---------- кити і топ-30 ----------
  if (!state.wallets || NOW - state.wallets.t > 6 * H) {
    try {
      const lb = (await getJ('https://stats-data.hyperliquid.xyz/Mainnet/leaderboard')).leaderboardRows.map(r => { const w = {}; for (const [k, v] of r.windowPerformances) w[k] = { pnl: +v.pnl, vlm: +v.vlm }; return { a: r.ethAddress, av: +r.accountValue, w }; });
      const WH = lb.filter(x => x.av >= 1e6 && x.w.month.vlm / x.av < 300).sort((a, b) => b.av - a.av).slice(0, 30).map(x => x.a);
      const TP = lb.filter(x => x.av >= 5e4 && x.w.month.pnl > 0 && x.w.allTime.pnl > 0 && x.w.month.vlm / x.av < 300).sort((a, b) => b.w.month.pnl - a.w.month.pnl).slice(0, 30).map(x => x.a);
      state.wallets = { t: NOW, wh: WH, tp: TP };
    } catch (e) { diag.lb = e.message; }
  }
  const W = state.wallets ? [...new Set([...state.wallets.wh, ...state.wallets.tp])] : [];
  let wok = 0;
  for (const a of W) {
    const st0 = Math.max(NOW - 6 * H, (state.wfill[a]?.t || 0) - 2 * 6e4);
    try {
      let st = st0;
      for (let pg = 0; pg < 3; pg++) {
        const f = await HL({ type: 'userFillsByTime', user: a, startTime: st, endTime: NOW, aggregateByTime: true });
        if (!Array.isArray(f) || !f.length) break;
        f.sort((x, y) => x.time - y.time);
        const seen = new Set(state.wfill[a]?.x || []);
        for (const x of f) {
          if (seen.has(x.tid) || x.coin[0] === '@' || x.coin.includes(':') || x.coin.includes('/')) continue; seen.add(x.tid);
          const s0 = +x.startPosition, sz = +x.sz, e = s0 + (x.side === 'B' ? sz : -sz), opening = Math.abs(e) > Math.abs(s0) || Math.sign(e) !== Math.sign(s0);
          if (opening) state.moves.push({ a, c: x.coin, t: x.time, dir: x.side === 'B' ? 1 : -1, v: +x.px * sz });
        }
        state.wfill[a] = { t: NOW, x: [...seen].slice(-300) };
        if (f.length < 2000) break; st = f[f.length - 1].time + 1;
        await sleep(1000);
      }
      wok++;
    } catch (e) {}
    await sleep(1100);
  }
  state.moves = state.moves.filter(m => m.t > NOW - 24 * H);
  diag.wallets = { ok: wok, all: W.length };

  // ---------- стакани (Hyperliquid) ----------
  const book = {};
  for (const c of COINS) {
    try { const b = await HL({ type: 'l2Book', coin: c }); const bids = b.levels[0].map(x => [+x.px, +x.sz]), asks = b.levels[1].map(x => [+x.px, +x.sz]); const mid = (bids[0][0] + asks[0][0]) / 2; let B = 0, A = 0; for (const [p, q] of bids) if (p >= mid * 0.995) B += p * q; for (const [p, q] of asks) if (p <= mid * 1.005) A += p * q; book[c] = B + A ? B / (B + A) : null; } catch {}
    await sleep(300);
  }

  // ---------- оновити старі сетапи (заповнення, стоп, тейки) ----------
  const need = [...new Set([...state.setups, ...state.shadow, ...state.pb].filter(s => s.st === 'pending' || s.st === 'open').map(s => s.c))];
  const C15 = {};
  for (const c of need) { try { const k = await HL({ type: 'candleSnapshot', req: { coin: c, interval: '15m', startTime: NOW - 2 * D, endTime: NOW } }); C15[c] = k.map(x => ({ t: x.t, o: +x.o, h: +x.h, l: +x.l, c: +x.c })); } catch {} await sleep(800); }
  for (const s of state.setups) { if (s.st === 'pending' || s.st === 'open') { track(s, C15[s.c]); if (C15[s.c]) s.alt = simAlt(s, C15[s.c]); } }
  for (const s of state.shadow) { if (s.st === 'pending' || s.st === 'open') track(s, C15[s.c]); }
  for (const s of state.pb) { if (s.st === 'pending' || s.st === 'open') track(s, C15[s.c]); }

  // перерахунок R закритих угод під комісії MEXC (одноразово, 14.12.2026; було 0,1% номіналу)
  if (state.feeV !== 2) {
    const oldFee = 0.001; let n = 0;
    for (const s of [...state.setups, ...state.shadow]) {
      if (s.st !== 'closed' || s.exit == null) continue;
      s.R = calcR(s, s.part || 0, CFG.tp1R, +s.exit, s.res); n++;
      const a = s.alt;
      if (a && a.st === 'closed' && a.exit != null) {
        let part = a.part;
        if (part == null) { // старі записи не зберігали частку TP1 — відновлюємо зі старого R
          const L = s.side === 'long' ? 1 : -1, rr = L * (+a.exit - s.entry) / Math.abs(s.entry - s.stop), f = oldFee / (s.stopPct / 100);
          const r0 = rr - f, r3 = 0.3 * CFG.alt.tp1R + 0.7 * rr - f;
          part = Math.abs(r3 - a.R) < Math.abs(r0 - a.R) ? 0.3 : 0;
        }
        a.R = calcR(s, part, CFG.alt.tp1R, +a.exit, a.res); a.part = part;
      }
    }
    state.feeV = 2; diag.feeMigrated = n;
  }
  // mfe/mae для закритих угод без них (до 6 угод за запуск, свічки 15m Hyperliquid)
  let bf = 0;
  for (const s of [...state.setups, ...state.shadow]) {
    if (bf >= 6) break;
    if (s.st !== 'closed' || s.mfe != null || !s.tf || !s.tc) continue;
    try { const k = await HL({ type: 'candleSnapshot', req: { coin: s.c, interval: '15m', startTime: s.tf, endTime: s.tc } }); replayExc(s, k.map(x => ({ t: x.t, o: +x.o, h: +x.h, l: +x.l, c: +x.c }))); bf++; } catch {}
    await sleep(800);
  }
  diag.mfeBackfill = bf;

  // ---------- нові сетапи ----------
  const today = kyivDay(NOW);
  const todayN = state.setups.filter(s => kyivDay(s.t) === today).length;
  const cand = [];
  for (const c of COINS) {
    const c1 = C1[c]; if (!c1 || c1.length < 200) continue;
    if (state.setups.some(s => s.c === c && (s.st === 'pending' || s.st === 'open'))) continue;
    if (state.setups.some(s => s.c === c && NOW - s.t < 4 * H)) continue;
    const r = evalCoin(c, c1); if (r) cand.push(r);
  }
  cand.sort((a, b) => b.score - a.score);
  // самонавчання: прогноз моделі (кандидат у тіні або активна) для кожного кандидата
  const LA = state.learn && state.learn.active, LC = state.learn && state.learn.cand;
  for (const x of cand) { if (LA) { x.lpA = pred(LA, x); x.lpAV = LA.v; } if (LC) { x.lpC = pred(LC, x); x.lpCV = LC.v; } }
  const room = Math.max(0, Math.min(CFG.maxPerRun, CFG.maxDay - todayN));
  const ACT = state.learn && state.learn.active;
  const picked = !CFG.live ? [] : ACT
    ? cand.filter(x => x.lpA >= ACT.thr).sort((a, b) => b.lpA - a.lpA).slice(0, room).map(x => (x.why.push(`обрано моделлю самонавчання v${ACT.v}: прогноз ${x.lpA > 0 ? '+' : ''}${x.lpA}R (поріг ${ACT.thr}R)`), x))
    : cand.filter(x => x.score >= CFG.minScore).slice(0, room);
  for (const p of picked) state.setups.push(p);
  // тіньовий журнал (з 13.12.2026): усі інші кандидати з оцінкою ≥ 40 — без сповіщень і без денного ліміту,
  // щоб через 2 тижні порівняти результат за діапазонами оцінки (40–49 / 50–64 / 65+)
  let shAdded = 0;
  for (const x of cand) {
    if (picked.includes(x) || (x.score < CFG.shadowMin && !(LA && x.lpA >= LA.thr) && !(LC && x.lpC >= LC.thr))) continue;
    if (state.shadow.some(s => s.c === x.c && (s.st === 'pending' || s.st === 'open' || NOW - s.t < 4 * H))) continue;
    state.shadow.push({ ...x, id: 'S-' + x.id, shadow: true }); shAdded++;
  }
  diag.shadow = { added: shAdded, active: state.shadow.filter(s => s.st === 'pending' || s.st === 'open').length };
  diag.walls = WALLS ? { t: WALLS.t, coins: Object.keys(WALLS.coins).length, reject: diag.wallReject || 0 } : 'немає (GitHub)';
  diag.scan = { cand: cand.length, best: cand.slice(0, 5).map(x => `${x.c} ${x.side} ${x.score}`), today: todayN + picked.length, added: picked.length };

  // ---------- ВІДКАТ У ТРЕНДІ (тіньовий журнал PB, з 15.12.2026) ----------
  // Ідея Богдана (4 шорти SUI 13–15.12): ринок падає, максимуми не оновлюються, полка / 1-й захист, золота лінія, ETF у мінусі, BTC падає.
  // Бектест 15.12 (claude/backtest-2026-12-15-pullback-trend.md): ретест 1г ведмежого OB + нижчі максимуми — PF 1,39 проти 1,20 у «сліпого» шорту,
  // але не пройшов правило (вер–жов 1,10 / 0,77). Тому лише тінь: без карток і сповіщень; записуємо всі чинники, щоб навчання показало, що працює.
  diag.pb = { cand: 0, added: 0, gate: {} };
  try {
    const btc4 = C1.BTC ? to4h(C1.BTC.filter(x => x.t + H <= NOW)) : null;
    let btcDir = 0;
    if (btc4 && btc4.length >= 55) { const cl = btc4.map(x => x.c), a = ema(cl, 20), b = ema(cl, 50), L = cl.length - 1; btcDir = a[L] < b[L] ? -1 : a[L] > b[L] ? 1 : 0; }
    diag.pb.btc = btcDir;
    const gate = (k) => { diag.pb.gate[k] = (diag.pb.gate[k] || 0) + 1; return null; };
    const pbCand = [];
    for (const c of COINS) {
      if (state.pb.some(s => s.c === c && (s.st === 'pending' || s.st === 'open' || NOW - s.t < 4 * H))) { gate('зайнято'); continue; }
      const c1 = (C1[c] || []).filter(x => x.t + H <= NOW); if (c1.length < 200) { gate('мало свічок'); continue; }
      const r = evalPB(c, c1, btcDir, gate); if (r) pbCand.push(r);
    }
    diag.pb.cand = pbCand.length;
    for (const x of pbCand) {
      // золота лінія «Дельти +++» на 15m Binance Perp (EMA9 дельти в разах середньої |дельти| за 20 свічок)
      try {
        const k = await getJ(`https://fapi.binance.com/fapi/v1/klines?symbol=${x.c}USDT&interval=15m&limit=120`, {}, 1);
        const cl = k.filter(r => +r[6] < NOW);
        const d = cl.map(r => 2 * +r[9] - +r[5]);
        const nrm = d.map((v, i) => { if (i < 20) return 0; let s = 0; for (let j = i - 20; j < i; j++) s += Math.abs(d[j]); return s ? v / (s / 20) : 0; }).slice(20);
        const gl = ema(nrm, 9), n = gl.length;
        if (n > 12) { x.f.gl = +gl[n - 1].toFixed(3); x.f.glMax = +Math.max(...gl.slice(-12)).toFixed(3); x.f.glMin = +Math.min(...gl.slice(-12)).toFixed(3); x.f.glSlope = +(gl[n - 1] - gl[n - 3]).toFixed(3);
          const g = x.f.gl * x.f.dir; // > 0 — потік у бік угоди
          x.why.push(`золота лінія 15m ${x.f.gl} (за 3 год ${x.f.glMin}…${x.f.glMax}), нахил ${x.f.glSlope > 0 ? '+' : ''}${x.f.glSlope} — ${g > 0 ? 'потік у бік угоди' : 'потік проти угоди (відкат)'}`); }
      } catch { x.f.gl = null; }
      // клас А / Б / баланс і підтвердження спотом (з відео Mr. Trader Pro / Liquidar 15.12): біди ±1% по 5 біржах (сервер),
      // дельта угод за останню закриту 1г: спот Binance і перп Binance; спрощений індекс без OI і ліквідацій
      try {
        const share = async (u) => { const k = await getJ(u, {}, 1); const r = k.filter(z => +z[6] < NOW).pop(); return r && +r[5] ? +r[9] / +r[5] : null; };
        const sp = await share(`https://api.binance.com/api/v3/klines?symbol=${x.c}USDT&interval=1h&limit=3`).catch(() => null);
        const pp = await share(`https://fapi.binance.com/fapi/v1/klines?symbol=${x.c}USDT&interval=1h&limit=3`).catch(() => null);
        const wcx = WALLS && WALLS.coins && WALLS.coins[x.c], sh1 = wcx && wcx.sh1 != null ? wcx.sh1 : null;
        const clip = v => Math.max(-1, Math.min(1, v)), f8 = +ctx[x.c].funding * 8 * 100;
        let idx = 50, parts = 0;
        if (sh1 != null) { idx += 0.5 * 30 * clip((2 * sh1 - 1) * 5); parts++; }
        if (sp != null) { idx += 0.5 * 12.5 * clip((2 * sp - 1) * 9); parts++; }
        if (pp != null) { idx += 0.5 * 12.5 * clip((2 * pp - 1) * 9); parts++; }
        idx += 0.5 * 20 * clip(-f8 / 0.0175);
        const cls = sh1 == null ? null : sh1 >= 0.65 && idx >= 55 ? 'A' : sh1 <= 0.35 && idx <= 45 ? 'B' : 'bal';
        Object.assign(x.f, { sh1: sh1 != null ? +sh1.toFixed(3) : null, spot1h: sp != null ? +sp.toFixed(3) : null, perp1h: pp != null ? +pp.toFixed(3) : null, idx: parts ? +idx.toFixed(1) : null, cls,
          spotWith: sp != null ? (x.f.dir < 0 ? sp < 0.5 : sp > 0.5) : null });
        if (parts) x.why.push(`тиск: біди ±1% ${sh1 != null ? (sh1 * 100).toFixed(1) + '%' : '—'}, спот 1г ${sp != null ? (sp * 100).toFixed(1) + '% покупок' : '—'}, перп 1г ${pp != null ? (pp * 100).toFixed(1) + '% покупок' : '—'} → індекс ≈${idx.toFixed(1)} (без OI і ліквідацій), клас ${cls === 'A' ? 'А (суперлонг)' : cls === 'B' ? 'Б (супершорт)' : cls === 'bal' ? 'баланс' : '—'}; спот ${x.f.spotWith == null ? 'невідомо' : x.f.spotWith ? 'підтверджує угоду' : 'не підтверджує'}`);
      } catch {}
      // синхронізація таймфреймів (17.12.2026, ідея зі звіту P3; бектест 180 днів: «Синхр≥7» гірша за базу в усіх 3 періодах,
      // а угоди PB з <7 з 9 — краща (1,05 / 1,26 / 1,27 проти 0,97 / 1,10 / 1,23), але це помічено після прогону → перевіряємо наперед у тіні).
      // Стан ТФ (остання закрита свічка Binance Perp): +1 — close > EMA20 > EMA50, −1 — close < EMA20 < EMA50, інакше 0.
      try {
        const st = [];
        for (const tf of ['5m', '15m', '30m', '1h', '2h', '4h', '6h', '12h', '1d']) {
          const k = (await getJ(`https://fapi.binance.com/fapi/v1/klines?symbol=${x.c}USDT&interval=${tf}&limit=300`, {}, 1)).filter(r => +r[6] < NOW);
          const cl = k.map(r => +r[4]); if (cl.length < 60) { st.push(null); continue; }
          const a = ema(cl, 20), b = ema(cl, 50), L = cl.length - 1;
          st.push(cl[L] > a[L] && a[L] > b[L] ? 1 : cl[L] < a[L] && a[L] < b[L] ? -1 : 0);
          await sleep(120);
        }
        if (st.every(v => v != null)) {
          x.f.syncW = st.filter(v => v === x.f.dir).length; x.f.syncA = st.filter(v => v === -x.f.dir).length; x.f.syncTF = st.join(',');
          x.why.push(`синхронізація ТФ (5m…1D): ${x.f.syncW} з 9 у бік угоди, ${x.f.syncA} проти — ${x.f.syncW >= 7 ? 'майже все синхронно (у бектесті гірше)' : 'відкат ще триває на частині ТФ (у бектесті краще)'}`);
        }
      } catch { x.f.syncW = null; }
      await sleep(300);
      state.pb.push(x); diag.pb.added++;
    }
  } catch (e) { diag.pb.err = e.message; }
  state.pb = state.pb.filter(s => NOW - s.t < 60 * D);
  const pbClosed = state.pb.filter(s => s.st === 'closed');
  const pbStat = (a) => { const w = a.filter(s => s.R > 0).reduce((p, s) => p + s.R, 0), l = -a.filter(s => s.R < 0).reduce((p, s) => p + s.R, 0); return { n: a.length, R: +(w - l).toFixed(2), pf: l ? +(w / l).toFixed(2) : null, win: a.filter(s => s.R > 0).length }; };
  const pbStats = { all: pbStat(pbClosed), n: state.pb.length, pending: state.pb.filter(s => s.st === 'pending').length, open: state.pb.filter(s => s.st === 'open').length, expired: state.pb.filter(s => s.st === 'expired').length,
    firstDef: pbStat(pbClosed.filter(s => s.f.firstDef)), retest: pbStat(pbClosed.filter(s => !s.f.firstDef)), shelf: pbStat(pbClosed.filter(s => s.f.shelfR)), noShelf: pbStat(pbClosed.filter(s => !s.f.shelfR)),
    glWith: pbStat(pbClosed.filter(s => s.f.gl != null && s.f.gl * s.f.dir > 0)), glAgainst: pbStat(pbClosed.filter(s => s.f.gl != null && s.f.gl * s.f.dir <= 0)),
    spotWith: pbStat(pbClosed.filter(s => s.f.spotWith === true)), spotAgainst: pbStat(pbClosed.filter(s => s.f.spotWith === false)), clsWith: pbStat(pbClosed.filter(s => s.f.cls && s.f.cls === (s.f.dir < 0 ? 'B' : 'A'))), clsBal: pbStat(pbClosed.filter(s => s.f.cls === 'bal')), clsAgainst: pbStat(pbClosed.filter(s => s.f.cls && s.f.cls === (s.f.dir < 0 ? 'A' : 'B'))),
    syncHi: pbStat(pbClosed.filter(s => s.f.syncW != null && s.f.syncW >= 7)), syncLo: pbStat(pbClosed.filter(s => s.f.syncW != null && s.f.syncW < 7)),
    etfWith: pbStat(pbClosed.filter(s => (s.f.etf3 ?? s.f.etf5) != null && Math.sign(s.f.etf3 ?? s.f.etf5) === s.f.dir)), etfAgainst: pbStat(pbClosed.filter(s => (s.f.etf3 ?? s.f.etf5) != null && Math.sign(s.f.etf3 ?? s.f.etf5) !== s.f.dir)) };

  // ---------- статистика і депозит ----------
  state.setups = state.setups.filter(s => NOW - s.t < 45 * D);
  state.shadow = state.shadow.filter(s => NOW - s.t < 45 * D);
  // статистика за діапазонами оцінки: основний журнал + тіньовий разом
  const bucketOf = sc => sc >= 65 ? '65+' : sc >= 50 ? '50–64' : '40–49';
  const buckets = {};
  for (const s of [...state.setups, ...state.shadow]) {
    if (s.score < CFG.shadowMin) continue;
    const b = buckets[bucketOf(s.score)] ||= { n: 0, closed: 0, wins: 0, losses: 0, expired: 0, totalR: 0, gw: 0, gl: 0 };
    b.n++;
    if (s.st === 'expired') b.expired++;
    if (s.st === 'closed') { b.closed++; b.totalR += s.R; if (s.R > 0) { b.wins++; b.gw += s.R; } else if (s.R < 0) { b.losses++; b.gl -= s.R; } }
  }
  for (const k in buckets) { const b = buckets[k]; b.totalR = +b.totalR.toFixed(2); b.pf = b.gl ? +(b.gw / b.gl).toFixed(2) : null; b.avgR = b.closed ? +(b.totalR / b.closed).toFixed(3) : null; delete b.gw; delete b.gl; }
  const closed = state.setups.filter(s => s.st === 'closed').sort((a, b) => a.tc - b.tc);
  let dep = CFG.dep0; const eq = [[closed[0]?.t || NOW, dep]];
  for (const s of closed) { dep += dep * CFG.riskPct * s.R; eq.push([s.tc, +dep.toFixed(2)]); }
  const wins = closed.filter(s => s.R > 0), loss = closed.filter(s => s.R < 0);
  const gw = wins.reduce((p, s) => p + s.R, 0), gl = -loss.reduce((p, s) => p + s.R, 0);
  // тіньовий тест: короткий вихід проти поточного на тих самих закритих угодах
  const pfOf = a => { const w = a.filter(x => x > 0).reduce((p, x) => p + x, 0), l = -a.filter(x => x < 0).reduce((p, x) => p + x, 0); return l ? +(w / l).toFixed(2) : null; };
  const cmpOf = arr => ({ n: arr.length, main: +arr.reduce((p, s) => p + s.R, 0).toFixed(2), alt: +arr.reduce((p, s) => p + s.alt.R, 0).toFixed(2), pfMain: pfOf(arr.map(s => s.R)), pfAlt: pfOf(arr.map(s => s.alt.R)), wMain: arr.filter(s => s.R > 0).length, wAlt: arr.filter(s => s.alt.R > 0).length });
  const both = closed.filter(s => s.alt && s.alt.st === 'closed');
  const cmp = { all: cmpOf(both), byReg: {} };
  for (const r of ['range', 'up', 'down', 'mixed', 'none']) { const a = both.filter(s => (s.reg || 'none') === r); if (a.length) cmp.byReg[r] = cmpOf(a); }
  const stats = { n: state.setups.length, closed: closed.length, wins: wins.length, losses: loss.length, be: closed.length - wins.length - loss.length, totalR: +(gw - gl).toFixed(2), pf: gl ? +(gw / gl).toFixed(2) : null, dep: +dep.toFixed(2), expired: state.setups.filter(s => s.st === 'expired').length, pending: state.setups.filter(s => s.st === 'pending').length, open: state.setups.filter(s => s.st === 'open').length };

  // самонавчання: архів закритих угод і тижневий крок навчання
  archive(state, NOW);
  learnStep(state, NOW, CFG);

  const out = { updated: NOW, feeV: state.feeV, arch: state.arch, learn: state.learn, added: picked.map(p => p.id), cfg: CFG, diag, stats, buckets, shadow: state.shadow.slice().sort((a, b) => b.t - a.t), pb: state.pb.slice().sort((a, b) => b.t - a.t), pbStats, cmp, regime, eq, setups: state.setups.slice().sort((a, b) => b.t - a.t), wallets: state.wallets, wfill: state.wfill, moves: state.moves };
  fs.writeFileSync(OUT, JSON.stringify(out));
  console.log(JSON.stringify({ diag, stats }, null, 1));

  // ---------- оцінка однієї монети ----------
  function evalCoin(c, c1) {
    const c4 = to4h(c1); if (c4.length < 55) return null;
    const cl4 = c4.map(x => x.c), e20 = ema(cl4, 20), e50 = ema(cl4, 50), L = cl4.length - 1;
    const px = c1[c1.length - 1].c;
    let trend = 0; if (cl4[L] > e20[L] && e20[L] > e50[L]) trend = 1; else if (cl4[L] < e20[L] && e20[L] < e50[L]) trend = -1;
    if (!trend) return null;
    const a1 = atr(c1, 14), sw = swings(c1.slice(-120), 3);
    const why = []; let score = 50; why.push(`4г тренд ${trend > 0 ? 'вгору' : 'вниз'} (ціна ${trend > 0 ? '>' : '<'} EMA20 ${trend > 0 ? '>' : '<'} EMA50)`);
    // рівень входу: зняття ліквідності за найближчим 1г свінгом проти тренду (лонг — під мінімумом, шорт — над максимумом)
    let lvl = null;
    if (trend > 0) { const lows = sw.lo.filter(s => s.p < px && (px - s.p) / px >= 0.003 && (px - s.p) / px <= 0.025); lvl = lows.sort((a, b) => b.p - a.p)[0]; }
    else { const highs = sw.hi.filter(s => s.p > px && (s.p - px) / px >= 0.003 && (s.p - px) / px <= 0.025); lvl = highs.sort((a, b) => a.p - b.p)[0]; }
    if (!lvl) return null;
    // рівень не має бути вже знятим після формування
    const after = c1.slice(-120).slice(lvl.i + 4);
    if (trend > 0 && after.some(x => x.l < lvl.p)) return null;
    if (trend < 0 && after.some(x => x.h > lvl.p)) return null;
    const entry = trend > 0 ? lvl.p - 0.15 * a1 : lvl.p + 0.15 * a1;
    let stopD = Math.max(0.9 * a1 / entry, CFG.minStop); if (stopD > CFG.maxStop) return null;
    let stop = trend > 0 ? entry * (1 - stopD) : entry * (1 + stopD);
    why.push(`вхід лімітом за 1г ${trend > 0 ? 'мінімумом' : 'максимумом'} ${fmt(lvl.p)} (зняття ліквідності), стоп ${(stopD * 100).toFixed(2)}% (0,9×ATR1г, мін. 0,8%)`);
    // ---- стіни (сервер): стоп за своєю стіною, вхід перед нею, TP перед протилежною; протилежна стіна до TP1 — сетапу немає
    const wc = WALLS && WALLS.coins && WALLS.coins[c];
    const strong = wc ? wc.walls.filter(w => w.r >= STRONG.r && w.age >= STRONG.age) : [];
    const own = trend > 0 ? 'b' : 'a', opp = trend > 0 ? 'a' : 'b', Dn = trend;
    let wallTag = null;
    if (wc) {
      // своя стіна трохи за стопом (до 0,4%) — переносимо стоп за неї (+0,1%), якщо стоп не перевищить максимум
      const beyond = strong.filter(w => w.s === own && (Dn > 0 ? w.p < stop && w.p >= stop * 0.996 : w.p > stop && w.p <= stop * 1.004)).sort((a, b) => b.u - a.u)[0];
      if (beyond) { const ns = Dn > 0 ? beyond.p * 0.999 : beyond.p * 1.001, nd = Math.abs(entry - ns) / entry; if (nd <= CFG.maxStop) { stop = ns; stopD = nd; why.push(`стоп перенесено за стіну ${own === 'b' ? 'покупця' : 'продавця'} ${fmt(beyond.p)} ($${(beyond.u / 1e6).toFixed(2)}M, ×${beyond.r.toFixed(1)}, стоїть ${Math.round(beyond.age)} хв) → ${(stopD * 100).toFixed(2)}%`); } }
      // своя стіна між стопом і входом — вхід «перед полкою»
      const guard = strong.filter(w => w.s === own && (Dn > 0 ? w.p > stop && w.p < entry : w.p < stop && w.p > entry)).sort((a, b) => b.u - a.u)[0];
      if (guard) { wallTag = 'own'; why.push(`вхід перед стіною ${own === 'b' ? 'покупця' : 'продавця'} ${fmt(guard.p)} ($${(guard.u / 1e6).toFixed(2)}M, ×${guard.r.toFixed(1)}, стоїть ${Math.round(guard.age)} хв) — вона між входом і стопом (бал не додається з 16.12)`); }
    }
    const R = Math.abs(entry - stop);
    const tp1 = entry + Dn * CFG.tp1R * R; let tp2 = entry + Dn * ((state.learn && state.learn.active && state.learn.active.tp2R) || CFG.tp2R) * R;
    if (wc) {
      const between = (a, b) => strong.filter(w => w.s === opp && (Dn > 0 ? w.p > a && w.p < b : w.p < a && w.p > b));
      const block = between(entry, tp1).sort((a, b) => b.u - a.u)[0];
      if (block) { diag.wallReject = (diag.wallReject || 0) + 1; return null; }
      const cap = between(tp1, tp2).sort((a, b) => Dn > 0 ? a.p - b.p : b.p - a.p)[0];
      if (cap) { const nt = Dn > 0 ? cap.p * 0.999 : cap.p * 1.001, nr = Dn * (nt - entry) / R; if (nr < CFG.tp1R + 0.3) { diag.wallReject = (diag.wallReject || 0) + 1; return null; } tp2 = nt; why.push(`TP2 поставлено перед стіною ${opp === 'a' ? 'продавця' : 'покупця'} ${fmt(cap.p)} ($${(cap.u / 1e6).toFixed(2)}M, ×${cap.r.toFixed(1)}) → ${nr.toFixed(2)}R`); }
      else why.push(`між входом і TP2 сильних стін ${opp === 'a' ? 'продавця' : 'покупця'} немає`);
    }
    // натовп (бектест 12.12: шорт при натовпі ≥90% своєї історії PF 1,62; натовп у шорті як лонг-сигнал не працює)
    const cr = crowd[c];
    let xs = 0; // 16.12.2026: натовп, кити, стакан, ETF, фандинг — лише записуються (xs), в оцінку не входять
    if (cr && cr.p != null) {
      if (trend < 0 && cr.p >= 0.9) { xs += 20; why.push(`натовп у лонгу: ${(cr.v * 100).toFixed(0)}% рахунків, вище ${(cr.p * 100).toFixed(0)}% своєї історії (+20)`); }
      else if (trend < 0 && cr.p >= 0.8) { xs += 10; why.push(`натовп переважно в лонгу (${(cr.p * 100).toFixed(0)}-й перцентиль) (+10)`); }
      else if (trend > 0 && cr.p >= 0.9) { xs -= 20; why.push(`натовп перегрітий у лонг (${(cr.p * 100).toFixed(0)}-й перцентиль) — проти лонгу (−20)`); }
      else if (trend > 0 && cr.p >= 0.8) { xs -= 10; why.push(`натовп переважно в лонгу — проти лонгу (−10)`); }
    }
    // кити і топ-30: чисті входи за 4 год (бектест: входи працюють, закриття — ні)
    let net = 0; for (const m of state.moves) if (m.c === c && m.t > NOW - 4 * H) net += m.dir * m.v;
    if (Math.abs(net) >= 3e5) { const s = Math.sign(net) === trend ? 1 : -1; xs += 15 * s; why.push(`кити/топ-30 за 4 год чисто ${net > 0 ? 'набирали лонг' : 'набирали шорт'} на $${(Math.abs(net) / 1e6).toFixed(2)}M (${s > 0 ? '+15' : '−15'})`); }
    // стакан ±0,5% (Hyperliquid)
    const bk = book[c];
    if (bk != null) { const sh = trend > 0 ? bk : 1 - bk; if (sh >= 0.58) { xs += 5; why.push(`стакан ±0,5% на боці входу ${(sh * 100).toFixed(0)}% (+5)`); } else if (sh <= 0.42) { xs -= 5; why.push(`стакан ±0,5% проти входу ${(100 - sh * 100).toFixed(0)}% (−5)`); } }
    // ETF > $500M (BTC, ETH)
    const ef = etf[c]; if (ef && Math.abs(ef.v) >= 5e8 && NOW - Date.parse(ef.day) < 3 * D) { const s = Math.sign(ef.v) === trend ? 1 : -1; xs += 5 * s; why.push(`ETF ${ef.day}: ${ef.v > 0 ? 'приплив' : 'відтік'} $${(Math.abs(ef.v) / 1e6).toFixed(0)}M (${s > 0 ? '+5' : '−5'})`); }
    // фандинг (контр)
    const fu = +ctx[c].funding * 100; // % за годину
    if (trend < 0 && fu > 0.0025) { xs += 5; why.push(`фандинг ${fu.toFixed(4)}%/год — лонги платять (+5)`); }
    if (trend > 0 && fu < -0.001) { xs += 5; why.push(`фандинг ${fu.toFixed(4)}%/год — шорти платять (+5)`); }
    return { id: c + '-' + NOW, c, side: trend > 0 ? 'long' : 'short', t: NOW, score, xs, why, reg: regime ? regime.k : null, wall: wc ? (wallTag || 'checked') : null, px: fmt(px), entry: fmt(entry), stop: fmt(stop), tp1: fmt(tp1), tp2: fmt(tp2), stopPct: +(stopD * 100).toFixed(2), st: 'pending', crowd: cr || null, net: Math.round(net),
      // числові чинники для самонавчання (з 14.12.2026)
      f: { side: trend, crowdP: cr && cr.p != null ? +cr.p.toFixed(3) : null, net: Math.round(net), book: bk != null ? +(trend > 0 ? bk : 1 - bk).toFixed(3) : null, etf: ef && NOW - Date.parse(ef.day) < 3 * D ? Math.round(ef.v) : null, fund: +fu.toFixed(5), wall: wc ? (wallTag || 'none') : null, stop: +(stopD * 100).toFixed(2), dist: +(Math.abs(entry - px) / px * 100).toFixed(2), atr: +(a1 / px * 100).toFixed(3), hr: new Date(NOW).getUTCHours(), reg: regime ? regime.k : null, tp2R: +(Dn * (tp2 - entry) / R).toFixed(2) } };
  }

  // ---------- відкат у тренді: ретест 1г OB (тінь) ----------
  // Ворота (обов'язково): BTC 4г у той самий бік; монета 4г EMA20 vs EMA50; 1г нижчі максимуми (лонг — вищі мінімуми), останній не оновлено;
  // незачеплений 1г OB 0,2–3% від ціни. Вхід лімітом на ближньому краї OB, стоп за дальнім (+0,1%, мін. 0,6%, макс. 3%). Виходи — як основні.
  function evalPB(c, c1, btcDir, gate) {
    const c4 = to4h(c1); if (c4.length < 55) return gate('мало 4г');
    const cl4 = c4.map(x => x.c), e20 = ema(cl4, 20), e50 = ema(cl4, 50), L4 = cl4.length - 1;
    const dir = e20[L4] < e50[L4] ? -1 : e20[L4] > e50[L4] ? 1 : 0;
    if (!dir) return gate('немає 4г тренду');
    if (c !== 'BTC' && dir !== btcDir) return gate('BTC 4г проти');
    const n = c1.length, px = c1[n - 1].c, a1 = atr(c1, 14);
    // 1г структура: свінги 2+2 за 120 год
    const w = c1.slice(-120), sw = swings(w, 2);
    if (dir < 0) { const h = sw.hi; if (h.length < 2) return gate('мало свінгів'); const a = h[h.length - 1], b = h[h.length - 2];
      if (!(a.p < b.p)) return gate('немає нижчого максимуму'); if (w.slice(a.i + 1).some(x => x.h > a.p)) return gate('максимум оновлено'); }
    else { const l = sw.lo; if (l.length < 2) return gate('мало свінгів'); const a = l[l.length - 1], b = l[l.length - 2];
      if (!(a.p > b.p)) return gate('немає вищого мінімуму'); if (w.slice(a.i + 1).some(x => x.l < a.p)) return gate('мінімум оновлено'); }
    // 1г OB: остання свічка проти руху (≤ 4 до), після якої закриття за нею далі ніж 0,5 ATR; не зламаний закриттям
    const obs = [];
    for (let k = n - 1; k >= n - 72 && k >= 5; k--) {
      for (let j = k - 1; j >= k - 4; j--) {
        const bull = c1[j].c > c1[j].o;
        if (dir < 0 && bull) { if (c1[k].c < c1[j].l - 0.5 * a1) obs.push({ lo: c1[j].l, hi: c1[j].h, j, k }); break; }
        if (dir > 0 && !bull && c1[j].c < c1[j].o) { if (c1[k].c > c1[j].h + 0.5 * a1) obs.push({ lo: c1[j].l, hi: c1[j].h, j, k }); break; }
      }
    }
    const live = [];
    for (const z of obs) {
      if (live.some(y => y.j === z.j)) continue;
      const aft = c1.slice(z.k + 1);
      if (dir < 0 ? aft.some(x => x.c > z.hi) : aft.some(x => x.c < z.lo)) continue;       // зламаний
      const d = dir < 0 ? (z.lo - px) / px : (px - z.hi) / px;
      if (d < 0.002 || d > 0.03) continue;                                                     // надто близько / далеко
      z.touch = aft.filter(x => dir < 0 ? x.h >= z.lo : x.l <= z.hi).length; z.d = d; live.push(z);
    }
    if (!live.length) return gate('немає OB у 0,2–3%');
    const z = live.sort((a, b) => a.d - b.d)[0];
    const entry = dir < 0 ? z.lo : z.hi;
    let stop = dir < 0 ? Math.max(z.hi * 1.001, entry * 1.006) : Math.min(z.lo * 0.999, entry * 0.994);
    const stopD = Math.abs(stop - entry) / entry; if (stopD > CFG.maxStop) return gate('стоп > 3%');
    const R = Math.abs(entry - stop), tp1x = entry + dir * CFG.tp1R * R, tp2 = entry + dir * CFG.tp2R * R;
    const why = [`ВІДКАТ У ТРЕНДІ (тінь): 4г ${dir < 0 ? 'вниз' : 'вгору'}, BTC 4г ${btcDir < 0 ? 'вниз' : btcDir > 0 ? 'вгору' : 'без тренду'}`,
      `1г ${dir < 0 ? 'нижчі максимуми, останній не оновлено' : 'вищі мінімуми, останній не оновлено'}`,
      `ліміт на ближньому краї 1г OB ${fmt(z.lo)}–${fmt(z.hi)} (${new Date(c1[z.j].t + 2 * H).toISOString().slice(5, 16).replace('T', ' ')} Київ), ${z.touch ? `дотиків уже ${z.touch}` : '1-й захист (зону ще не торкались)'}, стоп ${(stopD * 100).toFixed(2)}%`];
    // полка (сильна стіна сервера) у зоні OB або до 0,4% за нею
    const wc = WALLS && WALLS.coins && WALLS.coins[c];
    let shelf = null;
    if (wc) { shelf = wc.walls.filter(x => x.r >= STRONG.r && x.age >= STRONG.age && x.s === (dir < 0 ? 'a' : 'b') && x.p >= z.lo * 0.996 && x.p <= z.hi * 1.004).sort((a, b) => b.u - a.u)[0] || null;
      why.push(shelf ? `полка ${dir < 0 ? 'продавця' : 'покупця'} у зоні: ${fmt(shelf.p)} ($${(shelf.u / 1e6).toFixed(2)}M, ×${shelf.r.toFixed(1)}, стоїть ${Math.round(shelf.age)} хв)` : 'сильної полки в зоні немає'); }
    const eb = etf.BTC; const etf5 = eb && NOW - Date.parse(eb.day) < 4 * D ? Math.round(eb.v5) : null;
    const etf3 = etf5 != null ? Math.round(eb.v3) : null, etfStreak = etf5 != null ? eb.streak : null;
    if (etf5 != null) why.push(`ETF BTC: 3 останні сесії ${etf3 > 0 ? 'приплив' : 'відтік'} $${(Math.abs(etf3) / 1e6).toFixed(0)}M (${Math.sign(etf3) === dir ? 'у бік угоди' : 'проти угоди'}), серія ${Math.abs(etfStreak)} ${etfStreak > 0 ? 'днів притоку' : 'днів відтоку'}; за 5 сесій ${etf5 > 0 ? '+' : '−'}$${(Math.abs(etf5) / 1e6).toFixed(0)}M`);
    const cr = crowd[c]; let net = 0; for (const m of state.moves) if (m.c === c && m.t > NOW - 4 * H) net += m.dir * m.v;
    const bk = book[c], fu = +ctx[c].funding * 100;
    if (cr && cr.p != null) why.push(`натовп: ${(cr.v * 100).toFixed(0)}% рахунків у лонгу (${(cr.p * 100).toFixed(0)}-й перцентиль)`);
    if (Math.abs(net) >= 1e5) why.push(`кити/топ-30 за 4 год чисто ${net > 0 ? 'лонг' : 'шорт'} $${(Math.abs(net) / 1e6).toFixed(2)}M`);
    return { id: 'PB-' + c + '-' + NOW, c, side: dir > 0 ? 'long' : 'short', t: NOW, score: null, pb: true, why, reg: regime ? regime.k : null,
      px: fmt(px), entry: fmt(entry), stop: fmt(stop), tp1: fmt(tp1x), tp2: fmt(tp2), stopPct: +(stopD * 100).toFixed(2), st: 'pending',
      f: { dir, btc: btcDir, firstDef: !z.touch, touch: z.touch, obAgeH: n - 1 - z.k, dist: +(z.d * 100).toFixed(2), shelfR: shelf ? +shelf.r.toFixed(1) : 0, shelfU: shelf ? Math.round(shelf.u) : 0, walls: !!wc,
        etf5, etf3, etfStreak, crowdP: cr && cr.p != null ? +cr.p.toFixed(3) : null, net: Math.round(net), book: bk != null ? +(dir > 0 ? bk : 1 - bk).toFixed(3) : null, fund: +fu.toFixed(5),
        stop: +(stopD * 100).toFixed(2), atr: +(a1 / px * 100).toFixed(3), hr: new Date(NOW).getUTCHours(), reg: regime ? regime.k : null, gl: null } };
  }

  // ---------- супровід сетапу за 15-хв свічками ----------
  function track(s, k) {
    if (!k) return;
    const L = s.side === 'long' ? 1 : -1;
    for (const x of k) {
      if (x.t + Q > NOW) break; // незакрита свічка
      if (x.t + Q <= (s.lastT || s.t)) continue; // свічка вже оброблена або до створення
      s.lastT = x.t + Q;
      if (s.st === 'pending') {
        if (x.t > s.t + CFG.pendingH * H) { s.st = 'expired'; s.tc = x.t; return; }
        const hit = L > 0 ? x.l <= s.entry : x.h >= s.entry;
        if (!hit) continue;
        s.st = 'open'; s.tf = x.t; s.part = 0; s.cur = s.stop; s.mfe = 0; s.mae = 0;
        exc(s, x, true); // свічка входу: лише проти нас (порядок усередині невідомий)
        // та сама свічка: консервативно — спершу перевіряємо стоп
        if ((L > 0 && x.l <= s.stop) || (L < 0 && x.h >= s.stop)) { close(s, s.stop, x.t + Q, 'стоп'); return; }
        continue;
      }
      if (s.st === 'open') {
        const stopHit = L > 0 ? x.l <= s.cur : x.h >= s.cur;
        exc(s, x, stopHit);
        if (stopHit) { close(s, s.cur, x.t + Q, s.part ? 'беззбиток' : 'стоп'); return; }
        if (!s.part && (L > 0 ? x.h >= s.tp1 : x.l <= s.tp1)) { s.part = CFG.tp1Part; s.cur = s.entry; s.ttp1 = x.t + Q; }
        if (L > 0 ? x.h >= s.tp2 : x.l <= s.tp2) { close(s, s.tp2, x.t + Q, 'TP2'); return; }
        if (x.t > s.tf + CFG.tradeH * H) { close(s, x.c, x.t + Q, 'час вийшов'); return; }
      }
    }
  }
  // макс. хід ціни в R: mfe — у наш бік, mae — проти. Консервативно: у свічці, де зачепило стоп/беззбиток, хід у наш бік не рахуємо
  function exc(s, x, adverseOnly) {
    const L = s.side === 'long' ? 1 : -1, risk = Math.abs(s.entry - s.stop);
    const adv = -L * ((L > 0 ? x.l : x.h) - s.entry) / risk;
    s.mae = +Math.min(1.5, Math.max(s.mae || 0, adv)).toFixed(3);
    if (!adverseOnly) s.mfe = +Math.max(s.mfe || 0, L * ((L > 0 ? x.h : x.l) - s.entry) / risk).toFixed(3);
  }
  // дорахувати mfe/mae для вже закритих угод (прогін від входу до виходу тими самими правилами)
  function replayExc(s, k) {
    const L = s.side === 'long' ? 1 : -1; let cur = s.stop, part = 0; s.mfe = 0; s.mae = 0;
    for (const x of k) {
      if (x.t < s.tf || x.t + Q > s.tc) continue;
      if (x.t === s.tf) { exc(s, x, true); continue; }
      const hit = L > 0 ? x.l <= cur : x.h >= cur; exc(s, x, hit); if (hit) break;
      if (!part && (L > 0 ? x.h >= s.tp1 : x.l <= s.tp1)) { part = 1; cur = s.entry; }
      if (L > 0 ? x.h >= s.tp2 : x.l <= s.tp2) break;
    }
  }
  // тіньовий короткий вихід: повний прогін від створення сетапу (свічки 15m за 2 доби покривають ліміт 6 год + угоду)
  function simAlt(s, k) {
    const A = CFG.alt, L = s.side === 'long' ? 1 : -1, risk = Math.abs(s.entry - s.stop);
    const a = { st: 'pending' }; let part = 0, cur = s.stop, tf = 0;
    const fin = (px, t, why) => { a.R = calcR(s, part, A.tp1R, px, why); a.part = part; a.st = 'closed'; a.tc = t; a.exit = fmt(px); a.res = why; return a; };
    const tp1 = s.entry + L * A.tp1R * risk, tp2 = s.entry + L * A.tp2R * risk;
    for (const x of k) {
      if (x.t + Q > NOW) break;
      if (x.t + Q <= s.t) continue;
      if (a.st === 'pending') {
        if (x.t > s.t + CFG.pendingH * H) { a.st = 'expired'; return a; }
        if (!(L > 0 ? x.l <= s.entry : x.h >= s.entry)) continue;
        a.st = 'open'; tf = x.t;
        if (L > 0 ? x.l <= s.stop : x.h >= s.stop) return fin(s.stop, x.t + Q, 'стоп');
        continue;
      }
      if (L > 0 ? x.l <= cur : x.h >= cur) return fin(cur, x.t + Q, part ? 'беззбиток' : 'стоп');
      if (!part && (L > 0 ? x.h >= tp1 : x.l <= tp1)) { part = A.tp1Part; cur = s.entry; }
      if (L > 0 ? x.h >= tp2 : x.l <= tp2) return fin(tp2, x.t + Q, 'TP2 2R');
      if (x.t + Q >= tf + A.tradeH * H) return fin(x.c, x.t + Q, 'час 3 год');
    }
    a.part = part; return a;
  }
  function close(s, px, t, why) {
    s.st = 'closed'; s.tc = t; s.exit = fmt(px); s.res = why;
    s.R = calcR(s, s.part || 0, CFG.tp1R, px, why);
  }
}

main().catch(e => { console.error(e); state.err = String(e); fs.writeFileSync(OUT, JSON.stringify({ updated: NOW, err: String(e), diag, setups: state.setups, shadow: state.shadow, pb: state.pb, stats: {}, eq: [], wallets: state.wallets, wfill: state.wfill, moves: state.moves })); });
