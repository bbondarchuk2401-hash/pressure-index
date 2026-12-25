// «БІК BTC» — розрахунок (25.12.2026). Чисті функції без мережі: 102 ознаки з усіх даних разом → одна відповідь.
// Збіг із навчанням перевірено на 17 годинах (side-core проти Python). Проєкт: claude/plan-2026-12-25-btc-side-all-together.md
export const HR = 3600e3;
export const ALTS = ['AAVE', 'ADA', 'AVAX', 'BCH', 'BNB', 'DOT', 'ETH', 'HBAR', 'ICP', 'LINK', 'LTC', 'NEAR', 'SOL', 'UNI', 'XLM', 'XRP', 'ZEC'];
const lg = Math.log, ok = Number.isFinite, sum = a => a.reduce((x, y) => x + y, 0), mean = a => sum(a) / a.length;
const std = a => { const m = mean(a); return Math.sqrt(sum(a.map(x => (x - m) ** 2)) / (a.length - 1)); };
const med = a => { const b = a.filter(ok).sort((x, y) => x - y), n = b.length; return n ? (n % 2 ? b[n >> 1] : (b[n / 2 - 1] + b[n / 2]) / 2) : NaN; };
const rank = (a, min) => { const v = a[a.length - 1], b = a.filter(ok); if (!ok(v) || b.length < min) return NaN; let l = 0, e = 0; for (const x of b) x < v ? l++ : x === v && e++; return (l + (e + 1) / 2) / b.length; };
// R: { P, S: [[t,o,h,l,c,обсяг $,купівлі $]…] — перп і спот BTC, рівно по годинах, однакові t; oi, tp, ls, cb, dv — числа на КІНЕЦЬ тієї ж години (NaN = немає);
//      fund: [[t, ставка]…]; alts: { МОНЕТА: { K: [[…]…] ті самі години (null = немає), ls: […] } } }
export function features(R) {
  const P = R.P, S = R.S, n = P.length, m = n - 1, f = {}, T = P[m][0] + HR, c = P.map(x => x[4]), hi = P.map(x => x[2]), lo = P.map(x => x[3]), v = P.map(x => x[5]), r = c.map((x, i) => i ? lg(x / c[i - 1]) : NaN);
  const L = (a, k) => a.slice(n - k), mx = a => Math.max(...a), mn = a => Math.min(...a), sg = std(L(r, 168)), C = c[m];
  for (const k of [1, 2, 4, 8, 12, 24, 48, 72, 168, 336, 720]) f['r' + k] = lg(C / c[m - k]) / sg / Math.sqrt(k);
  for (const k of [12, 24, 72, 168, 720]) { const a = mn(L(lo, k)), b = mx(L(hi, k)); f['pos' + k] = (C - a) / (b - a); f['dlo' + k] = lg(C / a) / sg / Math.sqrt(k); f['dhi' + k] = lg(b / C) / sg / Math.sqrt(k); }
  f.volr = lg(std(L(r, 24)) / sg); f.sg = lg(sg); const cl = x => Math.max(-20, Math.min(20, x));
  for (const k of [24, 72]) { f['swl' + k] = cl(lg(mn(lo.slice(n - 12 - k, n - 12)) / mn(L(lo, 12))) / sg); f['swh' + k] = cl(lg(mx(L(hi, 12)) / mx(hi.slice(n - 12 - k, n - 12))) / sg); }
  { const a = L(lo, 72), b = L(hi, 72); f.age_lo72 = 71 - a.indexOf(mn(a)); f.age_hi72 = 71 - b.indexOf(mx(b)); const x = P[m]; f.wick = ((Math.min(x[1], C) - x[3]) - (x[2] - Math.max(x[1], C))) / (x[2] - x[3]); }
  const vm = med(L(v, 168)); f.v1 = lg(v[m] / vm); f.v4 = lg(mean(L(v, 4)) / vm); f.v24 = lg(mean(L(v, 24)) / vm); f.fade = lg(mean(L(v, 3)) / mx(L(v, 24)));
  for (const [k, X] of [['p', P], ['s', S]]) { const d = X.map(x => 2 * x[6] - x[5]), V = X.map(x => x[5]); for (const q of [1, 4, 12, 24, 72, 168]) f[k + 'd' + q] = sum(L(d, q)) / sum(L(V, q));
    let a = 0, w = 0; const g = d.map((x, i) => { if (i < 19) return NaN; const y = x / mean(d.slice(i - 19, i + 1).map(Math.abs)); a = a * .8 + y; w = w * .8 + 1; return a / w; }), G = g.map((x, i) => i < m - 11 ? NaN : x / std(g.slice(i - 99, i + 1))), q = L(G, 12);
    f[k + 'G'] = G[m]; f[k + 'Gmin'] = mn(q); f[k + 'Gmax'] = mx(q); f[k + 'abs'] = sum(L(r, 4)) / sg / 2 - sum(L(d, 4)) / sum(L(V, 4)) * 10; }
  const bs = c.map((x, i) => lg(x / S[i][4]) * 1e4); f.share = lg(sum(L(S.map(x => x[5]), 24)) / sum(L(v, 24))); f.basis = bs[m]; f.basis24 = mean(L(bs, 24));
  const { oi, tp, ls, cb, dv } = R, at = (a, k) => a[m - k]; for (const k of [1, 4, 24, 72, 168]) f['oi' + k] = lg(oi[m] / at(oi, k));
  f.ls = lg(ls[m]); f.lsr = rank(L(ls, 336), 112); f.ls24 = lg(ls[m] / at(ls, 24)); f.tp = lg(tp[m]); f.tpr = rank(L(tp, 336), 112); f.tp24 = lg(tp[m] / at(tp, 24)); f.gap = lg(tp[m] / ls[m]); f.oir = rank(L(oi, 720), 240);
  const fu = R.fund.filter(x => x[0] <= T - 1000).map(x => x[1]); f.fund = fu.length ? fu[fu.length - 1] * 1e4 : NaN; f.fund7 = fu.length >= 21 ? mean(fu.slice(-21)) * 1e4 : NaN;
  const cp = cb.map((x, i) => lg(x / S[i][4]) * 1e4), cq = L(cp, 24).filter(ok); f.cbp = cp[m]; f.cbp24 = cq.length >= 12 ? mean(cq) : NaN; f.cbd = f.cbp - f.cbp24; f.dvol = lg(dv[m]); f.dv24 = lg(dv[m] / at(dv, 24)); f.dvrv = lg(dv[m] / 100 / (sg * Math.sqrt(8760)));
  const A = Object.values(R.alts), z = (a, k) => a.K[m] && a.K[m - k] ? lg(a.K[m][4] / a.K[m - k][4]) : NaN;
  for (const k of [1, 4, 24, 72]) { const y = A.map(a => z(a, k)).filter(ok), M = med(y); f['br' + k] = y.length ? y.filter(x => x > 0).length / y.length : NaN; f['med' + k] = M / sg / Math.sqrt(k); f['rel' + k] = (M - lg(C / c[m - k])) / sg / Math.sqrt(k); }
  f.eth24 = (z(R.alts.ETH || { K: [] }, 24) - lg(C / c[m - 24])) / sg; f.altd = med(A.map(a => { const x = L(a.K, 24); return x.length === 24 && x.every(Boolean) ? sum(x.map(q => 2 * q[6] - q[5])) / sum(x.map(q => q[5])) : NaN; }));
  const mcAt = e => { const y = A.map(a => rank(a.ls.slice(Math.max(0, e - 335), e + 1), 112)).filter(ok); return y.length ? mean(y) : NaN; }; f.mc = mcAt(m); f.mc24 = f.mc - mcAt(m - 24);
  const D = new Date(T), H = D.getUTCHours(); f.hs = Math.sin(2 * Math.PI * H / 24); f.hc = Math.cos(2 * Math.PI * H / 24); f.dow = (D.getUTCDay() + 6) % 7;
  return f;
}
const leaf = (t, x) => { while (Array.isArray(t)) { let v = x[t[0]], l; if (!ok(v)) { if (t[2] === 2) l = 0 <= t[1]; else l = t[2] === 1; } else l = v <= t[1]; t = t[l ? 3 : 4]; } return t; }, sig = z => 1 / (1 + Math.exp(-z));
// → p: шанс, що +2 % буде раніше за −2 %; by: внесок кожної групи даних (лінійна частина моделі), + угору, − вниз
export function predict(M, x) {
  const by = {}; let z = M.b0; M.w.forEach((w, i) => { const v = ok(x[i]) ? Math.max(-4, Math.min(4, (x[i] - M.m[i]) / M.s[i])) * w : 0; z += v; const g = M.groups[M.group[i]]; by[g] = (by[g] || 0) + v; });
  const pl = sig(z), pt = mean(M.trees.map(B => sig(sum(B.map(t => leaf(t, x)))))); return { p: (pl + pt) / 2, pl, pt, by };
}
