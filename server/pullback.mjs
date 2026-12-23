// «ВХІД НА ВІДКАТІ» (PB75) — 23.12.2026, Богдан: «зараз треба знайти, коли входити і де» → «Так постав». Лише спостереження, не торгуємо.
// Правила записано ДО форварду (бектест — claude/backtest-2026-12-23-entry-to-old-levels.md, ent.py kind 4, глибина 0,75):
//  ЛОНГ (шорт — те саме на дзеркальній ціні 1/p):
//  1) 5m оновила мінімум попередніх 24 год; 2) за 15 хв – 12 год 1h-свічка закрилась вище останнього 1h-свінг-хаю (2+2), чистий потік за цю годину > 0
//     (ринкові купівлі − продажі, Binance ф'ючерси); 3) ліміт на 75 % повернення від хаю ходу до мінімуму, 12 год; новий хай — ліміт підтягується;
//  4) стоп за мінімум −0,1 % (розмір 0,7–5 %); 5) ціль — найближчий незнятий 1h-хай (3+3) віком ≥ 24 год, до якого ≥ 1,5R і ≤ 15 %, тейк за 0,05 % до нього; 72 год;
//  комісія 0,1 %; одна угода на монету й бік; стоп і тейк в одній 5m → стоп. 1R = 4,725 $ (0,5 % від 945 $).
//  Рік історії: 1 709 угод, PF 1,11 (1,19 / 1,04 за півріччями) — перевага НЕ доведена.
//  23.12 ≈13:00 (Богдан: «додавай»): кожен запис має позначку OI — найбільший приріст відкритого інтересу (у монетах) за 24 год протягом 12 год до входу.
//   Вхід НЕ змінено; порівнюємо групи «OI ≥ 3 %» і «< 3 %» (рік історії: PF 1,28 проти 1,04; p 0,08 — не доведено).
//  РІШЕННЯ: ≥ 100 закритих: PF ≥ 1,3 → далі; PF < 1,0 → прибрати; інакше до 200.
export const PB_RULES = { dep: 0.75, hrs: 12, minStop: 0.7, maxStop: 5, rr: 1.5, maxTgt: 15, hold: 72, fee: 0.1, need: 100, oiPct: 3 };
const M5 = 300e3, HR = 3600e3;
export const mir = a => a.map(b => [b[0], 1 / b[1], 1 / b[3], 1 / b[2], 1 / b[4], b[5], b[5] - b[6]]); // [t,o,h,l,c,обсяг $,купівлі $]
// B — закриті 5m поспіль; H — 1h [t,h,l] до початку поточної години (старші за B теж). Повертає всі ордери вікна.
export function replay(B, H, R = PB_RULES) {
  const out = [], n = B.length; if (n < 600) return out;
  const hm = new Map(H.map((x, i) => [x[0], i])), idx = t => hm.get(Math.floor(t / HR) * HR);
  let nl = -1, nlP = 0, used = true, ord = null, pos = null, sh2 = Infinity, curH = null;
  // монотонна черга мінімумів попередніх 288 барів
  const q = [];
  const target = (i, ent, sp) => { // найближчий незнятий старий хай на момент закриття бару i
    const hi = idx(B[i][0]); if (hi == null) return null; const h0 = B[i][0] - B[i][0] % HR; let mx = 0;
    for (let k = i; k >= 0 && B[k][0] >= h0; k--) mx = Math.max(mx, B[k][2]);
    for (let p = hi - 1; p >= 3; p--) { const y = H[p][1];
      if (y >= mx) { if (p <= hi - 4 && B[i][0] - H[p][0] >= 24 * HR) { let ok = true; for (let z = p - 3; z <= p + 3; z++) if (H[z][1] > y) { ok = false; break; }
        if (ok && y > ent * (1 + R.rr * sp)) return y <= ent * (1 + R.maxTgt / 100) ? { p: y, t: H[p][0] } : null; } mx = Math.max(mx, y); } }
    return null; };
  for (let i = 0; i < n; i++) {
    const [t, , hi, lo, cl] = B[i], h = Math.floor(t / HR);
    while (q.length && q[0] < i - 288) q.shift();
    const m24 = i >= 288 ? B[q[0]][3] : null;
    if (h !== curH) { curH = h; const k = idx(t); if (k != null && k >= 5) { const p = k - 3, y = H[p][1]; if (y >= Math.max(H[p - 2][1], H[p - 1][1], H[p + 1][1], H[p + 2][1])) sh2 = y; } }
    if (pos) { const sg = pos; let r = null, how = null; if (lo <= sg.sl) { r = -sg.sp; how = 'стоп'; } else if (hi >= sg.tp) { r = sg.tp / sg.ent - 1; how = 'тейк'; } else if (i - sg.i >= R.hold * 12) { r = cl / sg.ent - 1; how = 'час (72 год)'; }
      if (r != null) { Object.assign(sg.o, { st: 'done', how, tEnd: t, exit: how === 'стоп' ? sg.sl : how === 'тейк' ? sg.tp : cl }); pos = null; } }
    const busyNow = pos != null || (out.length && out.some(o => o.tEnd === t)); // вихід і вхід в одному барі — не беремо
    if (m24 != null && lo < m24) { nl = i; nlP = lo; used = false; }
    // ліміт
    if (ord) {
      if (lo <= ord.lim) {
        const o = ord.o; ord = null; const s = o.low * 0.999, sp = 1 - s / o.lim;
        if (busyNow) o.st = 'skip', o.how = 'уже є угода';
        else if (sp < R.minStop / 100 || sp > R.maxStop / 100) o.st = 'skip', o.how = 'стоп поза 0,7–5 %';
        else { const g = target(i, o.lim, sp); if (!g) o.st = 'skip', o.how = 'немає старої цілі ≥ 1,5R'; else { Object.assign(o, { st: 'open', tIn: t, ent: o.lim, sl: s, sp, tgt: g.p, tgtT: g.t, tp: g.p * 0.9995 });
          if (lo <= s) Object.assign(o, { st: 'done', how: 'стоп', tEnd: t, exit: s }); else pos = { o, i, ent: o.lim, sl: s, sp, tp: o.tp }; } }
      } else if (i > ord.till) { ord.o.st = 'skip'; ord.o.how = 'ліміт не дочекався'; ord = null; }
      else if (hi > ord.o.high) { ord.o.high = hi; ord.lim = ord.o.lim = hi - (hi - ord.o.low) * R.dep; }
    }
    // злам: остання 5m години
    if (i >= 300 && (t / M5) % 12 === 11 && !used && i - nl <= 144 && i - nl >= 3 && cl > sh2) {
      let nf = 0; for (let k = i - 11; k <= i; k++) nf += 2 * B[k][6] - B[k][5];
      if (nf > 0) { used = true; let rh = 0; for (let k = nl; k <= i; k++) rh = Math.max(rh, B[k][2]);
        if (ord) { ord.o.st = 'skip'; ord.o.how = 'замінено новим зламом'; }
        const o = { t: t + M5, tLow: B[nl][0], low: nlP, high: rh, lim: rh - (rh - nlP) * R.dep, brk: sh2, nf, till: t + M5 + R.hrs * HR, st: 'wait' }; out.push(o); ord = { o, lim: o.lim, till: i + 144 }; }
    }
    while (q.length && B[q[q.length - 1]][3] >= lo) q.pop(); q.push(i);
    if (i >= n - 1 && ord) ord.o.pre = (() => { const s = ord.o.low * 0.999, sp = 1 - s / ord.lim; const g = sp >= R.minStop / 100 && sp <= R.maxStop / 100 ? target(i, ord.lim, sp) : null; return g ? { sl: s, tgt: g.p, tp: g.p * 0.9995 } : null; })();
  }
  return out;
}
const px = x => +(+x).toPrecision(7);
export function toEntry(c, side, o) { // ордер → запис журналу у звичайних цінах
  const f = side === 'L' ? x => (x == null ? null : px(x)) : x => (x == null ? null : px(1 / x)), sg = side === 'L' ? 1 : -1, pre = o.pre || {};
  const e = { id: `PB-${c}-${side}-${o.t}`, kind: 'PB', c, side, t: o.t, st: o.st, how: o.how || null, low: f(o.low), high: f(o.high), brk: f(o.brk), lim: f(o.lim), till: o.till, tLow: o.tLow,
    p: f(o.lim), sl: f(o.sl ?? pre.sl), tgt: f(o.tgt ?? pre.tgt), tp: f(o.tp ?? pre.tp), tIn: o.tIn || null, tEnd: o.tEnd || null, exitP: f(o.exit) };
  if (e.sl) { e.stopPct = +(Math.abs(e.sl / e.p - 1) * 100).toFixed(3); e.tpPct = +(Math.abs(e.tp / e.p - 1) * 100).toFixed(3); }
  if (o.st === 'done') { e.pct = +((e.exitP / e.p - 1) * 100 * sg - PB_RULES.fee).toFixed(3); e.R = +(e.pct / e.stopPct).toFixed(3); }
  return e;
}
export function oiRise(a, tIn) { // a — openInterestHist 5m; [t, OI] → найбільший приріст за 24 год, % (на кожному з 144 барів до tIn включно)
  const m = new Map((a || []).map(x => [+x.timestamp, +x.sumOpenInterest])), at = t => { for (let k = 0; k <= 12; k++) { const v = m.get(t - k * M5); if (v > 0) return v; } return null; };
  let best = null; for (let k = 0; k < 144; k++) { const t = tIn - k * M5, x = at(t), y = at(t - 288 * M5); if (x && y) best = Math.max(best ?? -Infinity, (x / y - 1) * 100); } return best == null ? null : +best.toFixed(2);
}
export function startPullback({ LIST, F, log, J, readJ, writeJ, sleep, pushAll, PAGE }) {
  const S = readJ(F('pullback.json'), { since: Date.now(), rules: PB_RULES, list: [] }), K = {}, HH = {}; let busy = false, ready = false, last = 0;
  const k5 = a => [a[0], +a[1], +a[2], +a[3], +a[4], +a[7], +a[10]], url = (c, tf, l, end) => `https://fapi.binance.com/fapi/v1/klines?symbol=${c}USDT&interval=${tf}&limit=${l}${end ? '&endTime=' + end : ''}`;
  async function load(c) { // 1h — 60 діб, 5m — 6 діб
    const h = await J(url(c, '1h', 1500)); await sleep(300); const b = await J(url(c, '5m', 1500)); await sleep(300); const a = await J(url(c, '5m', 300, b[0][0] - 1)); await sleep(300); const now = Date.now();
    HH[c] = h.map(x => [x[0], +x[2], +x[3]]); K[c] = a.concat(b).filter(x => x[0] + M5 <= now).map(k5);
  }
  async function refresh(c) {
    const L = K[c], gap = Math.ceil((Date.now() - L[L.length - 1][0]) / M5) + 2; if (gap > 1000) return load(c);
    const a = await J(url(c, '5m', Math.max(4, Math.min(1000, gap)))), now = Date.now();
    for (const x of a || []) if (x[0] + M5 <= now) { const lt = L[L.length - 1][0]; if (x[0] > lt) L.push(k5(x)); }
    if (L.length > 2000) L.splice(0, L.length - 1800);
    const H = HH[c]; // години — з 5m
    for (const x of L.slice(-Math.min(L.length, gap + 14))) { const t = x[0] - x[0] % HR, z = H[H.length - 1]; if (t > z[0]) H.push([t, x[2], x[3]]); else for (let i = H.length - 1; i >= 0 && H[i][0] >= t; i--) if (H[i][0] === t) { H[i][1] = Math.max(H[i][1], x[2]); H[i][2] = Math.min(H[i][2], x[3]); } }
    if (H.length > 1700) H.splice(0, H.length - 1500);
  }
  const kh = () => +new Date().toLocaleString('en-GB', { timeZone: 'Europe/Kyiv', hour: '2-digit', hour12: false }), hm = t => new Date(t).toLocaleString('uk-UA', { timeZone: 'Europe/Kyiv', hour: '2-digit', minute: '2-digit' }), fp = x => String(x).replace('.', ',');
  const oiT = e => (e.oi == null ? '' : `\nOI за добу ${e.oi >= 0 ? '+' : '−'}${fp(Math.abs(e.oi))} %${e.oi >= PB_RULES.oiPct ? ' — ріс, краща група' : ''}`), todo = [];
  async function tag() { // OI до кожного нового ліміту і ще раз на вході; потім сповіщення
    for (const e of S.list) if (e.tIn && !e.oiIn && !todo.some(x => x[0] === e) && Date.now() - e.tIn < 12 * HR) todo.push([e, null]);
    for (const [e, w] of todo.splice(0)) { const t = e.tIn || Math.floor(Date.now() / M5) * M5;
      try { const v = oiRise(await J(`https://fapi.binance.com/futures/data/openInterestHist?symbol=${e.c}USDT&period=5m&limit=500`), t); if (v != null) { e.oi = v; if (e.tIn) e.oiIn = 1; } } catch (er) { log('PB OI', e.c, er.message); }
      if (w) push(e, w); await sleep(250); }
  }
  function push(e, what) { const h = kh(); if (!pushAll || h < 8 || h >= 23) return;
    const nm = `${e.c} ${e.side === 'L' ? 'ЛОНГ' : 'ШОРТ'}`, lv = `стоп ${fp(e.sl)} · ціль ${fp(e.tp)}`;
    Promise.resolve(pushAll(what === 'wait' ? { title: `ТЕСТ · Відкат: ${nm} — чекає`, body: `Ліміт ${fp(e.lim)} до ${hm(e.till)} · ${lv}${oiT(e)}\nСпостереження, не вхід.`, url: (PAGE || '') + '#an', tag: 'pb-' + e.id }
      : { title: `ТЕСТ · Відкат: ${nm} — вхід`, body: `Вхід ${fp(e.p)} · ${lv}${oiT(e)}\nСпостереження, не вхід.`, url: (PAGE || '') + '#an', tag: 'pb-' + e.id })).catch(er => log('PB push', er.message)); }
  function merge(c, side, orders) {
    for (const o of orders) { const id = `PB-${c}-${side}-${o.t}`; let e = S.list.find(x => x.id === id);
      if (e && (e.st === 'done' || e.st === 'skip')) continue; if (!e && o.t < S.since) continue;
      const nw = toEntry(c, side, o);
      if (!e) { S.list.push(nw); e = nw; log('відкат:', c, side, 'ліміт', nw.lim); if (nw.st === 'wait' && nw.sl) { nw.n1 = 1; todo.push([nw, 'wait']); } }
      else { const was = e.st, n1 = e.n1; Object.assign(e, nw); e.n1 = n1; if (was === 'wait' && nw.st === 'open') todo.push([e, 'in']); else if (!n1 && nw.st === 'wait' && nw.sl) { e.n1 = 1; todo.push([e, 'wait']); } } }
  }
  async function tick() {
    if (busy) return; busy = true;
    try { for (const c of LIST) { try { if (!K[c]) await load(c); else await refresh(c); const B = K[c]; merge(c, 'L', replay(B, HH[c])); merge(c, 'S', replay(mir(B), HH[c].map(x => [x[0], 1 / x[2], 1 / x[1]]))); } catch (e) { log('відкат', c, e.message); } await sleep(120); }
      await tag();
      ready = true; last = Date.now(); const cut = last - 120 * 864e5; S.list = S.list.filter(e => e.t >= cut); writeJ(F('pullback.json'), S);
    } finally { busy = false; }
  }
  const loop = () => { const w = M5 - (Date.now() % M5) + 25e3; setTimeout(() => { tick().finally(loop); }, w); };
  setTimeout(() => tick().finally(loop), 90e3);
  const sum = (k, name, f) => { const L = S.list.filter(e => e.st === 'done' && f(e)), gp = L.filter(e => e.R > 0).reduce((a, e) => a + e.R, 0), gl = -L.filter(e => e.R <= 0).reduce((a, e) => a + e.R, 0);
    return { k, name, n: L.length, open: S.list.filter(e => e.st === 'open' && f(e)).length, wait: S.list.filter(e => e.st === 'wait' && f(e)).length, win: L.length ? +(L.filter(e => e.R > 0).length / L.length).toFixed(3) : null, sumR: +(gp - gl).toFixed(2), pf: gl > 0 ? +(gp / gl).toFixed(2) : null, usd: +((gp - gl) * 4.725).toFixed(2) }; };
  return { get() { return { since: S.since, rules: PB_RULES, ready, last, summary: [sum('all', 'Усі', () => true), sum('L', '— лонги', e => e.side === 'L'), sum('S', '— шорти', e => e.side === 'S'), sum('oi1', 'OI ріс ≥ 3 %', e => e.oi != null && e.oi >= PB_RULES.oiPct), sum('oi0', 'OI < 3 %', e => e.oi != null && e.oi < PB_RULES.oiPct)], list: S.list.filter(e => e.st !== 'skip').slice(-80).reverse(), skipped: S.list.filter(e => e.st === 'skip').length }; },
    draw() { return S.list.filter(e => e.st === 'open' || e.st === 'done' || (e.st === 'wait' && e.sl)); } };
}
