// Серверна частина «Індексу тиску»: цілодобово стежить за стінами в стаканах і шле алерти в Telegram.
// Логіка стін та сама, що й на сторінці (index.html → wallTrack): зведений стакан ±1% із 7 майданчиків,
// кошики 0,05% ціни, стіна = кошик ≥ ×WALL_R медіани; стояла ≥ WALL_LIFE хв і зникла → «зняли» або «з'їли».
// Node 18+, без залежностей. Налаштування — змінні середовища (/etc/pi.env).
import fs from 'node:fs';
import http from 'node:http';

const ENV = process.env;
const TG_TOKEN = (ENV.TG_TOKEN || '').trim(), TG_CHAT = (ENV.TG_CHAT || '').trim();
const COINS = (ENV.COINS || 'BTC,ETH,SOL').split(',').map(s => s.trim().toUpperCase()).filter(Boolean);
const WALL_R = +ENV.WALL_R || 5, WALL_LIFE = +ENV.WALL_LIFE || 20, TICK = (+ENV.TICK_SEC || 30) * 1000;
const DIR = ENV.DATA_DIR || '/var/lib/pi';
const PAGE = 'https://bbondarchuk2401-hash.github.io/pressure-index/';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString(), ...a);

// ---------- форматування (як на сторінці) ----------
const fq = x => { const a = Math.abs(x); if (!a) return '0'; return a >= 1e6 ? (x / 1e6).toFixed(2) + 'M' : a >= 1e4 ? (x / 1e3).toFixed(1) + 'K' : a >= 100 ? Math.round(x).toLocaleString('uk-UA') : a >= 1 ? x.toFixed(2) : x.toPrecision(3); };
const fpx = x => { const d = x >= 1000 ? 1 : x >= 10 ? 2 : x >= 1 ? 3 : x >= 0.01 ? 4 : 6; return x.toLocaleString('uk-UA', { minimumFractionDigits: d, maximumFractionDigits: d }); };
const pct = (x, d = 1) => (x > 0 ? '+' : '') + x.toFixed(d).replace('.', ',') + '%';
const dur = m => { m = Math.max(0, Math.round(m)); const h = Math.floor(m / 60); return h ? `${h} год ${m % 60} хв` : `${m} хв`; };
const nice = x => { const e = 10 ** Math.floor(Math.log10(x)), m = x / e; return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * e; };
const kyiv = (t, o) => new Date(t).toLocaleString('uk-UA', { timeZone: 'Europe/Kyiv', ...o });

// ---------- мережа ----------
async function J(url, ms = 10000) {
  const r = await fetch(url, { headers: { 'User-Agent': 'pressure-index/1.0', 'Accept': 'application/json' }, signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}
const num = a => a.map(x => [+x[0], +x[1]]);
const okCtVal = {};
async function okCt(c) {
  if (okCtVal[c]) return okCtVal[c];
  const j = await J(`https://www.okx.com/api/v5/public/instruments?instType=SWAP&instId=${c}-USDT-SWAP`);
  const d = j.data && j.data[0]; if (!d) throw new Error('нема лістингу');
  return (okCtVal[c] = +d.ctVal);
}
const VEN = [
  { k: 'Binance Spot', f: async c => { const j = await J(`https://api.binance.com/api/v3/depth?symbol=${c}USDT&limit=1000`); return { b: num(j.bids), a: num(j.asks) }; } },
  { k: 'Binance Perp', f: async c => { const j = await J(`https://fapi.binance.com/fapi/v1/depth?symbol=${c}USDT&limit=1000`); return { b: num(j.bids), a: num(j.asks) }; } },
  { k: 'OKX Spot', f: async c => { const j = await J(`https://www.okx.com/api/v5/market/books?instId=${c}-USDT&sz=400`); const d = j.data && j.data[0]; if (!d) throw new Error('нема лістингу'); return { b: num(d.bids), a: num(d.asks) }; } },
  { k: 'OKX Perp', f: async c => { const m = await okCt(c); const j = await J(`https://www.okx.com/api/v5/market/books?instId=${c}-USDT-SWAP&sz=400`); const d = j.data && j.data[0]; if (!d) throw new Error('нема лістингу'); const cv = a => a.map(x => [+x[0], +x[1] * m]); return { b: cv(d.bids), a: cv(d.asks) }; } },
  { k: 'Bybit Spot', f: async c => { const j = await J(`https://api.bybit.com/v5/market/orderbook?category=spot&symbol=${c}USDT&limit=200`); if (!j.result || !j.result.b || !j.result.b.length) throw new Error('нема лістингу'); return { b: num(j.result.b), a: num(j.result.a) }; } },
  { k: 'Bybit Perp', f: async c => { const j = await J(`https://api.bybit.com/v5/market/orderbook?category=linear&symbol=${c}USDT&limit=500`); if (!j.result || !j.result.b || !j.result.b.length) throw new Error('нема лістингу'); return { b: num(j.result.b), a: num(j.result.a) }; } },
  { k: 'Coinbase Spot', f: async c => { const j = await J(`https://api.exchange.coinbase.com/products/${c}-USD/book?level=2`, 15000); if (!j.bids) throw new Error('нема лістингу'); return { b: num(j.bids), a: num(j.asks) }; } },
];

// вікно ±1% (або менше, якщо біржа віддала мілкий стакан) — як zone() на сторінці
function zone(o) {
  const bb = o.b[0] && o.b[0][0], ba = o.a[0] && o.a[0][0]; if (!bb || !ba) throw new Error('порожній стакан');
  const mid = (bb + ba) / 2, cov = Math.max(0, Math.min(0.01, 1 - o.b[o.b.length - 1][0] / mid, o.a[o.a.length - 1][0] / mid - 1));
  const lo = mid * (1 - cov), hi = mid * (1 + cov); let B = 0, A = 0;
  for (const [p, q] of o.b) { if (p < lo) break; B += q; }
  for (const [p, q] of o.a) { if (p > hi) break; A += q; }
  if (!(B + A)) throw new Error('порожній стакан');
  return { mid, B, A, lo, hi, cov };
}

// ---------- Telegram ----------
const tgQ = []; let tgBusy = false;
function tg(text) { if (!TG_TOKEN || !TG_CHAT) { log('TG не налаштовано:', text.split('\n')[0]); return; } tgQ.push(text); if (!tgBusy) tgPump(); }
async function tgPump() {
  tgBusy = true;
  while (tgQ.length) {
    const text = tgQ[0];
    try {
      const r = await fetch(`https://api.telegram.org/bot${TG_TOKEN}/sendMessage`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chat_id: TG_CHAT, text, disable_web_page_preview: true }), signal: AbortSignal.timeout(15000) });
      const j = await r.json().catch(() => ({}));
      if (r.status === 429) { await sleep(((j.parameters && j.parameters.retry_after) || 5) * 1000); continue; }
      if (!j.ok) log('TG помилка', r.status, j.description);
      tgQ.shift();
    } catch (e) { log('TG мережа', e.message); await sleep(10000); }
    await sleep(1100);
  }
  tgBusy = false;
}

// ---------- стан ----------
const S = { coins: {}, ev: [], started: Date.now(), lastBeat: '' };
for (const c of COINS) S.coins[c] = { w: [], vk: '', fail: 0, warned: false, mid: null };
try { fs.mkdirSync(DIR, { recursive: true }); } catch {}
const evFile = `${DIR}/events.jsonl`;

function wallText(e) {
  const side = e.s === 'b' ? 'бідів (покупця)' : 'асків (продавця)', d = (e.px / e.p - 1) * 100;
  const what = e.eaten ? (e.s === 'b' ? 'продавець продавив полку покупця' : 'покупець пробив полку продавця') : (e.s === 'b' ? 'підтримку прибрали, ціна до неї не дійшла' : 'опір прибрали, ціна до нього не дійшла');
  return `${e.eaten ? "З'ЇЛИ" : 'ЗНЯЛИ'} полку ${side} — ${e.c} ${fpx(e.p)}\n$${fq(e.u)} (${fq(e.qm)} ${e.c}, ×${e.r.toFixed(1).replace('.', ',')}), стояла ${dur(e.life)}\nЦіна ${fpx(e.px)} (${pct(d, 2)} від рівня): ${what}.${e.sh != null ? `\nСтакан ±1% зараз: біди ${(e.sh * 100).toFixed(0)}% / аски ${(100 - e.sh * 100).toFixed(0)}%` : ''}\n${kyiv(e.t, { hour: '2-digit', minute: '2-digit' })} Київ · сервер. Це подія в стакані, не сигнал на вхід.`;
}

async function scanCoin(c) {
  const st = S.coins[c];
  const res = await Promise.all(VEN.map(v => v.f(c).then(o => ({ k: v.k, raw: o, ...zone(o) }), e => ({ k: v.k, err: e.message }))));
  const ok = res.filter(b => !b.err);
  if (!ok.length) {
    st.fail++;
    if (st.fail * TICK >= 10 * 6e4 && !st.warned) { st.warned = true; tg(`⚠️ ${c}: жоден майданчик не віддає стакан понад 10 хв (${res.map(b => b.k + ': ' + b.err).join('; ')}).`); }
    return;
  }
  if (st.warned) tg(`✅ ${c}: стакани знову надходять.`);
  st.fail = 0; st.warned = false;
  const ref = (ok.find(b => b.k === 'Binance Perp') || ok[0]).mid, fs_ = nice(ref * 0.0005);
  const FB = new Map(), FA = new Map();
  for (const b of ok) {
    for (const [p, q] of b.raw.b) { if (p < b.lo) break; const k = Math.floor(p / fs_), x = FB.get(k) || [0, 0]; x[0] += q; x[1] += p * q; FB.set(k, x); }
    for (const [p, q] of b.raw.a) { if (p > b.hi) break; const k = Math.ceil(p / fs_), x = FA.get(k) || [0, 0]; x[0] += q; x[1] += p * q; FA.set(k, x); }
  }
  const all = [...FB.values(), ...FA.values()].map(x => x[0]).sort((a, b) => a - b), fmed = all[Math.floor(all.length / 2)] || 1;
  const sh = ok.reduce((a, b) => a + b.B / (b.B + b.A), 0) / ok.length;
  track(c, FB, FA, fmed, fs_, ref, ok, sh);
  st.mid = ref; st.venues = ok.length; st.miss = res.filter(b => b.err).map(b => b.k);
}

function track(c, FB, FA, fmed, fs_, mid, ok, sh) {
  const st = S.coins[c], now = Date.now(), vk = ok.map(b => b.k).sort().join('|'), sameV = vk === st.vk; st.vk = vk;
  const cur = []; for (const [M, sd] of [[FB, 'b'], [FA, 'a']]) for (const x of M.values()) cur.push({ s: sd, q: x[0], p: x[1] / x[0], r: x[0] / fmed });
  for (const w of st.w) {
    let best = null; for (const x of cur) if (x.s === w.s && Math.abs(x.p - w.p) <= 1.5 * fs_ && (!best || x.q > best.q)) best = x;
    if (best && best.q >= 0.4 * w.qm) { Object.assign(w, { t1: now, miss: 0, q: best.q, r: best.r, p: best.p, lo: mid, hi: mid }); if (best.q > w.qm) w.qm = best.q; best.used = 1; }
    else { if (sameV) w.miss++; w.lo = Math.min(w.lo, mid); w.hi = Math.max(w.hi, mid); }
  }
  for (const x of cur) if (!x.used && x.r >= WALL_R && !st.w.some(w => w.s === x.s && Math.abs(w.p - x.p) <= 1.5 * fs_)) st.w.push({ s: x.s, p: x.p, q: x.q, qm: x.q, r: x.r, t0: now, t1: now, miss: 0, lo: mid, hi: mid });
  const keep = [];
  for (const w of st.w) {
    if (w.s === 'b' ? w.p < mid * 0.991 : w.p > mid * 1.009) continue; // вийшла за ±1% — мовчки забуваємо
    if (w.miss < 2) { keep.push(w); continue; }
    const life = (w.t1 - w.t0) / 6e4; if (life < WALL_LIFE) continue;
    const eaten = w.s === 'b' ? w.lo <= w.p * 1.001 : w.hi >= w.p * 0.999;
    const e = { t: now, c, s: w.s, p: w.p, u: w.qm * w.p, qm: w.qm, r: w.r, life, eaten, px: mid, sh };
    S.ev.push(e); tg(wallText(e));
    try { fs.appendFileSync(evFile, JSON.stringify(e) + '\n'); } catch {}
    log('подія', c, e.eaten ? 'зʼїли' : 'зняли', e.s, e.p);
  }
  st.w = keep.sort((a, b) => b.r - a.r).slice(0, 40);
}

// щоденний звіт о 09:00 Київ — щоб було видно, що сервер живий
function heartbeat() {
  const now = Date.now(), day = kyiv(now, { year: 'numeric', month: '2-digit', day: '2-digit' }), hh = +kyiv(now, { hour: '2-digit', hour12: false });
  if (hh !== 9 || S.lastBeat === day) return;
  S.lastBeat = day;
  const ev = S.ev.filter(e => now - e.t < 864e5); S.ev = ev;
  const rows = COINS.map(c => { const st = S.coins[c], n = ev.filter(e => e.c === c).length, long = st.w.filter(w => (now - w.t0) / 6e4 >= WALL_LIFE).length; return `${c}: ціна ${st.mid ? fpx(st.mid) : '—'}, майданчиків ${st.venues ?? 0}/7${st.miss && st.miss.length ? ` (нема: ${st.miss.join(', ')})` : ''}, подій за добу ${n}, довгих стін зараз ${long}`; });
  tg(`Сервер працює (з ${kyiv(S.started, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}).\n${rows.join('\n')}\nСторінка: ${PAGE}`);
}

// HTTP (за Caddy з HTTPS): /status — стан сервера для сторінки
function startHttp() {
  const port = +ENV.PORT || 8080;
  http.createServer((req, res) => {
    const now = Date.now();
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    if (req.url.startsWith('/status')) {
      const coins = {}; for (const c of COINS) { const st = S.coins[c]; coins[c] = { mid: st.mid, venues: st.venues ?? 0, missing: st.miss || [], walls: st.w.length, longWalls: st.w.filter(w => (now - w.t0) / 6e4 >= WALL_LIFE).length }; }
      res.end(JSON.stringify({ ok: true, started: S.started, now, coins, events24h: S.ev.filter(e => now - e.t < 864e5).length, wallR: WALL_R, wallLife: WALL_LIFE }));
      return;
    }
    res.statusCode = 404; res.end('{"ok":false}');
  }).listen(port, '127.0.0.1', () => log('http', port));
}

async function main() {
  startHttp();
  log('старт', COINS.join(','), 'R', WALL_R, 'life', WALL_LIFE);
  // перший прогін — перевірити майданчики і повідомити
  const first = [];
  for (const c of COINS) { try { await scanCoin(c); } catch (e) { log('scan', c, e.message); } const st = S.coins[c]; first.push(`${c}: ${st.venues ?? 0}/7 майданчиків${st.miss && st.miss.length ? ` (не відповіли: ${st.miss.join(', ')})` : ''}`); }
  tg(`✅ Сервер запущено. Стежу за стінами: ${COINS.join(', ')} — від ×${WALL_R}, що простояли ≥ ${WALL_LIFE} хв, перевірка кожні ${TICK / 1000} с.\n${first.join('\n')}\nЩодня о 09:00 — короткий звіт, що сервер живий.`);
  for (;;) {
    const t0 = Date.now();
    for (const c of COINS) { try { await scanCoin(c); } catch (e) { log('scan', c, e.message); } }
    try { heartbeat(); } catch (e) { log('beat', e.message); }
    await sleep(Math.max(1000, TICK - (Date.now() - t0)));
  }
}
main().catch(e => { log('fatal', e); process.exit(1); });
