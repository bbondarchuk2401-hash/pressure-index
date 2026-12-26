// Боковик / тренд / перехід по ЗАКРИТИХ свічках (26.12.2026). Спільний код сторінки й перевірок. Правила: claude/plan-2026-12-26-shelves-range-replay.md, розділ 5.
// Межі фіксуються в момент виявлення (found) і заднім числом не змінюються, тож у повторі дня видно те саме, що було наживо.
function regCalc(D, O) {
  O = Object.assign({ max: 60, min: 20, er: 0.25, hAtr: 7, edge: 0.15, gap: 3, brk: 0.25, trend: 0.35 }, O || {});
  const n = D.length, segs = []; let atr = null, cur = null, from = 0; const A = [];
  for (let i = 0; i < n; i++) { const b = D[i], p = D[i - 1], tr = p ? Math.max(b.high - b.low, Math.abs(b.high - p.close), Math.abs(b.low - p.close)) : b.high - b.low; atr = atr == null ? tr : (atr * 13 + tr) / 14; A.push(atr); }
  const er = (a, b) => { let s = 0; for (let i = a + 1; i <= b; i++) s += Math.abs(D[i].close - D[i - 1].close); return s ? Math.abs(D[b].close - D[a].close) / s : 0; };
  const touch = (a, b, hi, lo) => { const e = (hi - lo) * O.edge; let u = 0, d = 0, lu = -99, ld = -99; for (let i = a; i <= b; i++) { if (D[i].high >= hi - e) { if (i - lu > O.gap) u++; lu = i; } if (D[i].low <= lo + e) { if (i - ld > O.gap) d++; ld = i; } } return [u, d]; };
  for (let i = O.min; i < n; i++) {
    if (cur) {
      if (D[i].close > cur.hi + O.brk * A[i]) { cur.b = i; cur.end = 'up'; segs.push(cur); cur = null; from = i; }
      else if (D[i].close < cur.lo - O.brk * A[i]) { cur.b = i; cur.end = 'down'; segs.push(cur); cur = null; from = i; }
      continue;
    }
    for (let len = Math.min(O.max, i - from + 1); len >= O.min; len -= 2) {
      const a = i - len + 1; let hi = -Infinity, lo = Infinity; for (let j = a; j <= i; j++) { if (D[j].high > hi) hi = D[j].high; if (D[j].low < lo) lo = D[j].low; }
      if (hi - lo > O.hAtr * A[i] || er(a, i) > O.er) continue;
      const [u, d] = touch(a, i, hi, lo); if (u < 2 || d < 2) continue;
      cur = { a, found: i, hi, lo, b: null, end: null }; break;
    }
  }
  if (cur) { cur.b = n - 1; segs.push(cur); }
  for (const s of segs) { const [u, d] = touch(s.a, s.b, s.hi, s.lo); s.tu = u; s.td = d; }
  const L = n - 1, e20 = L >= 20 ? er(L - 20, L) : null, up = L >= 20 && D[L].close > D[L - 20].close;
  return { segs, now: cur ? { k: 'range', s: cur } : { k: e20 == null ? 'none' : e20 >= O.trend ? (up ? 'up' : 'down') : 'mixed', er: e20, last: segs[segs.length - 1] || null } };
}
if (typeof module !== 'undefined') module.exports = { regCalc };
