// «ДИВ золота» по ширині ринку — тіньовий журнал + сповіщення (18.12.2026, Богдан: «Да зроби. Подивимось що дає»).
// Основа — бектест 18.12 (claude/backtest-2026-12-18-golden-div-30coins): маркер «ДИВ ↑/↓ золота» (Дельта +++ v13, 1h) на 30 монетах
// 07–18.12: на одній монеті PF 0,47, коли 2–4 монети разом — 0,90, коли ≥ 5 монет у той самий бік за ±3 год — PF ≈ 3 (без 17.12 — 1,60).
// Лише 6 таких епізодів → перевіряємо форвардом.
//
// ПРАВИЛА (записані 18.12 ДО форварду; не міняти заднім числом):
//  Золота лінія — формула Дельта +++ v13 на 1h з 1m свічок Binance Perp (дельта = Σ обсяг 1m зі знаком кольору свічки; nd = дельта / SMA20|дельта|;
//   золота = EMA9(nd) / stdev100(EMA9)). Звірено з TradingView на BTC 1h 11–18.12: середня різниця 0,002.
//  Дивергенція (логіка v11–v13, БЕЗ фільтра gFilt «проти висновку ТФ»): свінг-хай 1h (5 свічок зліва нижчі; 5 свічок справа не вищі) СТРОГО вищий
//   за максимум ціни у вікні [свінг−40, свінг−3]; максимум золотої у вікні > 0; золота на свінгу ±1 нижча за цей максимум ≥ 0,15 → «ДИВ ↓».
//   Дзеркально на лоях → «ДИВ ↑». Сигнал — на закритті 5-ї свічки після свінгу (як алерт індикатора).
//  Ширина: k = скільки різних монет дали сигнал у той самий бік за останні 3 год (на момент сигналу). Підсумок рахується за kAll (±3 год, після факту),
//   як у бектесті: групи 1 / 2–4 / 5–9 / ≥ 10.
//  Сповіщення: k уперше досяг 5 (у цей бік за 6 год) → push «Ринковий ДИВ … N монет»; k уперше досяг 10 → ще один push.
//  Угода (тіньова, кожен сигнал): вхід — open наступної 1h свічки; стоп за екстремум свінгу ±0,2 %; ризик > 6 % → без угоди; TP 2R; 24 год;
//   стоп і тейк в одній свічці → стоп; комісія 0,1 %. 945 $, ризик 0,5 % (1R = 4,725 $). Висновки — від ≥ 30 епізодів «≥ 5 монет».
// Файл: gdiv.json (60 днів). HTTP: /gdiv.
export const GDIV_RULES = { L: 5, R: 5, W: 40, gap: 3, min: 0.15, kWin: 3, kAlert: 5, kAlert2: 10, stopPad: 0.002, maxRisk: 0.06, tpR: 2, hz: 24, fee: 0.1, dep: 945, riskPct: 0.5, days: 8 };

export function startGdiv({ LIST, F, log, J, readJ, writeJ, sleep, pushAll, PAGE }) {
  const Rr = GDIV_RULES, H = 3600e3, BARS = {}; // c -> Map(t -> {t,o,h,l,c,d,n})
  const S = readJ(F('gdiv.json'), { since: Date.now(), rules: Rr, list: [], alerts: [] });
  const seen = new Set(S.list.map(e => e.key));
  let ready = false, busy = false, lastHour = 0, err = null;

  function add(c, a) {
    const M = BARS[c] || (BARS[c] = new Map());
    const per = new Map();
    for (const x of a || []) per.set(+x[0], x);
    for (const x of per.values()) {
      const t = +x[0], o = +x[1], hi = +x[2], lo = +x[3], cl = +x[4], v = +x[5], k = Math.floor(t / H) * H;
      const b = M.get(k) || { t: k, m: new Map() };
      b.m.set(t, [o, hi, lo, cl, v]); M.set(k, b);
    }
  }
  function hourly(c, now) {
    const M = BARS[c]; if (!M) return [];
    const out = [];
    for (const b of [...M.values()].sort((a, z) => a.t - z.t)) {
      if (b.t + H > now) continue;
      const ks = [...b.m.keys()].sort((a, z) => a - z); if (ks.length < 55) continue;
      let o = b.m.get(ks[0])[0], cl = b.m.get(ks[ks.length - 1])[3], hi = -Infinity, lo = Infinity, d = 0;
      for (const k of ks) { const [oo, hh, ll, cc, vv] = b.m.get(k); hi = Math.max(hi, hh); lo = Math.min(lo, ll); d += cc > oo ? vv : cc < oo ? -vv : 0; }
      out.push({ t: b.t, o, h: hi, l: lo, c: cl, d });
    }
    return out;
  }
  const ema = (a, n) => { const o = new Array(a.length).fill(null), k = 2 / (n + 1); let s = 0, c = 0, prev = null; for (let i = 0; i < a.length; i++) { const v = a[i]; if (v == null) continue; if (prev == null) { s += v; c++; if (c === n) { prev = s / n; o[i] = prev; } } else { prev = v * k + prev * (1 - k); o[i] = prev; } } return o; };
  function gold(bars) {
    const absd = bars.map(b => Math.abs(b.d)), avg = bars.map((_, i) => i < 19 ? null : absd.slice(i - 19, i + 1).reduce((a, x) => a + x, 0) / 20);
    const nd = bars.map((b, i) => avg[i] > 0 ? b.d / avg[i] : 0), g = ema(nd, 9);
    return g.map((x, i) => { if (x == null || i < 99) return null; const w = g.slice(i - 99, i + 1); if (w.some(y => y == null)) return null; const mu = w.reduce((a, y) => a + y, 0) / 100, sd = Math.sqrt(w.reduce((a, y) => a + (y - mu) ** 2, 0) / 100); return sd > 0 ? x / sd : 0; });
  }
  // сигнал на свічці ci (закриття) для свінгу p = ci − R
  function divAt(A, G, ci) {
    const p = ci - Rr.R, out = [];
    if (p - Rr.W < 0 || G[p - 1] == null || G[p + 1] == null) return out;
    for (const dir of [-1, 1]) {
      let ok = true;
      for (let j = p - Rr.L; j < p; j++) if (dir < 0 ? A[j].h >= A[p].h : A[j].l <= A[p].l) ok = false;
      for (let j = p + 1; j <= ci; j++) if (dir < 0 ? A[j].h >= A[p].h : A[j].l <= A[p].l) ok = false;
      if (!ok) continue;
      let pm = dir < 0 ? -Infinity : Infinity, gm = dir < 0 ? -Infinity : Infinity, bad = false;
      for (let j = p - Rr.W; j <= p - Rr.gap; j++) { if (G[j] == null) { bad = true; break; } pm = dir < 0 ? Math.max(pm, A[j].h) : Math.min(pm, A[j].l); gm = dir < 0 ? Math.max(gm, G[j]) : Math.min(gm, G[j]); }
      if (bad) continue;
      if (dir < 0 && !(A[p].h > pm && gm > 0)) continue;
      if (dir > 0 && !(A[p].l < pm && gm < 0)) continue;
      const gs = dir < 0 ? Math.max(G[p - 1], G[p], G[p + 1]) : Math.min(G[p - 1], G[p], G[p + 1]);
      if (dir < 0 ? gm - gs < Rr.min : gs - gm < Rr.min) continue;
      out.push({ dir, p, ext: dir < 0 ? A[p].h : A[p].l, gm: +gm.toFixed(3), gs: +gs.toFixed(3) });
    }
    return out;
  }
  function settle(e, A) {
    if (e.res) return;
    const i0 = A.findIndex(b => b.t === e.ts); if (i0 < 0) return; // e.ts = відкриття свічки входу
    const b0 = A[i0];
    if (e.entry == null) {
      e.entry = b0.o; e.stop = e.d < 0 ? e.ext * (1 + Rr.stopPad) : e.ext * (1 - Rr.stopPad);
      e.risk = Math.abs(e.stop - e.entry) / e.entry;
      if (!(e.risk > 0) || e.risk > Rr.maxRisk || (e.d < 0 ? e.entry >= e.stop : e.entry <= e.stop)) { e.res = 'без угоди'; return; }
      e.tp = e.d < 0 ? e.entry * (1 - Rr.tpR * e.risk) : e.entry * (1 + Rr.tpR * e.risk);
    }
    const fee = Rr.fee / 100 / e.risk;
    for (let j = i0; j < Math.min(A.length, i0 + Rr.hz); j++) {
      const b = A[j];
      if (e.d < 0 ? b.h >= e.stop : b.l <= e.stop) { e.res = 'стоп'; e.R = +(-1 - fee).toFixed(3); e.te = b.t; return; }
      if (e.d < 0 ? b.l <= e.tp : b.h >= e.tp) { e.res = 'TP'; e.R = +(Rr.tpR - fee).toFixed(3); e.te = b.t; return; }
    }
    if (A.length >= i0 + Rr.hz) { const x = A[i0 + Rr.hz - 1].c; e.res = 'час'; e.R = +(((e.d < 0 ? e.entry - x : x - e.entry) / e.entry) / e.risk - fee).toFixed(3); e.te = A[i0 + Rr.hz - 1].t + H; }
  }
  const nm = d => d > 0 ? 'ДИВ ↑ золота' : 'ДИВ ↓ золота';
  async function alertCheck(dir, now) {
    const since = now - Rr.kWin * H;
    const coins = [...new Set(S.list.filter(e => e.d === dir && e.sig >= since).map(e => e.c))];
    const k = coins.length, last = S.alerts.filter(a => a.d === dir && a.t >= now - 6 * H);
    const lvl = last.reduce((m, a) => Math.max(m, a.lvl), 0);
    let lvlNew = 0;
    if (k >= Rr.kAlert2 && lvl < Rr.kAlert2) lvlNew = Rr.kAlert2; else if (k >= Rr.kAlert && lvl < Rr.kAlert) lvlNew = Rr.kAlert;
    if (!lvlNew) return;
    const a = { t: now, d: dir, k, lvl: lvlNew, coins };
    S.alerts.push(a);
    try {
      const n = await pushAll({ title: `ТЕСТ · Ринковий ${nm(dir)}: ${k} з ${LIST.length} монет`, body: `За 3 год (1h): ${coins.join(', ')}.\n${dir > 0 ? 'Можливий розворот угору' : 'Можливий розворот униз'} по ринку. Журнал — не сигнал входу.`, url: PAGE + '#an', tag: 'gdiv-' + dir });
      a.sent = n; log('ДИВ золота: ринковий', dir, k, 'push', n);
    } catch (e2) { log('ДИВ золота push', e2.message); }
  }
  async function run(now) {
    if (busy || !ready) return; busy = true;
    try {
      const curH = Math.floor(now / H) * H;
      for (const c of LIST) { try { add(c, await J(`https://fapi.binance.com/fapi/v1/klines?symbol=${c}USDT&interval=1m&startTime=${curH - 3 * H}&limit=1000`)); } catch (e) { log('ДИВ золота: 1m', c, e.message); } await sleep(250); }
      const nw = { '-1': false, '1': false };
      for (const c of LIST) {
        const A = hourly(c, now); if (A.length < 160) continue;
        const G = gold(A), N = A.length;
        for (let ci = N - 3; ci < N; ci++) for (const s of divAt(A, G, ci)) {
          const sig = A[ci].t + H; if (now - sig > 3 * H) continue;
          const key = `${c}|${A[s.p].t}|${s.dir}`; if (seen.has(key)) continue; seen.add(key);
          const k0 = new Set(S.list.filter(e => e.d === s.dir && e.sig >= sig - Rr.kWin * H).map(e => e.c)); k0.add(c);
          S.list.push({ key, c, d: s.dir, tp: A[s.p].t, sig, ts: sig, ext: s.ext, gm: s.gm, gs: s.gs, g: G[ci] == null ? null : +G[ci].toFixed(3), k0: k0.size });
          nw[s.dir] = true; log('ДИВ золота:', c, s.dir > 0 ? '↑' : '↓', 'k', k0.size);
        }
        for (const e of S.list) if (e.c === c && !e.res) settle(e, A);
        // поточна золота лінія — для сторінки
        S.now = S.now || {}; S.now[c] = { t: A[N - 1].t, g: G[N - 1] == null ? null : +G[N - 1].toFixed(3) };
      }
      for (const d of [-1, 1]) if (nw[d]) await alertCheck(d, now);
      for (const e of S.list) if (e.kAll == null && now - e.sig > Rr.kWin * H) e.kAll = new Set(S.list.filter(x => x.d === e.d && Math.abs(x.sig - e.sig) <= Rr.kWin * H).map(x => x.c)).size;
      const cut = now - 60 * 864e5; S.list = S.list.filter(e => e.sig >= cut); S.alerts = S.alerts.filter(a => a.t >= cut);
      for (const c of LIST) { const M = BARS[c]; if (M) for (const t of [...M.keys()]) if (t < now - (Rr.days + 1) * 864e5) M.delete(t); }
      S.upd = now; writeJ(F('gdiv.json'), S); err = null;
    } catch (e) { err = e.message; log('ДИВ золота', e.message); }
    busy = false;
  }
  (async () => {
    const now = Date.now();
    for (const c of LIST) {
      try { for (let st = now - Rr.days * 864e5; st < now; st += 1500 * 60e3) { add(c, await J(`https://fapi.binance.com/fapi/v1/klines?symbol=${c}USDT&interval=1m&startTime=${st}&limit=1500`)); await sleep(300); } }
      catch (e) { log('ДИВ золота: завантаження', c, e.message); }
    }
    ready = true; log('ДИВ золота: свічки завантажено', Object.keys(BARS).length);
  })();
  // раз на хвилину; новий прогін — після закриття години (з 2-ї хвилини)
  setInterval(() => { const now = Date.now(), h = Math.floor(now / H); if (!ready || h === lastHour || now % H < 90e3) return; lastHour = h; run(now); }, 30e3);

  const pf = a => { const gp = a.filter(r => r > 0).reduce((s, r) => s + r, 0), gl = -a.filter(r => r <= 0).reduce((s, r) => s + r, 0); return gl ? +(gp / gl).toFixed(2) : (gp ? null : 0); };
  const sum = a => ({ n: a.length, win: a.length ? Math.round(100 * a.filter(r => r > 0).length / a.length) : 0, R: +a.reduce((s, r) => s + r, 0).toFixed(2), pf: pf(a), usd: +(Rr.dep + a.reduce((s, r) => s + r, 0) * Rr.dep * Rr.riskPct / 100).toFixed(2) });
  function get() {
    const cl = S.list.filter(e => typeof e.R === 'number' && e.kAll != null);
    const grp = { '1': e => e.kAll === 1, '2–4': e => e.kAll >= 2 && e.kAll <= 4, '5–9': e => e.kAll >= 5 && e.kAll <= 9, '≥10': e => e.kAll >= 10, '≥5': e => e.kAll >= 5 };
    const by = {}; for (const [k, f] of Object.entries(grp)) by[k] = sum(cl.filter(f).map(e => e.R));
    return { ok: true, ready, err, since: S.since, upd: S.upd || null, rules: Rr, all: sum(cl.map(e => e.R)), byWidth: by,
      alerts: S.alerts.slice(-30), open: S.list.filter(e => !e.res).length, recent: S.list.slice(-60).reverse(), now: S.now || {} };
  }
  return { get };
}
