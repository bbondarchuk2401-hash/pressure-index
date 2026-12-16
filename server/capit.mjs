// Тіньова модель «капітуляція → відскок» (16.12.2026, рішення Богдана «Роби»).
// Звідки: аналіз доби 15.12 21:35 – 16.12 21:00 Київ (claude/review-2026-12-16-day-analysis.md) — з усіх ознак лише
// ліквідації лонгів за 15 хв і сплеск обсягу були стабільні в обох половинах доби: після них спершу +1,5% у 44,7% випадків (база 27%).
// Одна доба — гіпотеза. Тому лише паперовий журнал на нових даних, без сповіщень. Огляд ≈ 30.12.2026.
//
// ПРАВИЛА (записано ДО старту, 16.12.2026 ≈ 21:35 Київ; не змінювати до огляду):
//  • щохвилини по кожній монеті: обсяг за 15 хв (усі 6 джерел, купівлі+продажі, $) і ліквідації лонгів за 15 хв (Binance + Bybit, $);
//    «звичайний» обсяг = медіана 15-хв обсягів за попередні 24 год (потрібно ≥ 6 год історії);
//  • сигнал: ліквідації лонгів ≥ 0,3% звичайного 15-хв обсягу І обсяг ≥ 1,6× звичайного;
//  • вхід: лонг за ринком (остання ціна Binance Perp на закритті хвилини), комісія taker 0,02%;
//  • стоп: мінімум Binance Perp за 60 хв − 0,2%, не ближче 1%; далі 3% — угоди немає (записується як skip);
//  • TP1 = 1R (30%, стоп у беззбиток), TP2 = 2R (maker 0%), вихід за часом — 4 год (taker); стоп і тейк в одному 10-с зрізі — стоп;
//  • одна угода на монету, після сигналу монета не торгується 2 год;
//  • прийняття на огляді: ≥ 30 угод, PF ≥ 1,3; інакше — спростовано, без підкручування порогів.
import fs from 'node:fs';
const H = 36e5, M = 6e4;
const P = { liq: 0.003, vol: 1.6, stopMin: 0.01, stopMax: 0.03, pad: 0.002, tp1R: 1, tp2R: 2, part: 0.3, hold: 4 * H, cool: 2 * H, warm: 6 * 60, fee: 0.0002 };
export function startCapit({ F, LIST, log }) {
  const file = F('capit.json');
  let S; try { S = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { S = { v: 1, since: Date.now(), rules: P, open: [], closed: [], skipped: [], last: {} }; }
  const C = {}; for (const c of LIST) C[c] = { min: [], cur: null }; // min: [t, vol$, liqL$, lowPerp]
  // хвилини зберігаються на диск, щоб після перезапуску не чекати 6 год «розігріву»
  try { const m = JSON.parse(fs.readFileSync(F('capit-min.json'), 'utf8')); for (const c of LIST) if (m[c]) C[c].min = m[c].filter(r => r[0] > Date.now() - 25 * H); } catch {}
  setInterval(() => { try { const m = {}; for (const c of LIST) m[c] = C[c].min; fs.writeFileSync(F('capit-min.json') + '.tmp', JSON.stringify(m)); fs.renameSync(F('capit-min.json') + '.tmp', F('capit-min.json')); } catch (e) { log('capit-min', e.message); } }, 5 * M);
  const px = {}; // остання ціна Binance Perp
  function onTrade(c, v, T, p, usd) {
    const x = C[c]; if (!x) return;
    const m = Math.floor(T / M) * M;
    if (!x.cur || x.cur.t !== m) { if (x.cur && m > x.cur.t) roll(c); if (!x.cur || m > x.cur.t) x.cur = { t: m, vol: 0, liq: 0, lo: Infinity }; }
    x.cur.vol += usd;
    if (v === 'bp') { px[c] = p; if (p < x.cur.lo) x.cur.lo = p; track(c, T, p); }
  }
  function onLiq(c, side, T, usd) { const x = C[c]; if (!x || side !== 'L' || !x.cur) return; x.cur.liq += usd; }
  function roll(c) {
    const x = C[c]; x.min.push([x.cur.t, x.cur.vol, x.cur.liq, x.cur.lo]); if (x.min.length > 1500) x.min.shift();
    check(c, x.cur.t + M);
  }
  function check(c, t) {
    const a = C[c].min; if (a.length < P.warm || !(px[c] > 0)) return;
    const n = a.length, s15 = []; let run = 0;
    for (let i = 0; i < n; i++) { run += a[i][1]; if (i >= 15) run -= a[i - 15][1]; if (i >= 14 && a[i][0] >= t - 24 * H) s15.push(run); }
    if (s15.length < 60) return;
    const vol15 = s15[s15.length - 1], base = s15.slice(0, -1).sort((x, y) => x - y)[(s15.length - 1) >> 1];
    let liq15 = 0, lo60 = Infinity; for (let i = Math.max(0, n - 60); i < n; i++) { if (i >= n - 15) liq15 += a[i][2]; if (a[i][3] < lo60) lo60 = a[i][3]; }
    if (!(base > 0) || liq15 < P.liq * base || vol15 < P.vol * base) return;
    if (S.open.some(o => o.c === c) || t - (S.last[c] || 0) < P.cool) return;
    S.last[c] = t;
    const e = px[c]; let stop = lo60 * (1 - P.pad); let sd = (e - stop) / e;
    if (sd < P.stopMin) { sd = P.stopMin; stop = e * (1 - sd); }
    const rec = { c, t, entry: e, liqX: +(liq15 / base).toFixed(4), volX: +(vol15 / base).toFixed(2), stopPct: +(sd * 100).toFixed(2) };
    if (sd > P.stopMax) { S.skipped.push({ ...rec, why: 'стоп > 3%' }); save(); log('капітуляція: пропуск', c, 'стоп', rec.stopPct + '%'); return; }
    const R = e - stop;
    Object.assign(rec, { stop, tp1: e + P.tp1R * R, tp2: e + P.tp2R * R, cur: stop, took: 0, hi: e, lo: e });
    S.open.push(rec); save(); log('капітуляція: лонг', c, 'вхід', e, 'стоп', stop.toPrecision(6), 'liq×', rec.liqX, 'vol×', rec.volX);
  }
  function close(o, T, x, why) {
    const R = o.entry - o.stop, r = (x - o.entry) / R, sd = R / o.entry;
    const fees = (P.fee + (why === 'TP2' ? 0 : P.fee * (o.took ? 1 - P.part : 1))) / sd;
    o.R = +((o.took ? P.part * P.tp1R + (1 - P.part) * (why === 'TP2' ? P.tp2R : r) : r) - fees).toFixed(3);
    Object.assign(o, { tc: T, exit: x, res: why, mfe: +((o.hi - o.entry) / R).toFixed(2), mae: +((o.entry - o.lo) / R).toFixed(2) });
    S.open = S.open.filter(y => y !== o); S.closed.push(o); save(); log('капітуляція: закрито', o.c, why, o.R + 'R');
  }
  function track(c, T, p) {
    for (const o of S.open.filter(y => y.c === c)) {
      if (T <= o.t) continue;
      if (p > o.hi) o.hi = p; if (p < o.lo) o.lo = p;
      if (p <= o.cur) { close(o, T, o.cur, o.took ? 'БУ' : 'стоп'); continue; }
      if (!o.took && p >= o.tp1) { o.took = 1; o.cur = o.entry; }
      if (o.took && p >= o.tp2) { close(o, T, o.tp2, 'TP2'); continue; }
      if (T - o.t >= P.hold) close(o, T, p, 'час');
    }
  }
  let dirty = 0; const save = () => { dirty = 1; };
  setInterval(() => { if (!dirty) return; dirty = 0; try { fs.writeFileSync(file + '.tmp', JSON.stringify(S)); fs.renameSync(file + '.tmp', file); } catch (e) { log('capit save', e.message); } }, 10e3);
  return { onTrade, onLiq, stat: () => ({ open: S.open.length, closed: S.closed.length, skipped: S.skipped.length, sumR: +S.closed.reduce((a, o) => a + o.R, 0).toFixed(2) }) };
}
