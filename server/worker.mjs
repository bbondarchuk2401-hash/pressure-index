// Серверна частина «Індексу тиску» (DigitalOcean, Франкфурт).
// 22.12.2026: сканер сетапів «Аналізу» з самонавчанням і моделлю «відкат у тренді», журнал знімань, DL/DH, перемикач режиму і журнал аномалій прибрано (збиткові).
// 1) Раз на ~5 хв знімає глибокі стакани по всьому списку монет і рахує стіни (±5%, кошики 0,1% ціни),
//    пам'ятає, скільки кожна стіна стоїть, пише walls.json для аналізу та історію для майбутнього бектесту.
// 4) Стежить за айсбергами/поповненням заявок на Binance Perp (iceberg.mjs) — поки лише запис і показ на графіку.
// 5) Журнал сценаріїв коридору (scenario.mjs) і щоденний запис потоків ETF по фондах (etf-funds.mjs).
// 6) Потік спот/перп і OI кожні 5 хв (flow.mjs), півроку історії (backfill.mjs) + сирі файли для дослідження (/hist).
// 7) Стрічка угод 4 бірж і живий стакан BTC/ETH/SOL — окремим процесом (tape.mjs → tape-proc.mjs).
// HTTP за Caddy (HTTPS): /hist, /status, /capit (тіньова модель «капітуляція → відскок», з 16.12), /scores?c=BTC (журнал балів v1/mtp/v2, з 17.12), /gdiv («ДИВ золота» по ширині ринку, з 18.12), /radar (картки по монетах і копія Liga P3 «лонг-аномалії» — radar-p3.json, з 17.12), /walls, /icebergs, /scenarios, /etf-funds?a=bitcoin, /vapid, /subscribe, /test-push.
import fs from 'node:fs';
import http from 'node:http';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { startIcebergs } from './iceberg.mjs';
import { startScenarios } from './scenario.mjs';
import { startEtfFunds } from './etf-funds.mjs';
import { startFlow } from './flow.mjs';
import { startBackfill } from './backfill.mjs';
import { startTape } from './tape.mjs';
import { startScores } from './scores.mjs';
import { startDeriv } from './deriv.mjs';
import { startRadar } from './radar.mjs';
import { startShelf } from './shelf.mjs'; // полиці з оцінкою, тривалість перекосу, повтор дня (26.12.2026)
import { startIdx2 } from './idx2.mjs'; // наш індекс і «як у Liquidar» поруч + журнал (26.12.2026)
import { startSweeps } from './sweep.mjs';
import { startMetricsBf } from './metrics-bf.mjs';
import { startNews } from './news.mjs'; // макро й новини монет (23.12.2026)
import { startCrowd } from './crowd.mjs'; // «натовп у пастці» (23.12.2026)
import { startSqueeze } from './squeeze.mjs'; // «затиснуті шорти», лонг (24.12.2026)
import { startQuiet } from './quiet.mjs'; // «тихий злам», шорт (24.12.2026)
import { startCompass } from './compass.mjs'; // «Компас 3», лонг і шорт + шанс дійти до рівня (24.12.2026)
import { startSide } from './side.mjs'; // «Бік BTC»: усі дані разом → один прогноз (25.12.2026)
import { startWhales } from './whales.mjs'; // «Великі гаманці» Hyperliquid: запис і папір (25.12.2026)
import { startBrain } from './brain.mjs'; // «Мозок»: вчиться обирати монету, розбирає кожну угоду (24.12.2026)
import { startEvening } from './evening.mjs'; // «вечір США» (23.12.2026)
import { startFlush } from './flush.mjs'; // «викид позицій» (23.12.2026)
import { startGdiv } from './gdiv.mjs';
import { startSimilar } from './similar.mjs'; // «Радар позицій»: форма як шорт SOL 28.12, рішення за Богданом (28.12.2026)
import { startSpot } from './spot.mjs'; // «Мій спот»: приватний портфель, лише з ключем (25.12.2026)
import { startUsers, isSys } from './users.mjs'; // кабінети інших людей (25.12.2026)
import zlib from 'node:zlib';
import { fork } from 'node:child_process';
import os from 'node:os';
const require = createRequire(import.meta.url);
const webpush = require('./vendor/web-push.cjs');

const ENV = process.env;
const LIST = (ENV.WALL_COINS || 'BTC,ETH,SOL,XRP,BNB,ADA,SUI,ZEC,XLM,AVAX,TAO,ONDO,WLD,AAVE,HYPE,NEAR,UNI,LINK,QNT,BCH,LTC,HBAR,TRX,APT,ICP,DOT,MORPHO,SKY,LDO,VVV').split(',').map(s => s.trim().toUpperCase()).filter(Boolean);
const DIR = ENV.DATA_DIR || '/var/lib/pi';
let TAPE = null, SCO = null, DERIV = null, RAD = null, SWP = null, GDV = null; // GDV — «ДИВ золота» по ширині ринку (gdiv.mjs, з 18.12) // SWP — магніт MG / MGF / MGW (sweep.mjs, з 18.12)
let FLU = null, EVE = null, CRW = null, SQZ = null, QBK = null, CPS = null, NEWS = null, BRN = null, SDE = null, SPT = null, WHL = null, USR = null, IX2 = null, SHF = null, SIM = null;
 // TAPE — стрічка угод і живий стакан (tape.mjs → tape-proc.mjs); SCO — журнал трьох бальних схем (scores.mjs, з 17.12)
const PAGE = 'https://bbondarchuk2401-hash.github.io/pressure-index/';
const SCAN_MIN = +ENV.SCAN_MIN || 5, WIN = 0.05, MIN_R = 3;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString(), ...a);
const F = n => `${DIR}/${n}`;
const readJ = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const writeJ = (f, v) => { try { fs.writeFileSync(f + '.tmp', JSON.stringify(v)); fs.renameSync(f + '.tmp', f); } catch (e) { log('write', f, e.message); } };
try { fs.mkdirSync(DIR, { recursive: true }); } catch {}
const nice = x => { const e = 10 ** Math.floor(Math.log10(x)), m = x / e; return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * e; };

// ---------- мережа ----------
// Binance: після 429/418 пауза (Retry-After, мін. 2 хв) — щоб не отримати бан IP
const PAUSE = {}, WT = { m: 0, u: 0, peak: 0, day: '' }; // WT — вага запитів fapi за хвилину (заголовок Binance, на весь IP): понад 1 800 з 2 400 чекаємо наступної хвилини (24.12.2026: о 21:02 UTC ліміт зірвав годинний розрахунок компаса)
async function J(url, ms = 15000) {
  const host = new URL(url).host;
  if (PAUSE[host] && Date.now() < PAUSE[host]) throw new Error('пауза після ліміту до ' + new Date(PAUSE[host]).toISOString().slice(11, 16) + ' UTC');
  const fw = host === 'fapi.binance.com' && !url.includes('/futures/data/'); if (fw && WT.m === Math.floor(Date.now() / 6e4) && WT.u > 1800) await sleep(6e4 - Date.now() % 6e4 + 300);
  const r = await fetch(url, { headers: { 'User-Agent': 'pressure-index/1.0', Accept: 'application/json' }, signal: AbortSignal.timeout(ms) });
  if (r.status === 429 || r.status === 418) { const ra = +r.headers.get('retry-after') || 0; PAUSE[host] = Date.now() + Math.max(120, ra) * 1000; log('ліміт', host, r.status, 'пауза', Math.max(120, ra), 'с'); }
  const w = fw && +r.headers.get('x-mbx-used-weight-1m'); if (w) { const d = new Date().toISOString().slice(0, 10); WT.m = Math.floor(Date.now() / 6e4); WT.u = w; if (WT.day !== d) { WT.day = d; WT.peak = 0; } WT.peak = Math.max(WT.peak, w); }
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}
const num = a => a.map(x => [+x[0], +x[1]]);
// глибокі стакани: Binance Spot 5000 рівнів, Binance Perp 1000, OKX Spot 5000, OKX Perp 400 (з 16.12), Bybit Perp 500 (максимум API), Coinbase (повний)
let OKXCT = null, OKXCT_T = 0;
async function okxCt(c) {
  if (!OKXCT || Date.now() - OKXCT_T > 864e5) { try { const r = await J('https://www.okx.com/api/v5/public/instruments?instType=SWAP'); const m = {}; for (const x of r.data || []) if (x.settleCcy === 'USDT') m[x.instId] = +x.ctVal; OKXCT = m; OKXCT_T = Date.now(); } catch (e) { if (!OKXCT) return 0; } }
  return OKXCT[`${c}-USDT-SWAP`] || 0;
}
// 16.12.2026 — стіни відносно «звичайного» рівня саме тих бірж, чий стакан покриває ціну кошика.
// Раніше: одна медіана на всі кошики ±5%, а біля ціни сумувались 5 бірж, далі — лише спот → далекі стіни занижувались,
// і список обрізався до 30 (20) найбільших на ОБИДВА боки — на BTC аски далі +0,75% не потрапляли.
function bookWalls(set, mid, bs, lo, hi) {
  const B = new Map(), A = new Map(), cov = [], NB = new Map(), NA = new Map(); // NB/NA: на скількох біржах кошик сам по собі ≥ ×3 медіани цієї біржі (з 17.12)
  for (const o of set) {
    const vb = new Map(), va = new Map();
    for (const [p, q] of o.b) { if (p < lo) break; if (p > mid) continue; const k = Math.floor(p / bs), x = vb.get(k) || [0, 0]; x[0] += p * q; x[1] += p * p * q; vb.set(k, x); }
    for (const [p, q] of o.a) { if (p > hi) break; if (p < mid) continue; const k = Math.ceil(p / bs), x = va.get(k) || [0, 0]; x[0] += p * q; x[1] += p * p * q; va.set(k, x); }
    const vals = [...vb.values(), ...va.values()].map(x => x[0]).sort((a, b) => a - b);
    if (!vals.length) continue;
    const lowP = Math.max(lo, o.b[o.b.length - 1][0]), highP = Math.min(hi, o.a[o.a.length - 1][0]);
    cov.push({ m: vals[vals.length >> 1], lowP, highP });
    const vm = vals[vals.length >> 1] * MIN_R;
    for (const [k, x] of vb) if (x[0] >= vm) NB.set(k, (NB.get(k) || 0) + 1);
    for (const [k, x] of va) if (x[0] >= vm) NA.set(k, (NA.get(k) || 0) + 1);
    for (const [k, x] of vb) { const y = B.get(k) || [0, 0]; y[0] += x[0]; y[1] += x[1]; B.set(k, y); }
    for (const [k, x] of va) { const y = A.get(k) || [0, 0]; y[0] += x[0]; y[1] += x[1]; A.set(k, y); }
  }
  const base = (s, p) => { let b = 0; for (const v of cov) if (s === 'b' ? p >= v.lowP : p <= v.highP) b += v.m; return b || 1; };
  const med = Math.round(cov.reduce((a, v) => a + v.m, 0)) || 1; // «звичайний» кошик біля ціни (сума медіан усіх бірж)
  const cur = [];
  for (const [M, s, N] of [[B, 'b', NB], [A, 'a', NA]]) for (const [k, x] of M) { const p = x[1] / x[0], r = x[0] / base(s, p); if (r >= MIN_R) cur.push({ n: Math.round(p / bs), s, p, u: x[0], r, v: N.get(k) || 0 }); }
  return { med, cur };
}
// найбільші стіни окремо на кожен бік
const perSide = (arr, n) => ['b', 'a'].flatMap(s => arr.filter(w => w.s === s).sort((x, y) => y.u - x.u).slice(0, n)).sort((x, y) => y.u - x.u);
const VEN = [
  { k: 'Binance Spot', f: async c => { const j = await J(`https://api.binance.com/api/v3/depth?symbol=${c}USDT&limit=5000`); return { b: num(j.bids), a: num(j.asks) }; } },
  { k: 'Binance Perp', f: async c => { const j = await J(`https://fapi.binance.com/fapi/v1/depth?symbol=${c}USDT&limit=1000`); return { b: num(j.bids), a: num(j.asks) }; } },
  { k: 'OKX Spot', f: async c => { const j = await J(`https://www.okx.com/api/v5/market/books-full?instId=${c}-USDT&sz=5000`); const d = j.data && j.data[0]; if (!d) throw new Error('нема лістингу'); return { b: num(d.bids), a: num(d.asks) }; } },
  // 16.12.2026: OKX Perp (своп), 400 рівнів, розмір у контрактах × ctVal
  { k: 'OKX Perp', f: async c => { const cv = await okxCt(c); if (!cv) throw new Error('нема лістингу'); const j = await J(`https://www.okx.com/api/v5/market/books-full?instId=${c}-USDT-SWAP&sz=5000`); const d = j.data && j.data[0]; if (!d) throw new Error('нема лістингу'); const m = a => a.map(x => [+x[0], +x[1] * cv]); const deep = { b: m(d.bids), a: m(d.asks) }; return { b: deep.b.slice(0, 400), a: deep.a.slice(0, 400), deep }; } }, // 26.12: 5 000 рівнів для полиць (deep); старі показники — ті самі 400
  { k: 'Bybit Perp', f: async c => { const j = await J(`https://api.bybit.com/v5/market/orderbook?category=linear&symbol=${c}USDT&limit=500`); if (!j.result || !j.result.b || !j.result.b.length) throw new Error('нема лістингу'); return { b: num(j.result.b), a: num(j.result.a) }; } },
  { k: 'Coinbase Spot', f: async c => { const j = await J(`https://api.exchange.coinbase.com/products/${c}-USD/book?level=2`, 20000); if (!j.bids) throw new Error('нема лістингу'); return { b: num(j.bids), a: num(j.asks) }; } },
];

// ---------- стіни ----------
// частка бідів у стакані ±1% (середнє по майданчиках набору)
function share1(set) {
  let sum = 0, n = 0;
  for (const o of set) { const m = (o.b[0][0] + o.a[0][0]) / 2, cov = Math.min(0.01, 1 - o.b[o.b.length - 1][0] / m, o.a[o.a.length - 1][0] / m - 1); if (!(cov > 0)) continue; let B = 0, A = 0; for (const [p, q] of o.b) { if (p < m * (1 - cov)) break; B += q; } for (const [p, q] of o.a) { if (p > m * (1 + cov)) break; A += q; } if (B + A > 0) { sum += B / (B + A); n++; } }
  return n ? +(sum / n).toFixed(4) : null;
}
// стіни одного ринку (спот або перп): ±3%, кошики як у зведених, стіна ≥ ×3 медіани ринку, вік між сканами;
// зникла сильна стіна (≥ ×5, стояла ≥ 20 хв) іде в журнал gone на 60 хв: e=1 — ціна дійшла до неї (з'їли), e=0 — зняли
const GONE = readJ(F('walls-gone.json'), {});
function mkt(key, set, mid, bs, now) {
  const { med, cur } = bookWalls(set, mid, bs, mid * 0.97, mid * 1.03);
  const st = WS[key] || (WS[key] = {}), seen = new Set();
  for (const w of cur) {
    let k2 = w.s + w.n;
    for (const d of [0, -1, 1]) { const kk = w.s + (w.n + d); if (st[kk] && !seen.has(kk)) { k2 = kk; break; } }
    seen.add(k2); const o = st[k2]; st[k2] = { s: w.s, p: w.p, u: w.u, r: w.r, v: w.v, t0: o ? o.t0 : now, t1: now, rm: Math.max(w.r, o && o.rm || 0) };
  }
  const g = (GONE[key] || []).filter(x => now - x.t < 36e5);
  for (const k of Object.keys(st)) if (!seen.has(k)) {
    const w = st[k];
    if ((w.rm || w.r) >= 5 && w.t1 - w.t0 >= 20 * 6e4 && Math.abs(w.p / mid - 1) <= 0.02) g.push({ s: w.s, p: +w.p.toPrecision(7), u: Math.round(w.u), r: +(w.rm || w.r).toFixed(1), age: Math.round((w.t1 - w.t0) / 6e4), e: (w.s === 'b' ? mid <= w.p * 1.001 : mid >= w.p * 0.999) ? 1 : 0, t: now });
    delete st[k];
  }
  GONE[key] = g;
  return { med: Math.round(med), walls: perSide(Object.values(st).map(w => ({ s: w.s, p: +w.p.toPrecision(7), u: Math.round(w.u), r: +w.r.toFixed(2), age: +((now - w.t0) / 6e4).toFixed(1), v: w.v ?? 0 })), 15), gone: g };
}

const WS = readJ(F('walls-state.json'), {}); // c -> { key -> { s, p, u, r, t0, t1 } }
const WALLS = { t: 0, coins: {} };
const VSTAT = {};

async function scanCoin(c) {
  const res = await Promise.all(VEN.map(v => v.f(c).then(o => ({ k: v.k, ...o }), e => ({ k: v.k, err: e.message }))));
  const ok = res.filter(o => !o.err && o.b.length && o.a.length);
  VSTAT[c] = { ok: ok.map(o => o.k), miss: res.filter(o => o.err).map(o => o.k + ': ' + o.err) };
  if (!ok.length) return;
  const ref = ok.find(o => o.k === 'Binance Perp') || ok[0], mid = (ref.b[0][0] + ref.a[0][0]) / 2;
  const bs = nice(mid * 0.001), lo = mid * (1 - WIN), hi = mid * (1 + WIN);
  const { med, cur } = bookWalls(ok, mid, bs, lo, hi);
  const now = Date.now(), st = WS[c] || (WS[c] = {});
  const seen = new Set();
  for (const w of cur) {
    // та сама стіна, якщо той самий бік і ±1 кошик
    let key = w.s + w.n;
    for (const d of [0, -1, 1]) { const kk = w.s + (w.n + d); if (st[kk] && !seen.has(kk)) { key = kk; break; } }
    seen.add(key);
    const o = st[key]; st[key] = { s: w.s, p: w.p, u: w.u, r: w.r, t0: o ? o.t0 : now, t1: now };
  }
  for (const k of Object.keys(st)) if (!seen.has(k)) delete st[k]; // зникла або пішла за ±5%
  const walls = perSide(Object.values(st).map(w => ({ s: w.s, p: +w.p.toPrecision(7), u: Math.round(w.u), r: +w.r.toFixed(2), age: +((now - w.t0) / 6e4).toFixed(1) })), 25);
  // частка бідів у стакані ±1% (середнє по майданчиках; якщо стакан біржі вужчий — у симетричному вікні, яке він покриває) — для індексу й сценаріїв
  let shSum = 0, shN = 0;
  for (const o of ok) { const m = (o.b[0][0] + o.a[0][0]) / 2, cov = Math.min(0.01, 1 - o.b[o.b.length - 1][0] / m, o.a[o.a.length - 1][0] / m - 1); if (!(cov > 0)) continue; let B = 0, A = 0; for (const [p, q] of o.b) { if (p < m * (1 - cov)) break; B += q; } for (const [p, q] of o.a) { if (p > m * (1 + cov)) break; A += q; } if (B + A > 0) { shSum += B / (B + A); shN++; } }
  WALLS.coins[c] = { mid: +mid.toPrecision(7), bs, med: Math.round(med), venues: ok.map(o => o.k), walls, sh1: shN ? +(shSum / shN).toFixed(4) : null, t: now };
  // 17.12.2026 (Радар): по кожній біржі біди/аски $ у ±1 % і ±2 % від ціни; null — стакан біржі не покриває смугу з обох боків
  WALLS.coins[c].vb = ok.map(o => {
    const m = (o.b[0][0] + o.a[0][0]) / 2, lo = o.b[o.b.length - 1][0], hi = o.a[o.a.length - 1][0], r = [];
    for (const w of [0.01, 0.02, 0.03, 0.05]) { // ±3/±5 % з 18.12 (Богдан: «а якщо смуга більша за ±1 %… це теж треба дослідити»)
      if (lo > m * (1 - w) || hi < m * (1 + w)) { r.push(null, null); continue; }
      let B = 0, A = 0; for (const [p, q] of o.b) { if (p < m * (1 - w)) break; B += p * q; } for (const [p, q] of o.a) { if (p > m * (1 + w)) break; A += p * q; }
      r.push(Math.round(B), Math.round(A));
    }
    return [o.k, ...r];
  });
  // 17.12.2026: стіни живого стакану Binance Perp (tape-proc → livewalls.json): REST-знімок ф'ючерсів бачить лише ±0,3 % у BTC,
  // тож далекі ф'ючерсні полиці беремо звідси. lw: [бік, ціна, $, вік с, ×медіани] — стоять ≥ 60 с. Чинником «Аналізу» поки не є.
  try { const L = readJ(F('livewalls.json'), null), x = L && L.coins && L.coins[c]; if (x && now - x.t < 120e3) WALLS.coins[c].lw = x.w; } catch {}
  // окремо спот і перп (для бальної картки «Сетап»): свої стіни, вік, частка бідів ±1% і журнал зниклих стін за годину
  try {
    const sp = ok.filter(o => /Spot/.test(o.k)), pp = ok.filter(o => /Perp/.test(o.k));
    if (sp.length) Object.assign(WALLS.coins[c], { sw: mkt(c + '|S', sp, mid, bs, now), shS: share1(sp), vS: sp.map(o => o.k) });
    if (pp.length) Object.assign(WALLS.coins[c], { pw: mkt(c + '|P', pp, mid, bs, now), shP: share1(pp), vP: pp.map(o => o.k) });
  } catch (e) { log('mkt', c, e.message); }
  try { if (SHF) await SHF.scan(c, ok); } catch (e) { log('полиці', c, e.message); }
  // історія для бектесту (файл на день UTC)
  // з 15.12.2026 — ще й стіни окремо спот (sw) і перп (pw), частка бідів ±1% (sh спільна, shS, shP) і зниклі сильні стіни (gS, gP)
  try {
    const X = WALLS.coins[c], ww = m => m ? m.walls.map(w => [w.s, w.p, w.u, w.r, w.age, w.v]) : null, gg = m => m ? m.gone.filter(g => g.t === now).map(g => [g.s, g.p, g.u, g.r, g.age, g.e]) : null;
    fs.appendFileSync(F(`hist-${new Date(now).toISOString().slice(0, 10)}.jsonl`), JSON.stringify({ t: now, c, mid: X.mid, med: Math.round(med), v: ok.length, w: walls.map(w => [w.s, w.p, w.u, w.r, w.age]),
      sh: X.sh1, shS: X.shS ?? null, shP: X.shP ?? null, sw: ww(X.sw), pw: ww(X.pw), gS: gg(X.sw), gP: gg(X.pw), lw: X.lw || null }) + '\n');
  } catch {}
}

async function scanLoop() {
  for (;;) {
    const t0 = Date.now();
    for (const c of LIST) { try { await scanCoin(c); } catch (e) { log('scan', c, e.message); } await sleep(4000); }
    WALLS.t = Date.now(); writeJ(F('walls.json'), WALLS); writeJ(F('walls-state.json'), WS); writeJ(F('walls-gone.json'), GONE);
    // історію тримаємо 60 днів
    try { for (const f of fs.readdirSync(DIR)) { const m = f.match(/^hist-(\d{4}-\d\d-\d\d)\.jsonl$/); if (m && Date.now() - Date.parse(m[1]) > 60 * 864e5) fs.unlinkSync(F(f)); } } catch {}
    log('стіни', Object.keys(WALLS.coins).length, 'монет за', Math.round((Date.now() - t0) / 1000), 'с');
    try { RAD && RAD.update(); } catch (e) { log('радар', e.message); }
    try { if (SWP) { SWP.update().then(() => { try { mgDraw(); } catch (e) { log('mgDraw', e.message); } }).catch(e => log('магніт', e.message)); } } catch (e) { log('магніт', e.message); }
    await sleep(Math.max(10e3, SCAN_MIN * 6e4 - (Date.now() - t0)));
  }
}

// ---------- сповіщення (Web Push) ----------
let VAPID = readJ(F('vapid.json'), null);
if (!VAPID) { VAPID = webpush.generateVAPIDKeys(); writeJ(F('vapid.json'), VAPID); }
webpush.setVapidDetails('mailto:noreply@example.com', VAPID.publicKey, VAPID.privateKey);
let SUBS = readJ(F('subs.json'), []);
let DRAW = readJ(F('drawings.json'), {});
// ключ власника: перший пристрій його «займає» (/claim), далі зміни — лише з ним; на сервері лише хеш
let KEYH = readJ(F('key.json'), null);
const hk = k => crypto.createHash('sha256').update(String(k)).digest('hex');
const keyOk = req => { const k = req.headers['x-key']; if (!KEYH || !k) return false; const a = Buffer.from(hk(k)), b = Buffer.from(KEYH.h); return a.length === b.length && crypto.timingSafeEqual(a, b); };
async function pushAll(payload, only) { // only — лише пристрої однієї людини (тест)
  const body = JSON.stringify(payload); let sent = 0;
  for (const s of SUBS.slice()) { if (only && (s.u || 'own') !== only) continue;
    try { await webpush.sendNotification(s, body, { TTL: 3600 }); sent++; }
    catch (e) { log('push', e.statusCode || e.message); if (e.statusCode === 404 || e.statusCode === 410) SUBS = SUBS.filter(x => x.endpoint !== s.endpoint); }
  }
  writeJ(F('subs.json'), SUBS); return sent;
}
// ---------- автомалювання магніту ----------
const AUTO_KEEP_H = 72;
const sec = ms => (ms ? Math.floor(ms / 1000) : null);
// Магніт за трендом BTC 1h (21.12.2026, Богдан: «я буду слідкувати за цими сетапами і дивитись їх на графіку»): кожен сетап, що пройшов фільтр,
// сам малюється позицією (вхід / стоп / тейк, потім вихід і R). Позначка mg:1 — чіпаємо лише свої; закриті тримаємо 72 год; стерте гумкою не повертається (mg-drawn.json).
let MG_DONE = new Set(readJ(F('mg-drawn.json'), []));
function mgItem(e) {
  const sg = e.side === 'L' ? 1 : -1, p0 = e.p0 || e.p, done = e.st === 'done';
  return { k: 'pos', side: e.side, tu: sec(e.t), entry: +p0, stop: +(p0 * (1 - sg * e.stopPct / 100)).toPrecision(7), tp1: null, tp2: +(p0 * (1 + sg * e.tpPct / 100)).toPrecision(7), c: e.c,
    lbl: e.kind === 'MGW' ? 'магніт · стіна' : 'магніт · ' + (e.mode === 'flat' ? 'флет' : 'тренд'), from: e.id, mg: 1, st: done ? 'closed' : 'open', endu: sec(e.t + 8 * 3600e3), tfu: sec(e.t), ttp1u: null,
    tcu: done ? sec(e.tEnd) : null, exit: done && e.exitP != null ? +e.exitP : null, res: done ? e.how : null, R: done ? e.R : null };
}
function mgDraw() {
  if (!SWP || !SWP.mgDraw) return;
  const now = Date.now(), keep = new Map();
  for (const e of SWP.mgDraw()) if (e.st === 'open' || (e.st === 'done' && e.tEnd && now - e.tEnd < AUTO_KEEP_H * 3600e3)) keep.set(e.id, e);
  const coins = new Set([...keep.values()].map(e => e.c));
  for (const c in DRAW) if ((DRAW[c].items || []).some(x => x.mg)) coins.add(c);
  let ch = 0;
  for (const c of coins) {
    const old = (DRAW[c] && DRAW[c].items) || [], items = [];
    for (const x of old) { if (!x.mg) { items.push(x); continue; } const e = keep.get(x.from); if (e) items.push(mgItem(e)); }
    for (const e of keep.values()) { if (e.c !== c || MG_DONE.has(e.id) || items.some(x => x.from === e.id)) continue; items.push(mgItem(e)); }
    if (JSON.stringify(items) !== JSON.stringify(old)) { DRAW[c] = { t: Date.now(), items }; ch++; }
  }
  const done = [...keep.keys()].filter(id => MG_DONE.has(id) || Object.values(DRAW).some(v => (v.items || []).some(x => x.from === id)));
  if (done.length !== MG_DONE.size || done.some(id => !MG_DONE.has(id))) { MG_DONE = new Set(done); writeJ(F('mg-drawn.json'), done); }
  if (ch) { writeJ(F('drawings.json'), DRAW); log('магніт за трендом: малюнки змінено, монет', ch); }
}

// ---------- тестові позиції систем на графіку (25.12.2026, Богдан: «хай заодно малює позиції на графіку. Так ще і я буду дивитись») ----------
// Відкриті угоди «Мозку», «Компаса 3», «Затиснутих шортів», «Натовпу в пастці» і прогноз «Бік BTC» по монетах списку. Позначка sy:1 — чіпаємо лише свої; закриті тримаємо 72 год; стерте гумкою не повертається (sys-drawn.json).
let SY_DONE = new Set(readJ(F('sys-drawn.json'), []));
function sysItem(e, name) { const L = e.side === 'L', sd = e.id.startsWith('SD-'), done = e.st === 'done', R = done ? (sd ? (e.win ? 1 : -1) : e.R) : null;
  return { k: 'pos', side: e.side, tu: sec(e.tIn), entry: +e.p, stop: +(sd ? (L ? e.dn : e.up) : e.sl), tp1: null, tp2: +(sd ? (L ? e.up : e.dn) : e.tp), c: e.c || 'BTC', lbl: name, from: e.id, sy: 1, st: done ? 'closed' : 'open', endu: null, tfu: sec(e.tIn), ttp1u: null,
    tcu: done ? sec(e.tEnd) : null, exit: done ? +(sd ? (e.hit === 'L' ? e.up : e.hit === 'S' ? e.dn : L ? e.dn : e.up) : e.exitP) : null, res: done ? (sd ? (e.win ? 'влучив' : 'промах') : e.how) : null, R: R == null ? null : +(+R).toFixed(2) }; }
function sysDraw() {
  const now = Date.now(), keep = new Map(), own = new Set(LIST);
  for (const [S, name] of [[BRN, 'Мозок'], [CPS, 'Компас'], [SQZ, 'Затиснуті шорти'], [CRW, 'Натовп у пастці'], [SDE, 'прогноз'], [SIM && { get: () => ({ list: SIM.chart() }) }, 'Радар позицій']]) { let L = []; try { L = S ? S.get().list : []; } catch {} for (const e of L || []) if (own.has(e.c || 'BTC') && e.id && e.tIn && (e.st === 'open' || (e.st === 'done' && e.tEnd && now - e.tEnd < AUTO_KEEP_H * 3600e3))) keep.set(e.id, sysItem(e, name)); }
  const coins = new Set([...keep.values()].map(x => x.c)); for (const c in DRAW) if ((DRAW[c].items || []).some(x => x.sy)) coins.add(c);
  let ch = 0; for (const c of coins) { const old = (DRAW[c] && DRAW[c].items) || [], items = old.filter(x => !x.sy || keep.has(x.from)).map(x => x.sy ? keep.get(x.from) : x);
    for (const [id, x] of keep) if (x.c === c && !SY_DONE.has(id) && !items.some(q => q.from === id)) items.push(x);
    if (JSON.stringify(items) !== JSON.stringify(old)) { DRAW[c] = { t: Date.now(), items }; ch++; } }
  const done = [...keep.keys()]; if (done.length !== SY_DONE.size || done.some(id => !SY_DONE.has(id))) { SY_DONE = new Set(done); writeJ(F('sys-drawn.json'), done); }
  if (ch) { writeJ(F('drawings.json'), DRAW); log('позиції систем на графіку: змінено монет', ch); }
}
setTimeout(() => setInterval(() => { try { sysDraw(); } catch (e) { log('sysDraw', e.message); } }, 60e3), 200e3);

// ---------- HTTP ----------
const STARTED = Date.now();
function send(res, code, obj) { res.statusCode = code; res.end(typeof obj === 'string' ? obj : JSON.stringify(obj)); }
function readBody(req, max = 2e4) { return new Promise(r => { let b = ''; req.on('data', d => { b += d; if (b.length > max) req.destroy(); }); req.on('end', () => { try { r(JSON.parse(b || '{}')); } catch { r(null); } }); }); }
http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Key');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return send(res, 204, '');
  const u = req.url.split('?')[0];
  try {
    const who = req.headers['x-key'] ? (USR ? USR.who(req) : keyOk(req) ? 'own' : null) : null; // own — власник, id — людина з кабінетом, null — гість
    if (u === '/status') return send(res, 200, { ok: true, started: STARTED, now: Date.now(), coins: LIST.length, wallsAt: WALLS.t, wallCoins: Object.keys(WALLS.coins).length, venues: VSTAT, subs: SUBS.length, icebergs: ICE ? ICE.status() : null, tape: TAPE ? TAPE.status() : null, deriv: DERIV ? DERIV.status() : null, sys: SYS() });
    if (u === '/capit') { const j = readJ(F('capit.json'), null); return j ? send(res, 200, j) : send(res, 503, { ok: false, err: 'журнал ще порожній' }); }
    if (u === '/small') { const j = readJ(F('small.json'), null); return j ? send(res, 200, j) : send(res, 503, { ok: false, err: 'журнал ще порожній' }); } // «проти дрібних» (small.mjs, 22.12)
    if (u === '/walls') return send(res, 200, WALLS);
    if (u === '/shelves') { const c = (new URL(req.url, 'http://x').searchParams.get('c') || '').toUpperCase(), x = SHF && SHF.get(c || null); return x ? send(res, 200, x) : send(res, 503, { ok: false, err: 'полиці ще збираються' }); }
    if (u === '/replay') { const q = new URL(req.url, 'http://x').searchParams, x = SHF && await SHF.replay((q.get('c') || '').toUpperCase(), +q.get('from'), +q.get('to')); return x ? send(res, 200, { rows: x }) : send(res, 400, { ok: false, err: 'монета або час' }); }
    if (u === '/similar') { if (!SIM) return send(res, 503, { ok: false, err: 'радар позицій не працює' });
      if (req.method === 'POST') { if (who !== 'own') return send(res, 403, { ok: false, err: 'відповідає лише власник' }); const r = SIM.decide(await readBody(req)); return send(res, r.ok ? 200 : r.code, r); }
      return send(res, 200, SIM.get()); }
    if (u === '/idx2') return IX2 ? send(res, 200, IX2.get()) : send(res, 503, { ok: false, err: 'два індекси не працюють' });
    // «Удари по стіні» (26.12): живі стіни ф'ючерсів Binance [бік, ціна, $, вік с, ×, найбільший $, з'їдено угодами $, ударів] і зниклі за годину
    if (u === '/hits') { const c = (new URL(req.url, 'http://x').searchParams.get('c') || '').toUpperCase(), L = readJ(F('livewalls.json'), null), x = L && L.coins && L.coins[c]; return x ? send(res, 200, { t: x.t, mid: x.mid, w: x.w, h: x.h || [], hn: x.hn || null }) : !LIST.includes(c) ? send(res, 400, { ok: false, err: 'вкажи монету зі списку: /hits?c=BTC' }) : send(res, 503, { ok: false, err: 'стакан ще збирається' }); }
    // 17.12.2026: хто домінує за 1 год по кожній монеті (для підсвітки назв монет угорі сторінки): [купили $, продали $] усі 6 бірж, спот, перп
    if (u === '/flow1h') { const f = readJ(F('flow1h.json'), null); if (!f) return send(res, 503, { ok: false }); const o = {}; for (const [c, V] of Object.entries(f.coins || {})) { const a = [0, 0, 0, 0, 0, 0]; for (const [v, x] of Object.entries(V)) { const k = ['bs', 'os', 'cb'].includes(v) ? 2 : 4; a[0] += x[0]; a[1] += x[1]; a[k] += x[0]; a[k + 1] += x[1]; } o[c] = a; } return send(res, 200, { t: f.t, since: f.since, coins: o }); }
    if (u === '/mg-trend') return SWP && SWP.mgTrend ? send(res, 200, SWP.mgTrend()) : send(res, 503, { ok: false, err: 'магніт за трендом не працює' });
    if (u === '/mg-wall') return SWP && SWP.mgWall ? send(res, 200, SWP.mgWall()) : send(res, 503, { ok: false, err: 'магніт + стіна не працює' });
    if (u === '/news') return NEWS ? send(res, 200, NEWS.get()) : send(res, 503, { ok: false, err: 'новини не працюють' });
    if (u === '/squeeze') return SQZ ? send(res, 200, SQZ.get()) : send(res, 503, { ok: false, err: '«затиснуті шорти» не працює' });
    if (u === '/compass') return CPS ? send(res, 200, CPS.get()) : send(res, 503, { ok: false, err: '«компас» не працює' });
    if (u === '/whales') return WHL ? send(res, 200, WHL.get()) : send(res, 503, { ok: false, err: '«великі гаманці» не працюють' });
    if (u === '/side') return SDE ? send(res, 200, SDE.get()) : send(res, 503, { ok: false, err: '«бік BTC» не працює' });
    if (u === '/brain') return BRN ? send(res, 200, BRN.get()) : send(res, 503, { ok: false, err: '«мозок» не працює' });
    if (u === '/brain-review') return BRN ? send(res, 200, BRN.review(Math.min(400, Math.max(1, +(new URL(req.url, 'http://x').searchParams.get('days')) || 7)))) : send(res, 503, { ok: false, err: '«мозок» не працює' }); // посилка для тижневої незалежної перевірки
    if (u === '/reach') { const j = CPS && CPS.reach(); return j ? send(res, 200, j) : send(res, 503, { ok: false, err: 'ще рахується' }); }
    if (u === '/quiet') return QBK ? send(res, 200, QBK.get()) : send(res, 503, { ok: false, err: '«тихий злам» не працює' });
    if (u === '/crowd') return CRW ? send(res, 200, CRW.get()) : send(res, 503, { ok: false, err: '«натовп у пастці» не працює' });
    if (u === '/evening') return EVE ? send(res, 200, EVE.get()) : send(res, 503, { ok: false, err: '«вечір США» не працює' });
    if (u === '/flush') return FLU ? send(res, 200, FLU.get()) : send(res, 503, { ok: false, err: '«викид позицій» не працює' });
    if (u === '/liq-model') return SWP ? send(res, 200, SWP.model(/[?&]all=1/.test(req.url))) : send(res, 503, { ok: false, err: 'модель не працює' });
    if (u === '/gdiv') return GDV ? send(res, 200, GDV.get()) : send(res, 503, { ok: false, err: 'журнал ДИВ золота не працює' });
    if (u === '/radar') return RAD ? send(res, 200, RAD.get()) : send(res, 503, { ok: false, err: 'радар не працює' });
    if (u === '/scores') { if (!SCO) return send(res, 503, { ok: false, err: 'журнал балів не працює' }); const c = (new URL(req.url, 'http://x').searchParams.get('c') || '').toUpperCase(); return send(res, 200, SCO.get(c || null)); }
    if (u === '/scenarios') return SCN ? send(res, 200, SCN.get()) : send(res, 503, { ok: false, err: 'журнал сценаріїв не працює' });
    if (u === '/etf-funds') { if (!ETFF) return send(res, 503, { ok: false }); const a = new URL(req.url, 'http://x').searchParams.get('a') || 'bitcoin'; return send(res, 200, ETFF.get(a)); }
    if (u === '/icebergs') { if (!ICE) return send(res, 503, { ok: false, err: 'детектор айсбергів не працює' }); const q = new URL(req.url, 'http://x').searchParams; const c = (q.get('c') || '').toUpperCase(); if (q.get('near')) return send(res, 200, { status: ICE.status(), near: ICE.near() }); return send(res, 200, c ? ICE.get(c) : { status: ICE.status(), last24h: ICE.summary() }); }
    if (u === '/claim' && req.method === 'GET') return send(res, 200, { claimed: !!KEYH, mine: !!who, role: who === 'own' ? 'owner' : who ? 'user' : null, uid: who, name: who && who !== 'own' ? USR.name(who) : null, acct: who ? USR.acct(who) : null });
    if (u === '/claim' && req.method === 'POST') {
      const b = await readBody(req); const k = b && String(b.key || '');
      if (k.length < 20) return send(res, 400, { ok: false });
      if (!KEYH) { KEYH = { h: hk(k), t: Date.now() }; writeJ(F('key.json'), KEYH); log('ключ власника встановлено'); return send(res, 200, { ok: true, claimed: true }); }
      return hk(k) === KEYH.h ? send(res, 200, { ok: true }) : send(res, 403, { ok: false, err: 'ключ уже встановлено іншим пристроєм' });
    }
    // «Мій спот»: і читання, і запис — лише з ключем власника
    if (u === '/spot') {
      if (!who) return send(res, 403, { ok: false, err: 'потрібен ключ' });
      const SPX = who === 'own' ? SPT : USR.spot(who); if (!SPX) return send(res, 503, { ok: false, err: '«мій спот» не працює' });
      if (req.method === 'POST') return SPX.set(await readBody(req)) ? send(res, 200, { ok: true }) : send(res, 400, { ok: false, err: 'перевір список' });
      return send(res, 200, SPX.get());
    }
    // ф'ючерсний рахунок: депозит і ризик на угоду — кожному свій
    if (u === '/acct') {
      if (!who || !USR) return send(res, 403, { ok: false, err: 'потрібен ключ' });
      if (req.method === 'POST') { const a = USR.setAcct(who, await readBody(req)); return a ? send(res, 200, { ok: true, acct: a }) : send(res, 400, { ok: false, err: 'депозит має бути більший за нуль, ризик від 0,05 до 5 %' }); }
      return send(res, 200, { ok: true, acct: USR.acct(who) });
    }
    // кабінети: лише власник
    if (u === '/users') {
      if (who !== 'own' || !USR) return send(res, 403, { ok: false, err: 'лише власник' });
      if (req.method === 'POST') { const b = await readBody(req) || {}; if (b.del) return USR.del(b.del) ? send(res, 200, { ok: true, users: USR.list() }) : send(res, 404, { ok: false, err: 'такого кабінету немає' }); const x = USR.add(b.name); return x ? send(res, 200, { ok: true, ...x, users: USR.list() }) : send(res, 400, { ok: false, err: 'впиши ім’я; кабінетів може бути не більше 5' }); }
      return send(res, 200, { ok: true, users: USR.list() });
    }
    // малюнки на графіку — спільні для всіх пристроїв (останній запис перемагає, окремо для кожної монети)
    if (u === '/drawings' && req.method === 'GET') { const c = (new URL(req.url, 'http://x').searchParams.get('c') || '').toUpperCase(); if (/[?&]me=1/.test(req.url) && who !== 'own' && USR && /^[A-Z0-9]{1,12}$/.test(c)) return send(res, 200, USR.draw(who, c)); const all = DRAW; return send(res, 200, c ? (all[c] || { t: 0, items: [] }) : Object.fromEntries(Object.entries(all).map(([k, v]) => [k, v.t]))); }
    if (u === '/drawings' && req.method === 'POST') {
      if (!who) return send(res, 403, { ok: false, err: 'потрібен ключ' });
      const b = await readBody(req, 3e5); const c = b && String(b.c || '').toUpperCase();
      if (!c || !/^[A-Z0-9]{1,12}$/.test(c) || !Array.isArray(b.items) || b.items.length > 300) return send(res, 400, { ok: false });
      const t = Math.min(+b.t || Date.now(), Date.now() + 6e4); if (who !== 'own') { const r = USR.setDraw(who, c, b.items, t); return send(res, r.ok ? 200 : 409, r); } if (DRAW[c] && DRAW[c].t > t) return send(res, 409, { ok: false, cur: DRAW[c] });
      DRAW[c] = { t, items: b.items }; writeJ(F('drawings.json'), DRAW); return send(res, 200, { ok: true, t });
    }
    // сирі файли історії для дослідження «що передує руху» (лише читання, gzip): /hist — список, /hist?f=hist-2026-12-15.jsonl
    if (u === '/hist') {
      const f = new URL(req.url, 'http://x').searchParams.get('f');
      if (!f) return send(res, 200, fs.readdirSync(DIR).filter(n => /^(brain-rows|brain-lab|side-rows|dig|similar|whale-moves|whale-pos|whale-set)-\d{4}-\d\d\.jsonl$|^(hist|flow|tape|big|liq|book|wev|deriv|radar)-[\d-]+\.jsonl$|^flow-bf\.jsonl$|^macro-hist\.jsonl$|^(bf[67]|mx|fr|ka|ma|kb|mb|kc|kd|md|sh|fu|cb|dv|z[kfmh])-[A-Z0-9]+\.jsonl$|^(?:[km][abcd]|sh|fu|cb|dv|z[kfmh])-[A-Z0-9]+\.done$/.test(n)).map(n => ({ f: n, size: fs.statSync(F(n)).size })));
      if (!/^(brain-rows|brain-lab|side-rows|dig|similar|whale-moves|whale-pos|whale-set)-\d{4}-\d\d\.jsonl$|^(hist|flow|tape|big|liq|book|wev|deriv|radar)-\d{4}-\d\d-\d\d\.jsonl$|^flow-bf\.jsonl$|^macro-hist\.jsonl$|^(bf[67]|mx|fr|ka|ma|kb|mb|kc|kd|md|sh|fu|cb|dv|z[kfmh])-[A-Z0-9]+\.jsonl$|^(?:[km][abcd]|sh|fu|cb|dv|z[kfmh])-[A-Z0-9]+\.done$/.test(f) || !fs.existsSync(F(f))) return send(res, 404, { ok: false });
      res.setHeader('Content-Type', 'application/gzip'); res.statusCode = 200; fs.createReadStream(F(f)).pipe(zlib.createGzip({ level: 6 })).pipe(res); return;
    }
    if (u === '/vapid') return send(res, 200, { key: VAPID.publicKey });
    if (u === '/subscribe' && req.method === 'POST') {
      if (!who) return send(res, 403, { ok: false, err: 'потрібен ключ' });
      const s = await readBody(req); if (!s || !s.endpoint || !s.keys) return send(res, 400, { ok: false });
      SUBS = SUBS.filter(x => x.endpoint !== s.endpoint); if (who !== 'own' && SUBS.filter(x => x.u === who).length >= 5) return send(res, 400, { ok: false, err: 'не більше 5 пристроїв' }); SUBS.push({ endpoint: s.endpoint, keys: s.keys, ...(who !== 'own' ? { u: who } : {}) }); writeJ(F('subs.json'), SUBS);
      return send(res, 200, { ok: true, subs: SUBS.length });
    }
    if (u === '/test-push' && req.method === 'POST') { if (!who) return send(res, 403, { ok: false, err: 'потрібен ключ' }); const n = await pushAll({ title: 'Індекс тиску', body: `Сповіщення працюють. Сервер стежить за ${LIST.length} монетами.`, url: PAGE + '#an', tag: 'test' }, who); return send(res, 200, { ok: true, sent: n }); }
    send(res, 404, { ok: false });
  } catch (e) { send(res, 500, { ok: false, err: e.message }); }
}).listen(+ENV.PORT || 8080, '127.0.0.1', () => log('http', +ENV.PORT || 8080));

log('старт', LIST.length, 'монет');
let ICE = null;
try { ICE = startIcebergs({ LIST, DIR, F, log, readJ, writeJ }); } catch (e) { log('айсберги не стартували', e.message); }
let SCN = null, ETFF = null;
try { SCN = startScenarios({ LIST, F, log, readJ, writeJ, J, WALLS, sleep }); } catch (e) { log('сценарії не стартували', e.message); }
try { ETFF = startEtfFunds({ F, log, readJ, writeJ, J, sleep }); } catch (e) { log('ETF по фондах не стартували', e.message); }
try { startFlow({ LIST, F, log, J, sleep, fs }); } catch (e) { log('потік не стартував', e.message); }
try { startBackfill({ LIST, F, log, J, sleep, fs }); } catch (e) { log('півроку історії не стартувало', e.message); }
try { startMetricsBf({ LIST, F, log, J, sleep, fs }); } catch (e) { log('рік OI не стартував', e.message); }
try { if (!fs.existsSync(F('zh-ALL.done'))) { const a = fork(new URL('./archive.mjs', import.meta.url), [DIR, LIST.join(',')], { execArgv: ['--max-old-space-size=160'] }); a.on('error', e => log('архів', e.message)); } } catch (e) { log('архів не стартував', e.message); }
try { TAPE = startTape({ F, log, fs }); } catch (e) { log('стрічка угод не стартувала', e.message); }
try { SCO = startScores({ LIST, F, log, J, sleep, WALLS }); } catch (e) { log('журнал балів не стартував', e.message); }
try { RAD = startRadar({ LIST, F, log, J, readJ, writeJ, WALLS, fs }); } catch (e) { log('радар не стартував', e.message); }
try { SWP = startSweeps({ LIST, F, log, J, readJ, writeJ, WALLS, ICE, sleep, pushAll, PAGE }); } catch (e) { log('свіпи не стартували', e.message); }
try { NEWS = startNews({ LIST, F, log, readJ, writeJ, sleep }); } catch (e) { log('новини не стартували', e.message); }
try { SQZ = startSqueeze({ LIST, F, log, J, readJ, writeJ, sleep, pushAll, PAGE }); } catch (e) { log('затиснуті шорти не стартували', e.message); }
try { CPS = startCompass({ LIST, F, log, J, readJ, writeJ, sleep, pushAll, PAGE }); } catch (e) { log('компас не стартував', e.message); }
try { SDE = startSide({ F, log, J, readJ, writeJ, sleep, pushAll, PAGE }); } catch (e) { log('бік BTC не стартував', e.message); }
try { WHL = startWhales({ F, log, readJ, writeJ, sleep }); } catch (e) { log('великі гаманці не стартували', e.message); }
try { BRN = startBrain({ LIST, F, log, J, readJ, writeJ, sleep, MODEL: new URL('../brain/model.json', import.meta.url), NORM: new URL('../brain/norm.json', import.meta.url).pathname }); } catch (e) { log('мозок не стартував', e.message); }
try { QBK = startQuiet({ LIST, F, log, J, readJ, writeJ, sleep, pushAll, PAGE }); } catch (e) { log('тихий злам не стартував', e.message); }
try { CRW = startCrowd({ LIST, F, log, J, readJ, writeJ, sleep, pushAll, PAGE }); } catch (e) { log('натовп не стартував', e.message); }
try { EVE = startEvening({ LIST, F, log, J, readJ, writeJ, sleep, pushAll, PAGE }); } catch (e) { log('вечір США не стартував', e.message); }
try { FLU = startFlush({ LIST, F, log, J, readJ, writeJ, sleep, pushAll, PAGE }); } catch (e) { log('викид не стартував', e.message); }
try { GDV = startGdiv({ LIST, F, log, J, readJ, writeJ, sleep, pushAll, PAGE }); } catch (e) { log('ДИВ золота не стартував', e.message); }
try { SPT = startSpot({ F, log, J, readJ, writeJ, sleep, bookWalls, nice }); } catch (e) { log('мій спот не стартував', e.message); }
try { USR = startUsers({ F, log, readJ, writeJ, ownerOk: keyOk, sysDraws: c => ({ t: DRAW[c] ? DRAW[c].t : 0, items: ((DRAW[c] || {}).items || []).filter(isSys) }), dropSubs: id => { SUBS = SUBS.filter(x => x.u !== id); writeJ(F('subs.json'), SUBS); },
  makeSpot: (file, delay) => startSpot({ F, log, J, readJ, writeJ, sleep, bookWalls, nice, file, delay }) }); } catch (e) { log('кабінети не стартували', e.message); }
try { SHF = startShelf({ LIST, F, log, readJ, writeJ, fs, WALLS }); } catch (e) { log('полиці не стартували', e.message); }
try { SIM = startSimilar({ LIST, F, log, J, readJ, writeJ, sleep, fs, WALLS, shelves: c => SHF && SHF.get(c), compass: () => CPS && CPS.get().mk }); } catch (e) { log('радар позицій не стартував', e.message); }
try { IX2 = startIdx2({ LIST, F, log, readJ, writeJ, WALLS, fs }); } catch (e) { log('два індекси не стартували', e.message); }
try { DERIV = startDeriv({ LIST, F, log, J, sleep, fs, onMin: rows => IX2 && IX2.onMin(rows) }); } catch (e) { log('фандинг/лонг-шорт не стартували', e.message); }

// Навантаження всього сервера (15.12.2026: рішення, чи потрібен тариф 12 $): середнє завантаження CPU за 1/5/15 хв (1,0 = ядро зайняте повністю),
// пам'ять, диск. Пік за добу — sysPeak (скидається о 00:00 UTC).
const sysPeak = { day: '', load1: 0, memUsedMB: 0 };
function SYS() {
  const l = os.loadavg(), tot = os.totalmem(), free = os.freemem(), used = Math.round((tot - free) / 1048576), d = new Date().toISOString().slice(0, 10);
  if (sysPeak.day !== d) Object.assign(sysPeak, { day: d, load1: 0, memUsedMB: 0 });
  sysPeak.load1 = Math.max(sysPeak.load1, l[0]); sysPeak.memUsedMB = Math.max(sysPeak.memUsedMB, used);
  let disk = null; try { const f = fs.statfsSync(DIR); disk = { totalGB: +(f.blocks * f.bsize / 1e9).toFixed(1), freeGB: +(f.bavail * f.bsize / 1e9).toFixed(1) }; } catch {}
  return { cpus: os.cpus().length, load: l.map(x => +x.toFixed(2)), memTotalMB: Math.round(tot / 1048576), memUsedMB: used, disk, peak: { ...sysPeak, load1: +sysPeak.load1.toFixed(2) }, fapi: { now: WT.u, peak: WT.peak, max: 2400 }, node: process.version };
}
setInterval(SYS, 60e3);

scanLoop();
