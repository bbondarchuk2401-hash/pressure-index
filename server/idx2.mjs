// Два індекси тиску поруч: наш і «як у Liquidar» (26.12.2026, Богдан: «Додай»). Правила записані ДО першого результату — claude/plan-2026-12-26-index-vs-liquidar.md.
//   I = 50 + Σ ½·w·s, s ∈ [−1; 1]; ваги: стакан 30, угоди спот 12,5, угоди перп 12,5, фандинг 20, OI 15. Ліквідацій немає в обох (на сторінці наш — з ними, до ±5 балів різниці).
//   Наш:      стакан ±1 % — середнє 6 бірж (спот + перп) ×5; угоди 1 год Binance ×9; фандинг −f/0,0175 %; OI 24 год / 8 % зі знаком ціни.
//   Liquidar: стакан ±1 % — лише спот, сума 3 бірж ×5; угоди 1 год — сума 3 бірж ×10; фандинг (f − середній за 7 днів)/0,02 %; OI / 6 % зі знаком ціни.
//             Відновлено з кадру їхнього відео (BTC 23.12: 57,3 % → +11,0; 55,3 % → +6,3; 53,7 % → +4,6; 0,0100 % при нормі 0,0060 % → +2,0; +6,12 % → +7,5). Фандинг і OI — здогад з однієї точки.
// Журнал: щогодини 30 монет; сигнал ≥ 60 / ≤ 40; через 4 год — зміна монети мінус середня всіх монет, у бік сигналу. Огляд 10.01.2027.
// Нових запитів до бірж немає: стіни (WALLS.vb, sh1), flow1h.json, хвилинні рядки deriv.mjs (onMin).
const H = 36e5, clip = x => Math.max(-1, Math.min(1, x));
const W = { book: 30, dS: 12.5, dP: 12.5, fund: 20, oi: 15 };
export const IDX2_RULES = { hi: 60, lo: 40, hz: 4, late: 0.5, from: '2026-12-26', review: '2027-01-10', minDays: 14, minN: 300, minAdj: 0.10, minDayShare: 0.6 };
// чиста формула — окремо, щоб перевіряти на кадрі відео
export function indexOf(s) { let v = 50; for (const k in W) if (s[k] != null) v += 0.5 * W[k] * s[k]; return Math.max(0, Math.min(100, v)); }
export function partsOurs({ sh, dS, dP, f, oi, pch }) { return { book: sh == null ? null : clip((2 * sh - 1) * 5), dS: dS == null ? null : clip((2 * dS - 1) * 9), dP: dP == null ? null : clip((2 * dP - 1) * 9), fund: f == null ? null : clip(-f / 0.0175), oi: oi == null || pch == null ? null : oi > 0 ? Math.sign(pch) * Math.min(1, oi / 8) : 0 }; }
export function partsLq({ sh, dS, dP, f, norm, oi, pch }) { return { book: sh == null ? null : clip((2 * sh - 1) * 5), dS: dS == null ? null : clip((2 * dS - 1) * 10), dP: dP == null ? null : clip((2 * dP - 1) * 10), fund: f == null || norm == null ? null : clip((f - norm) / 0.02), oi: oi == null || pch == null ? null : oi > 0 ? Math.sign(pch) * Math.min(1, oi / 6) : 0 }; }

export function startIdx2({ LIST, F, log, readJ, writeJ, WALLS, fs }) {
  const HB = {}; // монета -> Map(година -> { s: сума фандингу %, n, p: mark, o: OI Bybit у монетах })
  const LAST = {}; // монета -> { t, f, p, o }
  const S = readJ(F('idx2.json'), { since: Date.now(), pend: [], days: {}, last: 0, lost: 0 });
  const save = () => writeJ(F('idx2.json'), S);
  function onRow(r) {
    if (!r || r[1] !== 'm') return; const [t, , c, fb, mk, , fy, oiY] = r, f = fb ?? fy; if (!LIST.includes(c)) return;
    const h = Math.floor(t / H), m = HB[c] || (HB[c] = new Map()), x = m.get(h) || { s: 0, n: 0, p: null, o: null };
    if (f != null) { x.s += f * 100; x.n++; } if (mk > 0) { x.p = mk; if (oiY > 0) x.o = oiY / mk; } m.set(h, x);
    if (mk > 0) LAST[c] = { t, f: f == null ? null : f * 100, p: mk, o: oiY > 0 ? oiY / mk : null };
  }
  function onMin(rows) { for (const r of rows) onRow(r); const cut = Math.floor(Date.now() / H) - 8 * 24; for (const m of Object.values(HB)) for (const h of m.keys()) { if (h < cut) m.delete(h); else break; } try { calc(); journal(); } catch (e) { log('два індекси', e.message); } }
  // 7 днів фандингу з файлів deriv при старті
  for (let i = 7; i >= 0; i--) { try { for (const l of fs.readFileSync(F(`deriv-${new Date(Date.now() - i * 864e5).toISOString().slice(0, 10)}.jsonl`), 'utf8').split('\n')) if (l.includes(',"m",')) { try { onRow(JSON.parse(l)); } catch {} } } catch {} }

  let CUR = { t: 0, coins: {} };
  function calc() {
    const FL = readJ(F('flow1h.json'), null), now = Date.now(), full = !!FL && now - FL.t < 3 * 6e4 && now - FL.since >= H, h0 = Math.floor(now / H), out = {};
    for (const c of LIST) {
      const X = WALLS.coins[c], L = LAST[c]; if (!X || now - X.t > 15 * 6e4 || !L || now - L.t > 5 * 6e4) continue;
      const pool = re => { let b = 0, a = 0; for (const v of X.vb || []) if (re.test(v[0]) && v[1] != null) { b += v[1]; a += v[2]; } return b + a > 0 ? b / (b + a) : null; };
      const fl = vs => { if (!full) return null; let b = 0, s = 0; for (const v of vs) { const x = FL.coins[c] && FL.coins[c][v]; if (x) { b += x[0]; s += x[1]; } } return b + s > 0 ? b / (b + s) : null; };
      const m = HB[c]; let fs7 = 0, n7 = 0; for (const [h, x] of m) if (h >= h0 - 168 && x.n) { fs7 += x.s / x.n; n7++; }
      const was = m.get(h0 - 24), norm = n7 >= 72 ? fs7 / n7 : null, oi = was && was.o && L.o ? (L.o / was.o - 1) * 100 : null, pch = was && was.p ? (L.p / was.p - 1) * 100 : null;
      const shS = pool(/Spot/), shP = pool(/Perp/);
      const po = partsOurs({ sh: X.sh1, dS: fl(['bs']), dP: fl(['bp']), f: L.f, oi, pch }), pl = partsLq({ sh: shS, dS: fl(['bs', 'os', 'cb']), dP: fl(['bp', 'op', 'yp']), f: L.f, norm, oi, pch });
      const r = x => (x == null ? null : +x.toFixed(4)), pts = p => Object.fromEntries(Object.entries(p).map(([k, v]) => [k, v == null ? null : +(0.5 * W[k] * v).toFixed(1)]));
      out[c] = { p: L.p, o: +indexOf(po).toFixed(1), l: +indexOf(pl).toFixed(1), po: pts(po), pl: pts(pl), sh: r(X.sh1), shS: r(shS), shP: r(shP), fS: r(fl(['bs', 'os', 'cb'])), fP: r(fl(['bp', 'op', 'yp'])), f: r(L.f), norm: r(norm), oi: r(oi), full: full && Object.values(po).every(v => v != null) && Object.values(pl).every(v => v != null) };
    }
    CUR = { t: now, coins: out };
  }
  function journal() {
    const now = Date.now(), slot = Math.floor(now / H) * H; let ch = false;
    if (S.last !== slot && now - slot >= 3 * 6e4 && now - slot < 20 * 6e4) {
      const C = {}; for (const [c, x] of Object.entries(CUR.coins)) if (x.full) C[c] = [x.p, x.o, x.l];
      if (Object.keys(C).length >= 20) { S.pend.push({ t: now, C }); S.last = slot; ch = true; }
    }
    for (const q of S.pend.slice()) {
      const age = (now - q.t) / H; if (age < IDX2_RULES.hz) continue;
      S.pend.splice(S.pend.indexOf(q), 1); ch = true;
      if (age > IDX2_RULES.hz + IDX2_RULES.late) { S.lost++; continue; }
      const R = Object.entries(q.C).filter(([c]) => LAST[c] && now - LAST[c].t < 5 * 6e4).map(([c, [p, o, l]]) => ({ c, o, l, r: (LAST[c].p / p - 1) * 100 }));
      if (R.length < 20) { S.lost++; continue; }
      const avg = R.reduce((a, x) => a + x.r, 0) / R.length, d = new Date(q.t).toISOString().slice(0, 10), D = S.days[d] || (S.days[d] = { o: [0, 0, 0, 0], l: [0, 0, 0, 0] });
      for (const x of R) for (const k of ['o', 'l']) { const dir = x[k] >= IDX2_RULES.hi ? 1 : x[k] <= IDX2_RULES.lo ? -1 : 0; if (!dir) continue; const a = dir * (x.r - avg), z = D[k]; z[0]++; z[1] += a; z[2] += dir * x.r; if (a > 0) z[3]++; }
      try { fs.appendFileSync(F(`idx2-${d.slice(0, 7)}.jsonl`), JSON.stringify([q.t, +avg.toFixed(3), R.map(x => [x.c, x.o, x.l, +x.r.toFixed(3)])]) + '\n'); } catch (e) { log('два індекси', e.message); }
    }
    if (ch) save();
  }
  function sum(k) {
    let n = 0, a = 0, raw = 0, w = 0, dn = 0, dp = 0; for (const D of Object.values(S.days)) { const z = D[k]; if (!z[0]) continue; n += z[0]; a += z[1]; raw += z[2]; w += z[3]; dn++; if (z[1] > 0) dp++; }
    return { n, adj: n ? +(a / n).toFixed(3) : null, raw: n ? +(raw / n).toFixed(3) : null, win: n ? +(w / n).toFixed(3) : null, days: dn, daysUp: dp };
  }
  return { onMin, get: () => ({ ...CUR, rules: IDX2_RULES, since: S.since, journal: { o: sum('o'), l: sum('l'), pend: S.pend.length, lost: S.lost } }) };
}
