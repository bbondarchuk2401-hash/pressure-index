// «ТЕРЕЗИ» на сервері — 01.01.2027 (Богдан: «Давай зробимо його як додатковий до вкладки ринок там де стакани»). Оцінка кожної монети раз на добу + окремий паперовий рахунок 945 $. Без ордерів, грошей і сповіщень.
//  Рахує terezy-proc.mjs (окремий процес, пріоритет 19) після 00:15 UTC, коли squeeze.mjs і duo.mjs уже відпрацювали; тут лише запуск, ціни для рахунку й адреса /terezy.
//  РІШЕННЯ (записано до старту, claude/plan-2027-01-01-terezy.md): 01.04.2027 — лише звірка з бектестом і нові ваги; 01.07.2027 — прибрати, якщо рахунок нижче за контроль або просідання > 37 %; 01.01.2028 — допуск до малих грошей, якщо плюс, кращий за контроль і Шарп ≥ 0,8.
import { fork } from 'node:child_process'; import fs from 'node:fs'; import * as K from './terezy-core.mjs';
const { HR, DAY, R } = K;
export function startTerezy({ LIST, DIR, F, log, J, readJ }) {
  let S = readJ(F('terezy.json'), null), mt = 0, kid = null, tryAt = 0, err = null, px = {}, pt = 0; const r2 = x => +(+x).toFixed(2), rd = x => +(+x).toPrecision(6);
  const load = () => { try { const m = fs.statSync(F('terezy.json')).mtimeMs; if (m !== mt) { S = readJ(F('terezy.json'), S); mt = m; } } catch {} };
  function run() { const t = Date.now(), d = Math.floor(t / DAY) * DAY; load(); if (kid || t < tryAt || t - d < 15 * 6e4 || (S && S.day >= d)) return; tryAt = t + 10 * 6e4; const mine = []; kid = fork(new URL('./terezy-proc.mjs', import.meta.url), [DIR, LIST.join(',')], { execArgv: ['--max-old-space-size=170', '--expose-gc'] }); const kill = setTimeout(() => { try { kid && kid.kill('SIGKILL'); } catch {} }, 40 * 6e4);
    kid.on('message', m => { if (m && m.err) mine.push(m.err); }); kid.on('error', e => { mine.push(e.message); }); kid.on('exit', c => { clearTimeout(kill); kid = null; load(); err = c ? mine.join('; ') || 'процес зупинено, код ' + c : null; if (c) log('терези: не вийшло', err); }); }
  async function prices() { if (!S || !S.acc || Date.now() - pt < 290e3) return; pt = Date.now(); const A = await J('https://fapi.binance.com/fapi/v1/ticker/price'); const o = {}; for (const x of A || []) o[x.symbol] = +x.price; if (Object.keys(o).length > 100) px = o; }
  setTimeout(() => setInterval(() => { try { run(); } catch (e) { err = e.message; } prices().catch(e => log('терези: ціни', e.message)); }, 60e3), 90e3);
  const val = a => a.cash + Object.entries(a.pos).reduce((s, [k, e]) => s + e.q * ((px[k] || e.px) - e.p), 0);
  // бали однієї доби для звірки з бектестом: /terezy?day=РРРР-ММ-ДД (файл тримає 110 діб)
  const hist = q => { const h = readJ(F('terezy-hist.json'), {}), k = String(Date.parse(q + 'T00:00:00Z') / DAY); return { ok: !!h[k], day: q, coins: h[k] || null, days: Object.keys(h).length }; };
  return { run, hist, get() { load(); if (!S || !S.acc) return { ok: false, err: err || 'перший розрахунок ще йде', busy: !!kid }; const a = S.acc, E = val(a), C = val(S.ctl), P = Object.entries(a.pos).map(([k, e]) => { const p = px[k] || e.px; return { c: k.replace(/USDT$/, ''), side: e.q > 0 ? 'L' : 'S', usd: r2(Math.abs(e.q * p)), pct: +((Math.sign(e.q) * (p / e.p0 - 1)) * 100).toFixed(2), t: e.t0 }; }).sort((x, y) => y.usd - x.usd);
    return { ok: true, since: S.since, t: S.mk.t, mk: S.mk, q: S.q, names: K.NAMES, cal: S.cal, coins: S.coins, err, busy: !!kid, acc: { dep: R.dep, eq: r2(E), dd: +(Math.min(a.dd, E / Math.max(a.top, E) - 1) * 100).toFixed(1), cost: r2(a.cost), fund: r2(a.fund), orders: a.n, last: a.last, n: P.length, net: r2(P.reduce((s, e) => s + (e.side === 'L' ? 1 : -1) * e.usd, 0)), ctl: r2(C), pos: P.slice(0, 60), curve: S.eq } }; } };
}
