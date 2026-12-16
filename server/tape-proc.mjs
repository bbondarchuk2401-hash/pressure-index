// Окремий процес «стрічка угод і живий стакан» (15.12.2026, Богдан: «всі угоди — як на ринок впливають кожні сто доларів»;
// дозволив перейти на сервер 12 $ і «запустити повний аналіз»). Запускає tape.mjs через fork — щоб не гальмувати worker.
//
// Угоди (websocket, без ваги запитів), 30 монет. Біржі (поле v):
//   bs — Binance спот, bp — Binance ф'ючерси, yp — Bybit ф'ючерси, os — OKX спот, op — OKX своп, cb — Coinbase (USD).
// Кожна угода — у 10-секундний зріз: tape-YYYY-MM-DD.jsonl
//   [t, монета, v, o, h, l, c, купили $, продали $, угод купівлі, угод продажу,
//    [купівлі $ за розміром: <100, 100–1k, 1k–10k, 10k–100k, ≥100k], [те саме продажі]]
// Купівля/продаж = сторона агресора (taker). Coinbase: side — сторона мейкера, тож агресор протилежний (виправлено 15.12 ≈ 21:45 Київ;
//   рядки cb у tape/big до цього часу мають купівлі й продажі навпаки).
// big-YYYY-MM-DD.jsonl — угоди ≥ 25 000 $: [T, монета, v, 'b'|'s', ціна, $]
// liq-YYYY-MM-DD.jsonl — ліквідації: [T, монета, v, 'L' (ліквідовано лонг) | 'S' (шорт), ціна, $]
//   Binance шле не більше 1 ліквідації на символ за секунду — недооцінка; Bybit allLiquidation — повніший.
// Живий стакан Binance ф'ючерсів BTC, ETH, SOL (diff-потік 500 мс + знімок):
//   book-YYYY-MM-DD.jsonl кожні 10 с: [t, монета, mid, біди $ у ±0,25/0,5/1/2 %, аски $ у ±0,25/0,5/1/2 %, топ-5 бідів [ціна,$], топ-5 асків]
//   (з 15.12 ≈ 21:45 останнє поле book — [біди, аски] стін, що жили < 2 с: «мерехтіння»)
//   wev-YYYY-MM-DD.jsonl — події стін, що прожили ≥ 2 с або були з'їдені (рівень ≥ ×5 медіани рівнів у ±0,25 % [до 16.12 — у ±2 %] і ≥ 100 000 $, у межах ±2 %): [t зникнення, монета, 'b'|'a', ціна, макс $, жила мс, 'eaten'|'pulled'|'away', відстань від ціни % при появі]
// Стан: tape-stat.json щохвилини. Зберігаємо 30 днів; події стін wev — 14 днів (≈2 000/хв ≈ 170 МБ/добу).
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const WS = require('./vendor/ws.cjs');
import { startCapit } from './capit.mjs';

const DIR = process.env.DATA_DIR || '/var/lib/pi';
const F = n => `${DIR}/${n}`;
const LIST = (process.env.WALL_COINS || 'BTC,ETH,SOL,ADA,SUI,ZEC,XLM,AVAX,TAO,ONDO,WLD,AAVE,HYPE,XRP,NEAR,BNB,UNI,LINK,QNT,BCH,LTC,HBAR,TRX,APT,ICP,DOT,MORPHO,SKY,LDO,VVV').split(',');
const BOOK_COINS = ['BTC', 'ETH', 'SOL'];
const SL = 10e3, BIG = 25000, KEEP_DAYS = 30;
const log = (...a) => console.log(new Date().toISOString(), '[стрічка]', ...a);
const day = t => new Date(t).toISOString().slice(0, 10);
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function J(u) { const r = await fetch(u, { signal: AbortSignal.timeout(20e3) }); if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + u); return r.json(); }

const stat = { pid: process.pid, since: Date.now(), msg: {}, perMin: {}, reconnect: {}, last: {}, err: [], cbRaw: {}, books: {}, rssMB: 0, cpuPct: 0 };
const errLog = (where, e) => { const m = `${new Date().toISOString().slice(11, 19)} ${where}: ${e && e.message || e}`; stat.err.unshift(m); stat.err.length = Math.min(stat.err.length, 20); log(m); };
const out = { tape: [], big: [], liq: [], book: [], wev: [] };
const CAP = startCapit({ F, LIST, log }); // тіньова модель «капітуляція → відскок» (16.12.2026)

// ---------- угоди → 10-секундні зрізи ----------
const EDGES = [100, 1e3, 1e4, 1e5];
const bucket = u => (u < EDGES[0] ? 0 : u < EDGES[1] ? 1 : u < EDGES[2] ? 2 : u < EDGES[3] ? 3 : 4);
const acc = new Map();
function trade(c, v, T, price, usd, sell) {
  if (!(price > 0) || !(usd > 0)) return;
  stat.msg[v] = (stat.msg[v] || 0) + 1; stat.last[v] = Date.now();
  const s = Math.floor(T / SL) * SL, k = `${s}|${c}|${v}`;
  let a = acc.get(k);
  if (!a) { a = { t: s, c, v, o: price, h: price, l: price, cl: price, b: 0, s: 0, nb: 0, ns: 0, bb: [0, 0, 0, 0, 0], sb: [0, 0, 0, 0, 0] }; acc.set(k, a); }
  if (price > a.h) a.h = price; if (price < a.l) a.l = price; a.cl = price;
  const q = bucket(usd);
  if (sell) { a.s += usd; a.ns++; a.sb[q] += usd; } else { a.b += usd; a.nb++; a.bb[q] += usd; }
  if (usd >= BIG) out.big.push([T, c, v, sell ? 's' : 'b', price, Math.round(usd)]);
  try { CAP.onTrade(c, v, T, price, usd); } catch (e) { errLog('capit', e); }
}
function liq(c, v, T, side, price, usd) { stat.msg[v + 'L'] = (stat.msg[v + 'L'] || 0) + 1; out.liq.push([T, c, v, side, price, Math.round(usd)]); try { CAP.onLiq(c, side, T, usd); } catch (e) { errLog('capit liq', e); } }

// ---------- websocket з автоперепідключенням ----------
function socket(name, url, { onOpen, onMsg, ping, pingMs = 20e3 }) {
  let ws, alive = 0, pinger;
  const open = () => {
    try { ws = new WS(url); } catch (e) { errLog(name, e); setTimeout(open, 10e3); return; }
    ws.on('open', () => { log(name, 'підключено'); alive = Date.now(); try { onOpen && onOpen(ws); } catch (e) { errLog(name + ' open', e); } if (ping) pinger = setInterval(() => { try { ws.send(ping); } catch {} }, pingMs); });
    ws.on('message', buf => { alive = Date.now(); try { onMsg(buf.toString()); } catch (e) { errLog(name + ' msg', e); } });
    ws.on('close', () => { clearInterval(pinger); stat.reconnect[name] = (stat.reconnect[name] || 0) + 1; setTimeout(open, 5e3); });
    ws.on('error', e => errLog(name, e));
  };
  open();
  setInterval(() => { if (alive && Date.now() - alive > 120e3) { alive = 0; try { ws.terminate(); } catch {} } }, 30e3);
}

// Binance спот і ф'ючерси (+ ліквідації)
function binance() {
  const st = m => LIST.map(c => `${c.toLowerCase()}usdt@aggTrade`).concat(m === 'bp' ? ['!forceOrder@arr'] : []).join('/');
  const handler = v => raw => {
    const d = JSON.parse(raw).data; if (!d) return;
    if (d.e === 'aggTrade') { const p = +d.p; trade(d.s.slice(0, -4), v, d.T, p, p * +d.q, d.m); }
    else if (d.e === 'forceOrder' && d.o && d.o.s.endsWith('USDT')) {
      const o = d.o, c = o.s.slice(0, -4); if (!LIST.includes(c)) return;
      const p = +o.ap || +o.p; liq(c, 'bp', o.T, o.S === 'SELL' ? 'L' : 'S', p, p * (+o.z || +o.q));
    }
  };
  socket('Binance спот', 'wss://stream.binance.com:9443/stream?streams=' + st('bs'), { onMsg: handler('bs') });
  // ф'ючерси: шлях /market (так само працює iceberg.mjs з 14.12)
  socket('Binance ф\'ючерси', 'wss://fstream.binance.com/market/stream?streams=' + st('bp'), { onMsg: handler('bp') });
}

// Bybit ф'ючерси: угоди + allLiquidation
function bybit() {
  const args = LIST.flatMap(c => [`publicTrade.${c}USDT`, `allLiquidation.${c}USDT`]);
  socket('Bybit', 'wss://stream.bybit.com/v5/public/linear', {
    ping: JSON.stringify({ op: 'ping' }),
    onOpen: ws => { for (let i = 0; i < args.length; i += 10) ws.send(JSON.stringify({ op: 'subscribe', args: args.slice(i, i + 10) })); },
    onMsg: raw => {
      const j = JSON.parse(raw); if (!j.topic || !j.data) return;
      if (j.topic.startsWith('publicTrade.')) for (const x of j.data) { const p = +x.p; trade(x.s.slice(0, -4), 'yp', +x.T, p, p * +x.v, x.S === 'Sell'); }
      else if (j.topic.startsWith('allLiquidation.')) for (const x of j.data) { const p = +x.p; liq(x.s.slice(0, -4), 'yp', +x.T, x.S === 'Buy' ? 'L' : 'S', p, p * +x.v); }
    },
  });
}

// OKX спот і своп (розмір свопу — у контрактах, множимо на ctVal)
async function okx() {
  const ct = {};
  try { const r = await J('https://www.okx.com/api/v5/public/instruments?instType=SWAP'); for (const x of r.data || []) if (x.settleCcy === 'USDT') ct[x.instId] = +x.ctVal; } catch (e) { errLog('OKX ctVal', e); }
  const args = LIST.flatMap(c => [{ channel: 'trades', instId: `${c}-USDT` }].concat(ct[`${c}-USDT-SWAP`] ? [{ channel: 'trades', instId: `${c}-USDT-SWAP` }] : []));
  socket('OKX', 'wss://ws.okx.com:8443/ws/v5/public', {
    ping: 'ping', pingMs: 25e3,
    onOpen: ws => { for (let i = 0; i < args.length; i += 20) ws.send(JSON.stringify({ op: 'subscribe', args: args.slice(i, i + 20) })); },
    onMsg: raw => {
      if (raw === 'pong') return;
      const j = JSON.parse(raw); if (!j.data || !j.arg || j.arg.channel !== 'trades') return;
      for (const x of j.data) {
        const id = x.instId, sw = id.endsWith('-SWAP'), c = id.split('-')[0], p = +x.px, q = +x.sz * (sw ? (ct[id] || 0) : 1);
        trade(c, sw ? 'op' : 'os', +x.ts, p, p * q, x.side === 'sell');
      }
    },
  });
}

// Coinbase (USD-пари, лише ті, що існують)
async function coinbase() {
  let ok = [];
  try { const r = await J('https://api.exchange.coinbase.com/products'); const have = new Set(r.filter(x => x.quote_currency === 'USD' && x.status === 'online').map(x => x.base_currency)); ok = LIST.filter(c => have.has(c)); } catch (e) { errLog('Coinbase products', e); ok = ['BTC', 'ETH', 'SOL']; }
  stat.cbCoins = ok;
  socket('Coinbase', 'wss://advanced-trade-ws.coinbase.com', {
    onOpen: ws => {
      ws.send(JSON.stringify({ type: 'subscribe', product_ids: ok.map(c => c + '-USD'), channel: 'market_trades' }));
      ws.send(JSON.stringify({ type: 'subscribe', product_ids: ['BTC-USD'], channel: 'heartbeats' }));
    },
    onMsg: raw => {
      const j = JSON.parse(raw); if (j.channel !== 'market_trades' || !j.events) return;
      for (const e of j.events) {
        if (e.type !== 'update') continue; // перший знімок (snapshot) — старі угоди, не беремо
        for (const x of e.trades || []) {
          const c = x.product_id.split('-')[0], p = +x.price;
          stat.cbRaw[x.side] = (stat.cbRaw[x.side] || 0) + 1;
          // 15.12 21:40: side у Coinbase market_trades — сторона мейкера (перевірено: при side=SELL ціна в 10-с зрізі росте). Агресор-продавець = side BUY.
          trade(c, 'cb', Date.parse(x.time), p, p * +x.size, x.side === 'BUY');
        }
      }
    },
  });
}

// ---------- живий стакан Binance ф'ючерсів (BTC, ETH, SOL) ----------
function liveBook(c) {
  const sym = c + 'USDT';
  const B = { bids: new Map(), asks: new Map(), last: 0, ready: false, buf: [], walls: new Map(), flick: [0, 0] };
  stat.books[c] = { ready: false, gaps: 0 };
  // Знімок — не частіше 1 разу на 10 хв на монету (15.12 21:20: часті знімки дали HTTP 429 від Binance).
  // Пропущене оновлення не страшне: diff-потік шле повну кількість на рівні, тож рівень виправиться при наступній зміні.
  let lastSnap = 0;
  async function snapshot() {
    if (Date.now() - lastSnap < 600e3) { B.ready = true; stat.books[c].ready = true; return; }
    lastSnap = Date.now();
    B.ready = false; B.bids.clear(); B.asks.clear(); B.walls.clear();
    try {
      const s = await J(`https://fapi.binance.com/fapi/v1/depth?symbol=${sym}&limit=1000`);
      for (const [p, q] of s.bids) B.bids.set(+p, +q);
      for (const [p, q] of s.asks) B.asks.set(+p, +q);
      B.last = s.lastUpdateId;
      const pend = B.buf.filter(e => e.u > B.last); B.buf = [];
      for (const e of pend) apply(e);
      B.ready = true; stat.books[c].ready = true;
    } catch (e) { errLog('стакан ' + c, e); B.ready = true; stat.books[c].ready = true; } // без знімка — далі на diff-потоці
  }
  function apply(e) {
    for (const [p, q] of e.b) { const P = +p, Q = +q; if (Q === 0) B.bids.delete(P); else B.bids.set(P, Q); }
    for (const [p, q] of e.a) { const P = +p, Q = +q; if (Q === 0) B.asks.delete(P); else B.asks.set(P, Q); }
    B.last = e.u;
  }
  socket('стакан ' + c, `wss://fstream.binance.com/public/stream?streams=${sym.toLowerCase()}@depth@500ms`, {
    onOpen: () => { B.buf = []; B.ready = false; lastSnap = 0; setTimeout(snapshot, 1500 + BOOK_COINS.indexOf(c) * 5000); },
    onMsg: raw => {
      const j = JSON.parse(raw), e = j.data || j; if (e.e !== 'depthUpdate') return;
      if (!B.ready) { B.buf.push(e); if (B.buf.length > 2000) B.buf.shift(); return; }
      if (e.pu !== B.last) stat.books[c].gaps = (stat.books[c].gaps || 0) + 1; // пропуск — рахуємо, але не перезапитуємо знімок
      apply(e); walls(e.E);
    },
  });
  // стіни: рівень ≥ ×5 медіани рівнів у ±2 % і ≥ 100 000 $
  function walls(t) {
    const bb = Math.max(...B.bids.keys()), ba = Math.min(...B.asks.keys()); if (!isFinite(bb) || !isFinite(ba)) return;
    const mid = (bb + ba) / 2, lvl = [];
    for (const [p, q] of B.bids) if (p >= mid * 0.98) lvl.push(['b', p, p * q]);
    for (const [p, q] of B.asks) if (p <= mid * 1.02) lvl.push(['a', p, p * q]);
    if (lvl.length < 20) return;
    // 16.12.2026: медіана — лише по рівнях у ±0,25% (там стакан повний для всіх монет). Раніше бралась у ±2%, а в BTC/ETH далекі рівні
    // приходять лише з diff-потоку (знімок 1000 рівнів ≈ ±0,27%), тож медіана була заниженою → «стін» у BTC/ETH у сотні разів більше, ніж у SOL.
    const near = lvl.filter(x => Math.abs(x[1] / mid - 1) <= 0.0025), src = near.length >= 10 ? near : lvl;
    const med = src.map(x => x[2]).sort((x, y) => x - y)[src.length >> 1], thr = Math.max(5 * med, 1e5);
    const now = new Set();
    for (const [s, p, u] of lvl) {
      if (u < thr) continue; const k = s + p; now.add(k);
      const w = B.walls.get(k);
      if (w) { if (u > w.max) w.max = u; } else B.walls.set(k, { s, p, t0: t, max: u, d0: (p / mid - 1) * 100 });
    }
    for (const [k, w] of B.walls) if (!now.has(k)) {
      const crossed = w.s === 'b' ? bb < w.p : ba > w.p;           // ціна пройшла рівень — стіну з'їли
      const far = Math.abs(w.p / mid - 1) > 0.02;                    // вийшла за ±2 % — «away»
      // 15.12: ~2 000 подій/хв, половина живе ≈1 с (маркет-мейкери переставляють заявки) → у файл лише ті, що прожили ≥ 2 с;
      // коротші — лічильник «мерехтіння» по боках у рядку book (останнє поле [біди, аски]).
      if (t - w.t0 >= 2000 || crossed) out.wev.push([t, c, w.s, w.p, Math.round(w.max), t - w.t0, crossed ? 'eaten' : far ? 'away' : 'pulled', +w.d0.toFixed(3)]);
      else B.flick[w.s === 'b' ? 0 : 1]++;
      B.walls.delete(k);
    }
  }
  setInterval(() => {
    if (!B.ready) return;
    const bb = Math.max(...B.bids.keys()), ba = Math.min(...B.asks.keys()), mid = (bb + ba) / 2, bands = [0.0025, 0.005, 0.01, 0.02];
    const sumB = bands.map(b => { let s = 0; for (const [p, q] of B.bids) if (p >= mid * (1 - b)) s += p * q; return Math.round(s); });
    const sumA = bands.map(b => { let s = 0; for (const [p, q] of B.asks) if (p <= mid * (1 + b)) s += p * q; return Math.round(s); });
    const top = (m, side) => [...m].filter(([p]) => side === 'b' ? p >= mid * 0.98 : p <= mid * 1.02).map(([p, q]) => [p, Math.round(p * q)]).sort((x, y) => y[1] - x[1]).slice(0, 5);
    out.book.push([Date.now(), c, +mid.toFixed(6), sumB, sumA, top(B.bids, 'b'), top(B.asks, 'a'), B.flick]); B.flick = [0, 0];
    // підрізати далекі рівні, щоб не росла пам'ять
    for (const p of B.bids.keys()) if (p < mid * 0.9) B.bids.delete(p);
    for (const p of B.asks.keys()) if (p > mid * 1.1) B.asks.delete(p);
  }, SL);
}

// ---------- запис ----------
function flush(all) {
  const cut = Date.now() - 2 * SL;
  for (const [k, a] of acc) if (all || a.t < cut) {
    out.tape.push([a.t, a.c, a.v, a.o, a.h, a.l, a.cl, Math.round(a.b), Math.round(a.s), a.nb, a.ns, a.bb.map(Math.round), a.sb.map(Math.round)]);
    acc.delete(k);
  }
  for (const [name, rows] of Object.entries(out)) {
    if (!rows.length) continue;
    const by = {};
    for (const r of rows) (by[day(r[0])] ||= []).push(JSON.stringify(r));
    for (const [d, L] of Object.entries(by)) { try { fs.appendFileSync(F(`${name}-${d}.jsonl`), L.join('\n') + '\n'); } catch (e) { errLog('запис', e); } }
    out[name] = [];
  }
}
setInterval(() => flush(false), 5e3);
let cpu0 = process.cpuUsage(), t0 = Date.now();
setInterval(() => {
  stat.perMin = { t: new Date().toISOString().slice(0, 16), ...stat.msg }; stat.msg = {};
  stat.rssMB = Math.round(process.memoryUsage().rss / 1048576);
  const cu = process.cpuUsage(cpu0); stat.cpuPct = Math.round((cu.user + cu.system) / 10 / (Date.now() - t0)); cpu0 = process.cpuUsage(); t0 = Date.now();
  stat.at = Date.now(); stat.capit = CAP.stat();
  try { fs.writeFileSync(F('tape-stat.json'), JSON.stringify(stat)); } catch {}
  try { for (const f of fs.readdirSync(DIR)) { const mm = f.match(/^(tape|big|liq|book|wev)-(\d{4}-\d\d-\d\d)\.jsonl$/); if (mm && Date.now() - Date.parse(mm[2]) > (mm[1] === 'wev' ? 14 : KEEP_DAYS) * 864e5) fs.unlinkSync(F(f)); } } catch {}
}, 60e3);
process.once('SIGTERM', () => { try { flush(true); } catch {} process.exit(0); });
process.on('uncaughtException', e => errLog('uncaught', e));
process.on('unhandledRejection', e => errLog('rejection', e));

log('старт, монет', LIST.length);
binance(); bybit(); okx(); coinbase();
for (const c of BOOK_COINS) liveBook(c);
