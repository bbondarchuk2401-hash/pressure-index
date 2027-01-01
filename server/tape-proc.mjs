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
// 17.12.2026 (перевірка «великого збору»): 16.12 о 09:18 UTC ф'ючерси Binance мовчали 140 с, OKX 210 с — у найбільшу свічку доби.
//   Тепер: сторож 20 с замість 120; пропущені угоди Binance дозавантажуються за номером угоди (aggTrades fromId),
//   OKX — після перепідключення (history-trades). Дозавантажені угоди дописуються окремими рядками tape з тим самим t —
//   зрізи з однаковим [t, монета, v] треба СУМУВАТИ (o/h/l/c у такому рядку — лише його угод). Лічильники — /status → tape.gaps.
//   Живий стакан Binance ф'ючерсів — на всі 30 монет (±5 %), при пропуску оновлень знімок перезапитується (не частіше 1/хв на монету),
//   далекі рівні при цьому не стираються. Події стін wev: BTC/ETH/SOL — що прожили ≥ 2 с (як раніше), решта — ≥ 30 с або з'їдені.
//   livewalls.json (раз на 30 с) — стіни живого стакану, що стоять ≥ 60 с: worker додає їх у /walls (поле lw) та в hist.
//   Ліквідації OKX (канал liquidation-orders, v='op').
// Стан: tape-stat.json щохвилини. Зберігаємо 180 днів, закриті доби стискає pack.mjs (30.12.2026; до того — 30 днів, wev 14).
import fs from 'node:fs';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const WS = require('./vendor/ws.cjs');
import { startSec } from './sec.mjs'; // посекундний запис: з'їли чи зняли (30.12.2026)
import { startCapit } from './capit.mjs';
import { startSmall } from './small.mjs';
import { big, FAR } from './shelf.mjs';

const DIR = process.env.DATA_DIR || '/var/lib/pi';
const F = n => `${DIR}/${n}`;
const LIST = (process.env.WALL_COINS || 'BTC,ETH,SOL,ADA,SUI,ZEC,XLM,AVAX,TAO,ONDO,WLD,AAVE,HYPE,XRP,NEAR,BNB,UNI,LINK,QNT,BCH,LTC,HBAR,TRX,APT,ICP,DOT,MORPHO,SKY,LDO,VVV').split(',');
const BOOK_COINS = LIST.slice(); // з 17.12 — усі монети (було BTC, ETH, SOL)
const OLD3 = new Set(['BTC', 'ETH', 'SOL']);
const SL = 10e3, BIG = 25000;
const log = (...a) => console.log(new Date().toISOString(), '[стрічка]', ...a);
const day = t => new Date(t).toISOString().slice(0, 10);
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function J(u) { const r = await fetch(u, { signal: AbortSignal.timeout(20e3) }); if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + u); return r.json(); }

const stat = { pid: process.pid, since: Date.now(), msg: {}, perMin: {}, reconnect: {}, last: {}, err: [], cbRaw: {}, books: {}, rssMB: 0, cpuPct: 0, gaps: {} };
// gaps[v] = { n: пропусків, miss: угод пропущено, got: дозавантажено, fail: не вдалось, last: 'ГГ:ХХ:СС монета скільки' }
const gapStat = v => stat.gaps[v] || (stat.gaps[v] = { n: 0, miss: 0, got: 0, fail: 0, last: '' });
const errLog = (where, e) => { const m = `${new Date().toISOString().slice(11, 19)} ${where}: ${e && e.message || e}`; stat.err.unshift(m); stat.err.length = Math.min(stat.err.length, 20); log(m); };
const out = { tape: [], big: [], liq: [], book: [], sec: [], burst: [] }; // події стін wev з 24.12.2026 не пишемо (170 МБ/добу без користі)
// СТИСЛИЙ ЗАПИС (24.12.2026, Богдан: «не розумію навіщо ти записуєш… не розуміючи як на ньому працювати»): dig-РРРР-ММ.jsonl, раз на 5 хв по монеті, НЕ СТИРАЄТЬСЯ (≈ 1–2 МБ/добу).
//   Питання, заради якого пишемо: чи допомагають великі угоди, ліквідації і стіни обирати монету краще, ніж це вже робить «Мозок». Перевірка — 1.05.2027 або після 320 угод «Мозку».
//   [t, монета, [спот купили, продали], [перп купили, продали], [великі ≥ 25 000 $: спот к, п, перп к, п], [ліквідовано лонгів, шортів], угод, [знімків стакану, mid, біди ±0,25 %, аски ±0,25 %, біди ±1 %, аски ±1 %], найбільша стіна знизу [ціна, $, вік с], зверху]
//   суми — тис. $; стакан — Binance ф'ючерси, середнє за 5 хв. Рядки з однаковим [t, монета] (перезапуск) треба СУМУВАТИ.
const DG = new Map(), D5 = 300e3, k3 = x => +(x / 1e3).toPrecision(4), SPOT = new Set(['bs', 'os', 'cb']);
const dgOf = (c, T) => { const t = Math.floor(T / D5) * D5; if (Date.now() - t > D5 + 90e3) return null; const k = t + '|' + c; let d = DG.get(k); if (!d) DG.set(k, d = { t, c, f: [0, 0, 0, 0], g: [0, 0, 0, 0], l: [0, 0], n: 0, b: [0, 0, 0, 0, 0, 0] }); return d; };
function dgFlush(all) { const by = {}, now = Date.now(); for (const [k, d] of DG) if (all || now - d.t > D5 + 90e3) { DG.delete(k); const m = d.b[0], w = LW[d.c] && now - LW[d.c].t < 300e3 ? LW[d.c].w : [], top = s => { const x = w.filter(q => q[0] === s).sort((a, b) => b[2] - a[2])[0]; return x ? [x[1], k3(x[2]), x[3]] : 0; }; (by[new Date(d.t).toISOString().slice(0, 7)] ||= []).push(JSON.stringify([d.t, d.c, d.f.slice(0, 2).map(k3), d.f.slice(2).map(k3), d.g.map(k3), d.l.map(k3), d.n, m ? [m, +(d.b[1] / m).toPrecision(7), ...d.b.slice(2).map(x => k3(x / m))] : 0, top('b'), top('a')])); }
  for (const [q, L] of Object.entries(by)) fs.appendFileSync(F(`dig-${q}.jsonl`), L.join('\n') + '\n'); }
setInterval(() => { try { dgFlush(false); } catch (e) { errLog('стислий запис', e); } }, 20e3);
const CAP = startCapit({ F, LIST, log }); // тіньова модель «капітуляція → відскок» (16.12.2026)
const SML = startSmall({ F, LIST, log }); // тіньовий журнал «проти дрібних» (22.12.2026)
// посекундний запис BTC, ETH, SOL (sec.mjs, 30.12.2026); добовий ряд хвилинних цін для порога «удару» переживає перезапуск у sec-state.json
let SEC = null; try { let st = {}; try { st = JSON.parse(fs.readFileSync(F('sec-state.json'), 'utf8')); } catch {} SEC = startSec({ COINS: [...OLD3], out, state: st }); } catch (e) { errLog('посекундний запис', e); }
const secSave = () => { if (!SEC) return; fs.writeFileSync(F('sec-state.json') + '.tmp', JSON.stringify(SEC.state())); fs.renameSync(F('sec-state.json') + '.tmp', F('sec-state.json')); };
setInterval(() => { try { SEC && SEC.run(Date.now()); } catch (e) { errLog('посекундний запис', e); } }, 500);
setInterval(() => { try { secSave(); } catch (e) { errLog('посекундний запис', e); } }, 5 * 60e3);

// ---------- угоди → 10-секундні зрізи ----------
const EDGES = [100, 1e3, 1e4, 1e5];
const bucket = u => (u < EDGES[0] ? 0 : u < EDGES[1] ? 1 : u < EDGES[2] ? 2 : u < EDGES[3] ? 3 : 4);
const acc = new Map();
// підсумок за годину: hn — [з'їли, зняли біля ціни, частково, хвилин спостереження, зняли далеко]; h — 8 найбільших з'їдених / частково і 4 найбільші зняті.
// 28.12.2026: «зняли» — лише стіни, до яких ціна підходила на ≤ 0,1 %. Раніше рахувались усі в межах 1 % (BTC ≈ 3 000 за годину), і стеля в 3 000 записів обрізала годину.
function hitSum(B, t) { B.hist = B.hist.filter(x => t - x[5] < 36e5); B.far = B.far.filter(x => t - x < 36e5); const n = { e: 0, p: 0, m: 0 }; for (const x of B.hist) n[x[6]]++; return { hn: [n.e, n.p, n.m, Math.min(60, Math.round((t - stat.since) / 6e4)), B.far.length], h: [...B.hist.filter(x => x[6] !== 'p').sort((a, b) => b[2] - a[2]).slice(0, 8), ...B.hist.filter(x => x[6] === 'p').sort((a, b) => b[2] - a[2]).slice(0, 4)].sort((a, b) => a[5] - b[5]) }; }
const MHL = {}; // монета -> [[хвилина, хай, лоу]…] Binance ф'ючерси, останні 20 хв (полиці: відбої й торкання)
const BKS = {}; // монета -> живий стакан Binance ф'ючерсів (для «Ударів по стіні», 26.12.2026)
// ринкова угода рівно по ціні живої стіни: продаж б'є в стіну покупців, купівля — у стіну продавців
function hitWall(c, price, usd, sell) { const B = BKS[c], w = B && B.walls.get((sell ? 'b' : 'a') + price); if (w) { w.hit = (w.hit || 0) + usd; w.nh = (w.nh || 0) + 1; } }
// 17.12.2026 (Радар): купівлі/продажі $ за останні 60 хв по монеті й біржі — хвилинні кошики, flow1h.json раз на 30 с
const FM = new Map(); // c|v -> Map(хвилина -> [купили, продали])
function fm(c, v, T, usd, sell) { const k = c + '|' + v; let m = FM.get(k); if (!m) FM.set(k, m = new Map()); const mi = Math.floor(T / 60e3), x = m.get(mi) || [0, 0]; x[sell ? 1 : 0] += usd; m.set(mi, x); }
setInterval(() => {
  const cut = Math.floor(Date.now() / 60e3) - 60, o = {};
  const c15 = {}, cut15 = Math.floor(Date.now() / 60e3) - 15; // 18.12: те саме за 15 хв
  for (const [k, m] of FM) { let b = 0, s2 = 0, b15 = 0, s15 = 0; for (const [mi, x] of m) { if (mi <= cut) { m.delete(mi); continue; } b += x[0]; s2 += x[1]; if (mi > cut15) { b15 += x[0]; s15 += x[1]; } } const [c, v] = k.split('|'); (o[c] ||= {})[v] = [Math.round(b), Math.round(s2)]; (c15[c] ||= {})[v] = [Math.round(b15), Math.round(s15)]; }
  try { fs.writeFileSync(F('flow1h.json') + '.tmp', JSON.stringify({ t: Date.now(), since: stat.since, coins: o, c15 })); fs.renameSync(F('flow1h.json') + '.tmp', F('flow1h.json')); } catch (e) { errLog('flow1h', e); }
}, 30e3);
// 01.01.2027: де саме виникає запізнення — біржа (E − T), дорога й черга в сокеті (зараз − E), чи наш процесор (затримка циклу подій, найбільша частка процесора за 10 с)
const LX = { ex: 0, net: 0, cpu10: 0 }; const ELD = monitorEventLoopDelay({ resolution: 20 }); ELD.enable();
{ let c = process.cpuUsage(), t = Date.now(); setInterval(() => { const n = Date.now(), u = process.cpuUsage(c), p = (u.user + u.system) / 10 / (n - t); if (p > LX.cpu10) LX.cpu10 = p; c = process.cpuUsage(); t = n; }, 10e3); }
const LAG = {}; // найбільше запізнення угоди за хвилину, мс, по майданчиках; хвилини із запізненням > 5 с або процесором > 70 % — у stat.hot (31.12.2026)
stat.hot = [];
function trade(c, v, T, price, usd, sell, bf) {
  if (!(price > 0) || !(usd > 0)) return;
  if (!bf) { const now = Date.now(), l = now - T; stat.msg[v] = (stat.msg[v] || 0) + 1; stat.last[v] = now; if (l > (LAG[v] || 0)) LAG[v] = l; }
  const s = Math.floor(T / SL) * SL, k = `${s}|${c}|${v}`;
  let a = acc.get(k);
  if (!a) { a = { t: s, c, v, o: price, h: price, l: price, cl: price, b: 0, s: 0, nb: 0, ns: 0, bb: [0, 0, 0, 0, 0], sb: [0, 0, 0, 0, 0] }; acc.set(k, a); }
  if (price > a.h) a.h = price; if (price < a.l) a.l = price; a.cl = price;
  const q = bucket(usd);
  if (sell) { a.s += usd; a.ns++; a.sb[q] += usd; } else { a.b += usd; a.nb++; a.bb[q] += usd; }
  if (usd >= BIG) out.big.push([T, c, v, sell ? 's' : 'b', price, Math.round(usd)]);
  fm(c, v, T, usd, sell);
  if (v === 'bp' && !bf) { hitWall(c, price, usd, sell); const mi = Math.floor(T / 6e4), h = MHL[c] || (MHL[c] = []), z = h[h.length - 1]; if (!z || mi > z[0]) { h.push([mi, price, price]); if (h.length > 20) h.shift(); } else if (mi === z[0]) { if (price > z[1]) z[1] = price; if (price < z[2]) z[2] = price; } }
  { const d = dgOf(c, T); if (d) { const i = (SPOT.has(v) ? 0 : 2) + (sell ? 1 : 0); d.f[i] += usd; d.n++; if (usd >= BIG) d.g[i] += usd; } }
  if (SEC && OLD3.has(c)) try { SEC.onTrade(c, v, T, price, usd, sell, bf); } catch (e) { errLog('посекундний запис', e); }
  try { SML.onTrade(c, v, T, price, usd, sell, bf); } catch (e) { errLog('small', e); }
  if (!bf) try { CAP.onTrade(c, v, T, price, usd); } catch (e) { errLog('capit', e); } // дозавантажені (старі) угоди моделі не даємо
}
function liq(c, v, T, side, price, usd) { stat.msg[v + 'L'] = (stat.msg[v + 'L'] || 0) + 1; out.liq.push([T, c, v, side, price, Math.round(usd)]); { const d = dgOf(c, T); if (d) d.l[side === 'L' ? 0 : 1] += usd; } try { CAP.onLiq(c, side, T, usd); } catch (e) { errLog('capit liq', e); } }

// ---------- websocket з автоперепідключенням ----------
function socket(name, url, { onOpen, onMsg, onClose, ping, pingMs = 10e3, staleMs = 20e3 }) {
  let ws, alive = 0, pinger;
  const open = () => {
    try { ws = new WS(url); } catch (e) { errLog(name, e); setTimeout(open, 10e3); return; }
    ws.on('open', () => { log(name, 'підключено'); alive = Date.now(); try { onOpen && onOpen(ws); } catch (e) { errLog(name + ' open', e); } if (ping) pinger = setInterval(() => { try { ws.send(ping); } catch {} }, pingMs); });
    ws.on('message', buf => { alive = Date.now(); try { onMsg(buf.toString()); } catch (e) { errLog(name + ' msg', e); } });
    ws.on('close', () => { clearInterval(pinger); stat.reconnect[name] = (stat.reconnect[name] || 0) + 1; try { onClose && onClose(); } catch (e) { errLog(name + ' close', e); } setTimeout(open, 3e3); });
    ws.on('error', e => errLog(name, e));
  };
  open();
  // 17.12: 120 → 20 с (тиша в найактивнішу хвилину 16.12 тривала 140–210 с, поки сторож не спрацював)
  setInterval(() => { if (alive && Date.now() - alive > staleMs) { log(name, 'мовчить', Math.round((Date.now() - alive) / 1000), 'с — перепідключаю'); alive = 0; try { ws.terminate(); } catch {} } }, 5e3);
}

// ---------- дозавантаження пропущених угод (17.12.2026) ----------
// Черга по одній задачі; Binance спот aggTrades — вага 4, ф'ючерси — 20 (пауза 1 с між сторінками ≈ 1 200 ваги/хв), OKX — 10 запитів/с max.
// 31.12.2026: черга окрема на кожну біржу (довге дозавантаження OKX не тримає Binance); done — що зробити після задачі, навіть невдалої.
const GQ = {};
function gapJob(job) { const k = job.v[0], Q = GQ[k] || (GQ[k] = { a: [], busy: false }); Q.a.push(job); if (!Q.busy) gRun(Q); }
async function gRun(Q) {
  Q.busy = true;
  while (Q.a.length) {
    const j = Q.a.shift(), gs = gapStat(j.v);
    try { const n = await j.run(); gs.got += n; log('дозавантажено', j.v, j.c, n, 'угод'); }
    catch (e) { gs.fail++; errLog('дозавантаження ' + j.v + ' ' + j.c, e); if (/429|418/.test(e.message)) await sleep(120e3); }
    finally { try { j.done && j.done(); } catch {} }
  }
  Q.busy = false;
}
const hhmmss = () => new Date().toISOString().slice(11, 19);
function noteGap(v, c, miss) { const gs = gapStat(v); gs.n++; gs.miss += miss; gs.last = `${hhmmss()} ${c} ${miss}`; }

// Binance спот і ф'ючерси (+ ліквідації). aggTrade має наскрізний номер a — пропуск видно одразу.
const BLAST = {}; // v|SYM -> останній номер угоди
function binanceFill(v, sym, from, to) {
  const c = sym.slice(0, -4), base = v === 'bp' ? 'https://fapi.binance.com/fapi/v1/aggTrades' : 'https://api.binance.com/api/v3/aggTrades';
  const MAXP = v === 'bp' ? 150 : 200, gapMs = v === 'bp' ? 1500 : 300; // 31.12: було 40 сторінок — на BTC не вистачило (дірки 00:12 і 03:01)
  if (v === 'bp' && SEC) SEC.hold(c, 1);
  return { v, c, done: () => { if (v === 'bp' && SEC) SEC.hold(c, -1); }, run: async () => {
    let id = from, n = 0;
    for (let pg = 0; pg < MAXP && id <= to; pg++) {
      const a = await J(`${base}?symbol=${sym}&fromId=${id}&limit=1000`);
      if (!a.length) break;
      for (const x of a) { if (x.a > to) break; const p = +x.p; trade(c, v, x.T, p, p * +x.q, x.m, true); n++; id = x.a + 1; }
      if (a[a.length - 1].a < id - 1) break;
      await sleep(gapMs);
    }
    if (id <= to) gapStat(v).fail++;
    return n;
  } };
}
function binance() {
  const handler = v => raw => {
    const d = JSON.parse(raw).data; if (!d) return;
    if (d.e === 'aggTrade') {
      const k = v + '|' + d.s, last = BLAST[k];
      if (last != null) {
        if (d.a <= last) return; // уже є (повтор після перепідключення)
        if (d.a > last + 1) { const miss = d.a - last - 1; noteGap(v, d.s.slice(0, -4), miss); gapJob(binanceFill(v, d.s, last + 1, d.a - 1)); }
      }
      BLAST[k] = d.a; if (d.E) { if (d.E - d.T > LX.ex) LX.ex = d.E - d.T; const w = Date.now() - d.E; if (w > LX.net) LX.net = w; }
      const p = +d.p; trade(d.s.slice(0, -4), v, d.T, p, p * +d.q, d.m);
    }
    else if (d.e === 'forceOrder' && d.o && d.o.s.endsWith('USDT')) {
      const o = d.o, c = o.s.slice(0, -4); if (!LIST.includes(c)) return;
      const p = +o.ap || +o.p; liq(c, 'bp', o.T, o.S === 'SELL' ? 'L' : 'S', p, p * (+o.z || +o.q));
    }
  };
  // 31.12.2026: одне з'єднання на 30 монет у гарячі хвилини не встигало (угоди запізнювались на 30–300 с, щодня з 18.12). Тепер BTC і ETH — окремо, решта — групами.
  const st = G => G.map(c => `${c.toLowerCase()}usdt@aggTrade`).join('/');
  for (const G of groups(1)) socket('Binance спот ' + gName(G), 'wss://stream.binance.com:9443/stream?streams=' + st(G), { onMsg: handler('bs') });
  // ф'ючерси: шлях /market (так само працює iceberg.mjs з 14.12)
  groups(3).forEach((G, i, A) => socket('Binance ф\'ючерси ' + gName(G), 'wss://fstream.binance.com/market/stream?streams=' + st(G) + (i === A.length - 1 ? '/!forceOrder@arr' : ''), { onMsg: handler('bp') }));
}
// групи з'єднань: BTC | ETH | решта монет, поділена на n частин
function groups(n) { const r = LIST.slice(2), k = Math.ceil(r.length / n); return [[LIST[0]], [LIST[1]], ...Array.from({ length: n }, (_, i) => r.slice(i * k, (i + 1) * k))].filter(G => G.length); }
const gName = G => G.length > 1 ? G[0] + '…' : G[0];

// Bybit ф'ючерси: угоди + allLiquidation
function bybit() {
  for (const G of groups(2)) { const args = G.flatMap(c => [`publicTrade.${c}USDT`, `allLiquidation.${c}USDT`]);
  socket('Bybit ' + gName(G), 'wss://stream.bybit.com/v5/public/linear', {
    ping: JSON.stringify({ op: 'ping' }),
    onOpen: ws => { for (let i = 0; i < args.length; i += 10) ws.send(JSON.stringify({ op: 'subscribe', args: args.slice(i, i + 10) })); },
    onMsg: raw => {
      const j = JSON.parse(raw); if (!j.topic || !j.data) return;
      if (j.topic.startsWith('publicTrade.')) for (const x of j.data) { const p = +x.p; trade(x.s.slice(0, -4), 'yp', +x.T, p, p * +x.v, x.S === 'Sell'); }
      else if (j.topic.startsWith('allLiquidation.')) for (const x of j.data) { const p = +x.p; liq(x.s.slice(0, -4), 'yp', +x.T, x.S === 'Buy' ? 'L' : 'S', p, p * +x.v); }
    },
  }); }
}

// OKX спот і своп (розмір свопу — у контрактах, множимо на ctVal) + ліквідації свопів (з 17.12).
// Після обриву: для кожного інструмента пам'ятаємо останній tradeId і перший tradeId після перепідключення,
// проміжок дозавантажуємо з history-trades (type=1 — пагінація за tradeId, 100 угод на сторінку, до 50 сторінок).
async function okx() {
  const ct = {};
  try { const r = await J('https://www.okx.com/api/v5/public/instruments?instType=SWAP'); for (const x of r.data || []) if (x.settleCcy === 'USDT') ct[x.instId] = +x.ctVal; } catch (e) { errLog('OKX ctVal', e); }
  // 31.12.2026: своп BTC | своп ETH | решта свопів двома частинами | увесь спот і ліквідації; між відкриттями 0,5 с (OKX: ≤ 3 з'єднання за секунду)
  const SETS = groups(2).map(G => [gName(G), G.filter(c => ct[`${c}-USDT-SWAP`]).map(c => ({ channel: 'trades', instId: `${c}-USDT-SWAP` }))]).filter(x => x[1].length);
  SETS.push(['спот', LIST.map(c => ({ channel: 'trades', instId: `${c}-USDT` })).concat([{ channel: 'liquidation-orders', instType: 'SWAP' }])]);
  for (const [gn, args] of SETS) { await sleep(500);
  const LAST = {}, CUT = {}; // instId -> останній tradeId; CUT — останній tradeId перед обривом
  const emit = (x, bf) => { const id = x.instId, sw = id.endsWith('-SWAP'), c = id.split('-')[0], p = +x.px, q = +x.sz * (sw ? (ct[id] || 0) : 1); trade(c, sw ? 'op' : 'os', +x.ts, p, p * q, x.side === 'sell', bf); };
  const fill = (id, from, to) => ({ v: id.endsWith('-SWAP') ? 'op' : 'os', c: id.split('-')[0], run: async () => {
    let after = to, n = 0;
    for (let pg = 0; pg < 400; pg++) { // 31.12: було 50 сторінок по 100 угод — у гарячі хвилини не вистачало
      const r = await J(`https://www.okx.com/api/v5/market/history-trades?instId=${id}&type=1&after=${after}&limit=100`);
      const a = r.data || []; if (!a.length) break;
      let stop = false;
      for (const x of a) { const t = +x.tradeId; if (t <= from) { stop = true; break; } emit(x, true); n++; after = t; }
      if (stop) return n;
      await sleep(250);
    }
    gapStat(id.endsWith('-SWAP') ? 'op' : 'os').fail++;
    return n;
  } });
  socket('OKX ' + gn, 'wss://ws.okx.com:8443/ws/v5/public', {
    ping: 'ping', pingMs: 10e3,
    onOpen: ws => { for (let i = 0; i < args.length; i += 20) ws.send(JSON.stringify({ op: 'subscribe', args: args.slice(i, i + 20) })); },
    onClose: () => { for (const k in LAST) CUT[k] = LAST[k]; },
    onMsg: raw => {
      if (raw === 'pong') return;
      const j = JSON.parse(raw); if (!j.data || !j.arg) return;
      if (j.arg.channel === 'liquidation-orders') {
        for (const o of j.data) {
          const id = o.instId || ''; if (!id.endsWith('-USDT-SWAP')) continue;
          const c = id.split('-')[0]; if (!LIST.includes(c) || !ct[id]) continue;
          for (const d of o.details || []) {
            const p = +d.bkPx, long = d.posSide === 'long' || (d.posSide !== 'short' && d.side === 'sell');
            liq(c, 'op', +d.ts, long ? 'L' : 'S', p, p * +d.sz * ct[id]);
          }
        }
        return;
      }
      if (j.arg.channel !== 'trades') return;
      for (const x of j.data) {
        const id = x.instId, t = +x.tradeId;
        if (LAST[id] != null && t <= LAST[id]) continue; // повтор
        if (CUT[id] != null) { const from = CUT[id]; delete CUT[id]; if (t > from + 1) { noteGap(id.endsWith('-SWAP') ? 'op' : 'os', id.split('-')[0], t - from - 1); gapJob(fill(id, from, t)); } }
        LAST[id] = t;
        emit(x, false);
      }
    },
  }); }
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

// ---------- живий стакан Binance ф'ючерсів (з 17.12 — усі 30 монет) ----------
// diff-потік 500 мс (BTC, ETH, SOL — 100 мс, з 30.12.2026); знімок REST (1000 рівнів, вага 20) — при старті і при пропуску оновлень, не частіше 1/хв на монету,
// загальна черга знімків — 1 на 2,5 с. Знімок замінює лише рівні в межах свого діапазону; далекі рівні, що прийшли з diff-потоку,
// лишаються (саме там далекі полиці — як у TradeFuck). Далі ±8 % від ціни тримаємо лише великі рівні (farClean, 01.01.2027).
const BOOK_WIN = 0.08, WALL_WIN = 0.05, SNAP_MIN_MS = 60e3;
const minUsd = c => (OLD3.has(c) ? 1e5 : 2e4);
// 01.01.2027, далекі полиці (Богдан: «полки, які і далі стоять… так само, як на TradeFuck»): далі ±8 % тримаємо лише великі рівні (≥ 50 / 10 тис. $), −60…+100 %.
// Біржа не віддає далекі рівні знімком (ф'ючерси — 1 000 рівнів), вони приходять лише зі змінами на рівні, тому список наповнюється поступово; f0 — звідки збираємо (переживає перезапуск до 10 хв).
const farMin = c => minUsd(c) / 2;
function farClean(M, side, mid, c) { const near = side === 'b' ? mid * (1 - BOOK_WIN) : mid * (1 + BOOK_WIN), end = side === 'b' ? mid * (1 - FAR.dn) : mid * (1 + FAR.up), m = farMin(c); for (const [p, q] of M) if (side === 'b' ? p < near && (p < end || p * q < m) : p > near && (p > end || p * q < m)) M.delete(p); }
function farList(M, side, mid, c) { const near = side === 'b' ? mid * (1 - BOOK_WIN) : mid * (1 + BOOK_WIN), end = side === 'b' ? mid * (1 - FAR.dn) : mid * (1 + FAR.up), m = farMin(c), o = []; for (const [p, q] of M) if ((side === 'b' ? p < near && p >= end : p > near && p <= end) && p * q >= m) o.push([p, q]); return o.sort((x, y) => y[0] * y[1] - x[0] * x[1]).slice(0, 80); }
let OLDLB = null; try { const x = JSON.parse(fs.readFileSync(F('livebook.json'), 'utf8')); if (Date.now() - x.t < 10 * 60e3) OLDLB = x; } catch {}
const LW = {}; // c -> поточні стіни (для livewalls.json)
const SQ = []; let sBusy = false;
function snapReq(B) { if (B.snapQ) return; B.snapQ = true; SQ.push(B); if (!sBusy) sRun(); }
async function sRun() {
  sBusy = true;
  while (SQ.length) {
    const B = SQ[0], wait = B.lastSnap + SNAP_MIN_MS - Date.now();
    if (wait > 0) { SQ.push(SQ.shift()); await sleep(Math.min(wait, 2500)); continue; }
    SQ.shift(); B.snapQ = false; B.lastSnap = Date.now();
    try { await B.snapshot(); } catch (e) { errLog('стакан ' + B.c, e); if (/429|418/.test(e.message)) await sleep(120e3); }
    await sleep(2500);
  }
  sBusy = false;
}
function liveBook(c) {
  const sym = c + 'USDT';
  const B = { c, bids: new Map(), asks: new Map(), last: 0, ready: false, buf: [], walls: new Map(), flick: [0, 0], lastSnap: 0, snapQ: false, inSnap: false, hist: [], far: [] };
  { const o = OLDLB && OLDLB.coins && OLDLB.coins[c]; B.f0 = (o && o.f0) || Date.now(); if (o && o.f0) { for (const [p, q] of o.fb || []) B.bids.set(p, q); for (const [p, q] of o.fa || []) B.asks.set(p, q); } }
  BKS[c] = B;
  const S = stat.books[c] = { ready: false, gaps: 0, snaps: 0, lv: 0 };
  B.snapshot = async () => {
    B.inSnap = true; B.buf = [];
    try {
      const s = await J(`https://fapi.binance.com/fapi/v1/depth?symbol=${sym}&limit=1000`);
      const lo = s.bids.length ? +s.bids[s.bids.length - 1][0] : Infinity, hi = s.asks.length ? +s.asks[s.asks.length - 1][0] : -Infinity;
      for (const p of [...B.bids.keys()]) if (p >= lo) B.bids.delete(p);
      for (const p of [...B.asks.keys()]) if (p <= hi) B.asks.delete(p);
      for (const [p, q] of s.bids) if (+q > 0) B.bids.set(+p, +q);
      for (const [p, q] of s.asks) if (+q > 0) B.asks.set(+p, +q);
      // diff-повідомлення несуть абсолютну кількість на рівні — повторно застосувати ті, що новіші за знімок
      for (const e of B.buf) if (e.u > s.lastUpdateId) apply(e);
      // B.last не чіпаємо: його веде onDiff (номер останнього застосованого повідомлення). Якщо ставити тут lastUpdateId знімка,
      // наступне pu з ним не збігається → хибний «пропуск» і перезапит щохвилини (17.12, перші 7 хв: 5 знімків на монету).
      B.ready = true; S.ready = true; S.snaps++; if (SEC) SEC.reset(c);
    } finally { B.inSnap = false; B.buf = []; }
  };
  function apply(e) {
    for (const [p, q] of e.b) { const P = +p, Q = +q; if (Q === 0) B.bids.delete(P); else B.bids.set(P, Q); }
    for (const [p, q] of e.a) { const P = +p, Q = +q; if (Q === 0) B.asks.delete(P); else B.asks.set(P, Q); }
  }
  B.onDiff = e => {
    if (B.inSnap) B.buf.push(e);
    const gap = B.last && e.pu !== B.last && !B.inSnap; if (gap) { S.gaps++; snapReq(B); } // пропуск — перезапит знімка (не частіше 1/хв)
    const sc = SEC && OLD3.has(c) && B.ready && !B.inSnap; let ch = null; if (sc) try { ch = SEC.pre(c, B, e); } catch (x) { errLog('посекундний запис', x); }
    apply(e); B.last = e.u;
    if (ch) try { SEC.post(c, B, e, ch, gap); } catch (x) { errLog('посекундний запис', x); }
  };
  B.onOpen = () => { B.last = 0; snapReq(B); };
  function bestMid() {
    let bb = -Infinity, ba = Infinity;
    for (const p of B.bids.keys()) if (p > bb) bb = p;
    for (const p of B.asks.keys()) if (p < ba) ba = p;
    return isFinite(bb) && isFinite(ba) && bb < ba ? { bb, ba, mid: (bb + ba) / 2 } : null;
  }
  // стіни: рівень ≥ ×5 медіани рівнів у ±0,25 % і ≥ minUsd, у межах ±5 %; раз на 2 с
  function walls() {
    if (!B.ready) return; const m = bestMid(); if (!m) return;
    const { bb, ba, mid } = m, t = Date.now(), lvl = [], near = [];
    for (const [p, q] of B.bids) if (p >= mid * (1 - WALL_WIN)) { const u = p * q; lvl.push(['b', p, u]); if (p >= mid * 0.9975) near.push(u); }
    for (const [p, q] of B.asks) if (p <= mid * (1 + WALL_WIN)) { const u = p * q; lvl.push(['a', p, u]); if (p <= mid * 1.0025) near.push(u); }
    if (lvl.length < 20) return;
    const src = near.length >= 10 ? near : lvl.map(x => x[2]); src.sort((x, y) => x - y);
    const med = src[src.length >> 1], thr = Math.max(5 * med, minUsd(c));
    const now = new Set(), minLife = OLD3.has(c) ? 2000 : 30000;
    for (const [s, p, u] of lvl) {
      if (u < thr) continue; const k = s + p; now.add(k);
      const w = B.walls.get(k);
      if (w) { if (u > w.max) w.max = u; w.u = u; } else B.walls.set(k, { s, p, t0: t, max: u, u, d0: (p / mid - 1) * 100 });
    }
    for (const w of B.walls.values()) if (!w.nr && Math.abs(w.p / mid - 1) <= 0.001) w.nr = 1; // ціна підходила впритул
    for (const [k, w] of B.walls) if (!now.has(k)) {
      const crossed = w.s === 'b' ? bb < w.p : ba > w.p;
      
      if (t - w.t0 >= minLife || crossed) { /* wev більше не пишемо */ }
      else B.flick[w.s === 'b' ? 0 : 1]++;
      // «Удари по стіні»: стояла ≥ 60 с, зникла в межах ±1 % і на рівні лишилось ≤ половини — з'їли (угод ≥ 50 %), зняли (< 20 %) чи частково
      if (t - w.t0 >= 60e3 && Math.abs(w.p / mid - 1) <= 0.01) { const left = ((w.s === 'b' ? B.bids : B.asks).get(w.p) || 0) * w.p, e = (w.hit || 0) / w.max; if (left <= w.max / 2) if (!w.nr && !w.hit) B.far.push(t); else B.hist.push([w.s, w.p, Math.round(w.max), Math.round(w.hit || 0), Math.round((t - w.t0) / 1000), t, e >= 0.5 ? 'e' : e < 0.2 ? 'p' : 'm']); }
      B.walls.delete(k);
    }
    // для livewalls.json: стоять ≥ 60 с, по 15 найбільших на бік: [бік, ціна, $ зараз, вік с, ×медіани]
    const cur = [...B.walls.values()].filter(w => t - w.t0 >= 60e3);
    LW[c] = { t, mid: +mid.toPrecision(7), med: Math.round(med), w: ['b', 'a'].flatMap(s => cur.filter(w => w.s === s).sort((x, y) => y.u - x.u).slice(0, 15)).map(w => [w.s, w.p, Math.round(w.u), Math.round((t - w.t0) / 1000), +(w.u / med).toFixed(1), Math.round(w.max), Math.round(w.hit || 0), w.nh || 0]),
      ...hitSum(B, t) };
  }
  setInterval(() => { try { walls(); } catch (e) { errLog('стіни ' + c, e); } }, 2000 + Math.floor(Math.random() * 300));
  setInterval(() => {
    if (!B.ready) return; const m = bestMid(); if (!m) return;
    const { mid } = m, bands = [0.0025, 0.005, 0.01, 0.02];
    const sumB = bands.map(b => { let s = 0; for (const [p, q] of B.bids) if (p >= mid * (1 - b)) s += p * q; return Math.round(s); });
    const sumA = bands.map(b => { let s = 0; for (const [p, q] of B.asks) if (p <= mid * (1 + b)) s += p * q; return Math.round(s); });
    const top = (mp, side) => [...mp].filter(([p]) => side === 'b' ? p >= mid * 0.98 : p <= mid * 1.02).map(([p, q]) => [p, Math.round(p * q)]).sort((x, y) => y[1] - x[1]).slice(0, 5);
    out.book.push([Date.now(), c, +mid.toPrecision(7), sumB, sumA, top(B.bids, 'b'), top(B.asks, 'a'), B.flick]); B.flick = [0, 0]; { const d = dgOf(c, Date.now()); if (d) { d.b[0]++; d.b[1] += mid; d.b[2] += sumB[0]; d.b[3] += sumA[0]; d.b[4] += sumB[2]; d.b[5] += sumA[2]; } }
    farClean(B.bids, 'b', mid, c); farClean(B.asks, 'a', mid, c);
    S.lv = B.bids.size + B.asks.size;
  }, SL);
  // кошики 0,05 % (логарифмічна сітка shelf.mjs) у ±8 %: [кошик, сума $, найбільша заявка $, її ціна]
  B.binned = () => { if (!B.ready) return null; const m = bestMid(); if (!m) return null; const lo = m.mid * (1 - BOOK_WIN), hi = m.mid * (1 + BOOK_WIN), f = (M, side) => { const o = new Map(), thr = big(M, lo, hi); for (const [p, q] of M) { if (side === 'b' ? p < m.mid * (1 - BOOK_WIN) : p > m.mid * (1 + BOOK_WIN)) continue; const u = p * q; if (u < thr) continue; const k = Math.floor(Math.log(p) / 0.0005), x = o.get(k); if (!x) o.set(k, [u, u, p]); else { x[0] += u; if (u > x[1]) { x[1] = u; x[2] = p; } } } return [...o].map(([k, x]) => [k, Math.round(x[0]), Math.round(x[1]), x[2]]); }; return { t: Date.now(), mid: +m.mid.toPrecision(8), b: f(B.bids, 'b'), a: f(B.asks, 'a'), f0: B.f0, fb: farList(B.bids, 'b', m.mid, c), fa: farList(B.asks, 'a', m.mid, c) }; };
  return B;
}
function liveBooks() {
  const BK = {}; for (const c of BOOK_COINS) BK[c + 'USDT'] = liveBook(c);
  // 4 з'єднання: BTC, ETH, SOL (100 мс) окремо, решта по 9 (31.12.2026; було 3 по 10)
  for (const [a, b] of [[0, 3], [3, 12], [12, 21], [21, BOOK_COINS.length]]) {
    const grp = BOOK_COINS.slice(a, b); if (!grp.length) continue;
    socket('стакан ' + grp[0] + '…', 'wss://fstream.binance.com/public/stream?streams=' + grp.map(c => c.toLowerCase() + (OLD3.has(c) ? 'usdt@depth@100ms' : 'usdt@depth@500ms')).join('/'), {
      onOpen: () => { for (const c of grp) BK[c + 'USDT'].onOpen(); },
      onMsg: raw => { const j = JSON.parse(raw), e = j.data || j; if (e.e !== 'depthUpdate') return; const B = BK[e.s]; if (B) B.onDiff(e); },
    });
  }
  setInterval(() => { try { const o = {}; for (const c of BOOK_COINS) { const x = BKS[c] && BKS[c].binned(); if (x) o[c] = x; } const sp = {}; for (const c in SBK) { const x = SBK[c].binned(); if (x) sp[c] = x; } fs.writeFileSync(F('livebook.json') + '.tmp', JSON.stringify({ t: Date.now(), hl: MHL, coins: o, spot: sp })); fs.renameSync(F('livebook.json') + '.tmp', F('livebook.json')); } catch (e) { errLog('livebook', e); } }, 60e3);
  setInterval(() => { try { fs.writeFileSync(F('livewalls.json') + '.tmp', JSON.stringify({ t: Date.now(), coins: LW })); fs.renameSync(F('livewalls.json') + '.tmp', F('livewalls.json')); } catch (e) { errLog('livewalls', e); } }, 30e3);
}

// ---------- живий стакан Binance СПОТ, лише BTC і ETH (27.12.2026, Богдан: «Давай. Починай») ----------
// REST дає 5 000 рівнів: у BTC це ≈ ±2,5 %, у ETH ≈ ±7 % (решті монет вистачає на ±8 %). Далекі рівні беремо з diff-потоку (1 с), знімок REST — при старті,
// при пропуску оновлень і раз на 30 хв. full — книга збирається ≥ 1 год (або відновлена з диска після перезапуску), тоді вважаємо, що бачимо всі ±8 %.
// Лише для полиць (shelf.mjs); частки ±1 %, старі стіни й інші журнали як були.
const SPOT_BOOK = ['BTC', 'ETH'], SBK = {}, SP_SAVE = 'spotbook.json';
function spotBook(c, old) {
  const B = { c, bids: new Map(old ? old.b : []), asks: new Map(old ? old.a : []), t0: old ? old.t0 : Date.now(), f0: (old && old.f0) || Date.now(), last: 0, ready: false, inSnap: false, buf: [], lastSnap: 0, snapQ: false, lv: 0 };
  SBK[c] = B; const S = stat.books[c + ' спот'] = { ready: false, gaps: 0, snaps: 0, lv: 0 };
  const put = (M, L) => { for (const [p, q] of L) { if (+q === 0) M.delete(+p); else M.set(+p, +q); } };
  const apply = e => { put(B.bids, e.b); put(B.asks, e.a); };
  B.snapshot = async () => {
    B.inSnap = true; B.buf = [];
    try {
      const s = await J(`https://api.binance.com/api/v3/depth?symbol=${c}USDT&limit=5000`);
      if (!s.bids.length || !s.asks.length) throw new Error('порожній знімок');
      const lo = +s.bids[s.bids.length - 1][0], hi = +s.asks[s.asks.length - 1][0];
      for (const p of B.bids.keys()) if (p >= lo) B.bids.delete(p);
      for (const p of B.asks.keys()) if (p <= hi) B.asks.delete(p);
      put(B.bids, s.bids); put(B.asks, s.asks);
      for (const e of B.buf) if (e.u > s.lastUpdateId) apply(e);
      B.ready = S.ready = true; S.snaps++;
    } finally { B.inSnap = false; B.buf = []; }
  };
  B.onDiff = e => { if (B.inSnap) B.buf.push(e); if (B.last && e.U > B.last + 1) { S.gaps++; snapReq(B); } apply(e); B.last = e.u; };
  B.onOpen = () => { B.last = 0; snapReq(B); };
  B.binned = () => {
    if (!B.ready) return null; let bb = -Infinity, ba = Infinity;
    for (const p of B.bids.keys()) if (p > bb) bb = p; for (const p of B.asks.keys()) if (p < ba) ba = p;
    if (!(bb < ba) || !isFinite(bb) || !isFinite(ba)) { snapReq(B); return null; }
    const mid = (bb + ba) / 2, lo = mid * (1 - BOOK_WIN), hi = mid * (1 + BOOK_WIN);
    farClean(B.bids, 'b', mid, c); farClean(B.asks, 'a', mid, c);
    S.lv = B.bids.size + B.asks.size;
    const f = M => { const o = new Map(), thr = big(M, lo, hi); for (const [p, q] of M) { const u = p * q; if (u < thr || p < lo || p > hi) continue; const k = Math.floor(Math.log(p) / 0.0005), x = o.get(k); if (!x) o.set(k, [u, u, p]); else { x[0] += u; if (u > x[1]) { x[1] = u; x[2] = p; } } } return [...o].map(([k, x]) => [k, Math.round(x[0]), Math.round(x[1]), x[2]]); };
    return { t: Date.now(), mid: +mid.toPrecision(8), full: Date.now() - B.t0 >= 36e5, b: f(B.bids), a: f(B.asks), f0: B.f0, fb: farList(B.bids, 'b', mid, c), fa: farList(B.asks, 'a', mid, c) };
  };
  return B;
}
function spotSave() { const o = {}; for (const c of SPOT_BOOK) { const B = SBK[c]; if (B && B.ready) o[c] = { t0: B.t0, f0: B.f0, b: [...B.bids], a: [...B.asks] }; } if (Object.keys(o).length) fs.writeFileSync(F(SP_SAVE), JSON.stringify({ t: Date.now(), coins: o })); }
function spotBooks() {
  let old = null; try { const x = JSON.parse(fs.readFileSync(F(SP_SAVE), 'utf8')); if (Date.now() - x.t < 10 * 60e3) old = x.coins; } catch {}
  try { fs.unlinkSync(F(SP_SAVE)); } catch {}
  for (const c of SPOT_BOOK) spotBook(c, old && old[c]);
  socket('стакан спот', 'wss://stream.binance.com:9443/stream?streams=' + SPOT_BOOK.map(c => c.toLowerCase() + 'usdt@depth').join('/'), {
    onOpen: () => { for (const c of SPOT_BOOK) SBK[c].onOpen(); },
    onMsg: raw => { const j = JSON.parse(raw), e = j.data || j; if (e.e !== 'depthUpdate') return; const B = SBK[e.s.replace(/USDT$/, '')]; if (B) B.onDiff(e); },
  });
  setInterval(() => { for (const c of SPOT_BOOK) if (SBK[c].ready) snapReq(SBK[c]); }, 30 * 60e3);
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
  { const o = {}; let hot = stat.cpuPct > 70, n = 0; for (const v in LAG) { o[v] = +(LAG[v] / 1e3).toFixed(1); if (v !== 'cb' && LAG[v] > 5e3) hot = true; LAG[v] = 0; } for (const v in stat.perMin) if (v !== 't' && !v.endsWith('L')) n += stat.perMin[v]; stat.lag = o; const why = { ex: +(LX.ex / 1e3).toFixed(1), net: +(LX.net / 1e3).toFixed(1), loop: +(ELD.max / 1e9).toFixed(1), cpu10: Math.round(LX.cpu10) }; stat.why = why; LX.ex = LX.net = LX.cpu10 = 0; ELD.reset();
    if (hot) { stat.hot.push([stat.perMin.t, stat.cpuPct, n, o, why]); if (stat.hot.length > 60) stat.hot.shift(); } }
  stat.sec = SEC ? SEC.stat() : null; stat.at = Date.now(); stat.capit = CAP.stat(); stat.small = SML.stat();
  try { fs.writeFileSync(F('tape-stat.json'), JSON.stringify(stat)); } catch {}
  // стиснення, строк зберігання (180 діб) і запобіжник диска — pack.mjs у worker (30.12.2026)
}, 60e3);
// 27.12.2026: саме on, а не once — systemd при перезапуску шле SIGTERM двічі, і після once другий сигнал обривав запис (зник рядок dig- за 10:00 UTC 27.12). dig- пишемо першим: його не відновити.
process.on('SIGTERM', () => { try { dgFlush(true); } catch {} try { SEC && SEC.end(); secSave(); } catch {} try { flush(true); } catch {} try { spotSave(); } catch {} process.exit(0); });
process.on('uncaughtException', e => errLog('uncaught', e));
process.on('unhandledRejection', e => errLog('rejection', e));

log('старт, монет', LIST.length);
binance(); bybit(); okx(); coinbase();
liveBooks(); spotBooks();
