// «ТЕРЕЗИ» — 01.01.2027 (Богдан: «Давай зробимо його як додатковий до вкладки ринок… інтегруючи в кожну монету»). Чиста математика без мережі.
//  Той самий розрахунок, що в бектесті claude/plan-2027-01-01-terezy.md; звірено з ним по монетах. Ваги кварталу — terezy-weights.json (лише з минулого), наступні 01.04.2027.
//  D = { t0 — година UTC першого стовпчика, n, C: [{ s, o, h, l, c, v, b, ls, oi, sv, sb }] }; усе погодинно, пропуск = NaN; main — монети, для яких є OI і спот.
export const HR = 3600e3, DAY = 864e5, SLOT = 4 * HR; // з 01.01.2027, 10:15 усе раз на 4 год (Богдан: «Все роби 4 години»), було раз на добу
export const NAMES = { 1: 'Натовп монети', 3: 'Ордери ф’ючерсів', 4: 'Ордери спота', 7: 'Сплеск обсягу', 8: 'Волатильність', 9: 'Місце в діапазоні', 10: 'Приріст OI', 13: 'Натовп ринку', 14: 'Ліквідність', 15: 'Натовп проти руху' };
export const R = { dep: 945, n: 50, buf: 75, min: 5, cost: 0.001, sp: [2, 4, 7, 14], minVol: 5e6, ago: 60 };
const ok = Number.isFinite, clip = (x, a, b) => Math.max(a, Math.min(b, x)), mean = L => { let s = 0, n = 0; for (const x of L) if (ok(x)) { s += x; n++; } return n ? s / n : NaN; };
// місце останнього значення серед попередніх (−1…+1); xs — ряд, останнє значення — поточне
const place = (xs, mn) => { const v = xs[xs.length - 1]; if (!ok(v)) return NaN; let le = 0, eq = 0, n = 0; for (const y of xs) if (ok(y)) { n++; if (y < v) le++; else if (y === v) eq++; } return n >= mn ? 2 * (le + 0.5 * eq) / n - 1 : NaN; };
// місце серед допущених монет зараз
const cross = X => { const I = []; X.forEach((x, i) => { if (ok(x)) I.push(i); }); const o = new Array(X.length).fill(NaN); if (I.length < 20) return o; I.sort((a, b) => X[a] - X[b]); for (let a = 0; a < I.length;) { let b = a; while (b + 1 < I.length && X[I[b + 1]] === X[I[a]]) b++; const r = 2 * (a + 0.5 * (b - a + 1)) / I.length - 1; for (let k = a; k <= b; k++) o[I[k]] = r; a = b + 1; } return o; };
const cum = a => { const y = new Float64Array(a.length + 1); for (let i = 0; i < a.length; i++) y[i + 1] = y[i] + (ok(a[i]) ? a[i] : 0); return y; };
const cnt = a => { const y = new Uint16Array(a.length + 1); for (let i = 0; i < a.length; i++) y[i + 1] = y[i] + (ok(a[i]) ? 1 : 0); return y; };
// підготовка монети один раз: накопичені суми, закриття без дірок, вік
export function prep(D) { const { n } = D; for (const x of D.C) { x.first = -1; for (let i = 0; i < n; i++) if (ok(x.c[i])) { x.first = i; break; } const f = new Float64Array(n).fill(NaN); let p = NaN; for (let i = 0; i < n; i++) { if (ok(x.c[i])) p = Math.log(x.c[i]); f[i] = p; } x.lc = f; const r = new Float64Array(n); for (let i = 1; i < n; i++) { const d = f[i] - f[i - 1]; r[i] = ok(d) ? d * d : 0; }
    x.S = { v: cum(x.v), b: cum(x.b), r: cum(r), k: cnt(x.c) }; if (x.sv) { x.S.sv = cum(x.sv); x.S.sb = cum(x.sb); x.S.sk = cnt(x.sv); } } return D; }
const sum = (S, i, w) => S[i + 1] - S[Math.max(0, i + 1 - w)];
// вік монети в годинах; якщо історія обрізана на початку D — вважаємо, що монета стара (D довший за найдовше вікно)
const age = (x, i) => x.first === 0 ? 1e6 : x.first < 0 ? -1 : i - x.first;
const turn = (x, i) => sum(x.S.v, i, 720) / 30;
export const admitted = (x, i) => age(x, i) >= 720 && ok(x.c[i]) && sum(x.S.k, i, 720) >= 700 && turn(x, i) >= R.minVol;
// бали всіх монет на закриття години i. W — ваги { номер родини: вага }
export function score(D, i, W) { const A = D.C.filter(x => admitted(x, i)), m = A.length, F = {};
  const G = []; for (let g = i; g >= 0 && G.length < 540; g -= 4) G.push(g); G.reverse(); // сітка 4 год, 90 діб
  const fam = (val, ws, sg, L = A) => { const T = L.map(() => []), P = L.map(() => []); for (const w of ws) { const cur = L.map((x, k) => { const a = new Float64Array(G.length); for (let j = 0; j < G.length; j++) { const g = G[j]; a[j] = ok(x.c[g]) && age(x, g) >= w ? val(x, g, w) : NaN; } T[k].push(place(a, 180)); return a[a.length - 1]; }); cross(cur).forEach((r, k) => P[k].push(r)); } return L.map((x, k) => sg * (mean(T[k]) + mean(P[k])) / 2); };
  const only = (L, v) => { const o = new Array(m).fill(NaN); L.forEach((x, k) => { o[A.indexOf(x)] = v[k]; }); return o; };
  // 1 натовп монети (і 13 — натовп ринку)
  const lsn = A.map(x => x.ls && x.ls[i] > 0 ? Math.log(x.ls[i]) : NaN), ts = A.map(x => x.ls ? mean([7, 14, 30, 60, 90].map(w => place(x.ls.subarray(Math.max(0, i - w * 24 + 1), i + 1), w * 8))) : NaN), cs = cross(lsn);
  F[1] = A.map((_, k) => -(ts[k] + cs[k]) / 2); const nt = ts.filter(ok); F[13] = A.map(() => nt.length >= 20 ? -mean(nt) : NaN);
  const im = (a, b) => (x, g, w) => { const v = sum(x.S[a], g, w); return v > 0 ? (2 * sum(x.S[b], g, w) - v) / v : NaN; };
  F[3] = fam(im('v', 'b'), [4, 24, 72, 168, 336], 1);
  const SP = A.filter(x => x.sv), sp = im('sv', 'sb'); F[4] = only(SP, fam((x, g, w) => sum(x.S.sk, g, w) < 0.9 * w ? NaN : sp(x, g, w), [4, 24, 72, 168, 336], 1, SP));
  F[7] = fam((x, g, w) => Math.log(Math.max(sum(x.S.v, g, w) / w, 1) / Math.max(sum(x.S.v, g, 720) / 720, 1)), [4, 24, 72, 168], -1);
  F[8] = fam((x, g, w) => Math.sqrt(Math.max(sum(x.S.r, g, w), 0) / w), [72, 168, 336, 720], -1);
  const rr = [7, 14, 30, 60, 90].map(d => A.map(x => { const w = d * 24; if (age(x, i) < w || i < w) return NaN; let h = -Infinity, l = Infinity; for (let q = i - w + 1; q <= i; q++) { if (x.h[q] > h) h = x.h[q]; if (x.l[q] < l) l = x.l[q]; } return h > l ? 2 * (Math.exp(x.lc[i]) - l) / (h - l) - 1 : NaN; })), rc = rr.map(cross); F[9] = A.map((_, k) => (mean(rr.map(a => a[k])) + mean(rc.map(a => a[k]))) / 2);
  const OI = A.filter(x => x.oi); F[10] = only(OI, fam((x, g, w) => g - w >= 0 ? Math.log(x.oi[g]) - Math.log(x.oi[g - w]) : NaN, [24, 72, 168, 336], -1, OI));
  F[14] = cross(A.map(x => turn(x, i)));
  const ret = [168, 336, 672, 1344, 2688].map(w => A.map(x => age(x, i) >= w && i - w >= 0 ? x.lc[i] - x.lc[i - w] : NaN)), v30 = A.map(x => Math.sqrt(sum(x.S.r, i, 720) / 720)), WS = [168, 336, 672, 1344, 2688], rk = ret.map(cross);
  const tr = A.map((_, k) => (mean(ret.map((a, j) => clip(a[k] / (v30[k] * Math.sqrt(WS[j])), -2, 2) / 2)) + mean(rk.map(a => a[k]))) / 2); F[15] = A.map((_, k) => ok(F[1][k]) && ok(tr[k]) ? F[1][k] * tr[k] > 0 ? Math.sign(F[1][k]) * Math.min(Math.abs(F[1][k]), Math.abs(tr[k])) : 0 : NaN);
  const E = Object.entries(W), need = E.reduce((a, [, v]) => a + Math.abs(v), 0), out = new Map();
  A.forEach((x, k) => { let a = 0, d = 0; for (const [f, v] of E) if (ok(F[f][k])) { a += v * F[f][k]; d += Math.abs(v); } if (d < 0.5 * need) return; const p = {}; for (const [f, v] of E) if (ok(F[f][k])) p[f] = v * F[f][k] / d; out.set(x.s, { s: a / d, p, f: Object.fromEntries(E.map(([f]) => [f, F[f][k]])) }); });
  return { out, m, mc: nt.length >= 20 ? mean(nt) : null }; }
// денна волатильність: 30 змін «відкриття доби → відкриття наступної», остання — до ціни рішення (відкриття години i+1)
export function sigma(x, i) { const px = k => ok(x.o[k + 1]) && x.o[k + 1] > 0 ? Math.log(x.o[k + 1]) : x.lc[k], r = []; for (let d = 0; d < 30; d++) { const a = px(i - 24 * d), b = i - 24 * (d + 1) >= 0 ? px(i - 24 * (d + 1)) : NaN; if (ok(a) && ok(b)) r.push(a - b); } if (r.length < 20) return NaN; const q = mean(r); return Math.max(0.01, Math.sqrt(mean(r.map(z => (z - q) ** 2)))); }
// цілі: бал / волатильність, сума модулів = 1
export function target(D, i, out) { const w = new Map(); let g = 0; for (const x of D.C) { const e = out.get(x.s); if (!e) continue; const s = sigma(x, i), v = (typeof e === 'number' ? e : e.s) / s; if (ok(v)) { w.set(x.s, v); g += Math.abs(v); } } if (g) for (const [k, v] of w) w.set(k, v / g); return w; }
// модельний портфель: чотири швидкості; M — масив чотирьох об'єктів { монета: частка }, r(s) — зміна ціни з минулого кроку, alive(s) — чи торгується
export function step(M, w, r, alive, h = 24) { const mo = {}; R.sp.forEach((d, j) => { const v = 1 / (1 - (1 - 1 / d) ** (h / 24)); // швидкості задано на добу, h — годин між кроками
    const p = M[j] || {}, q = {}; for (const s of new Set([...Object.keys(p), ...w.keys()])) { if (!alive(s)) continue; const a = (p[s] || 0) * (1 + (r(s) || 0)), z = a + ((w.get(s) || 0) - a) / v; if (Math.abs(z) < 1e-7) continue; q[s] = z; mo[s] = (mo[s] || 0) + z / 4; } M[j] = q; }); return mo; }
// рахунок: 50 найбільших часток (старі тримаємо, доки в перших 75 і бік той самий), сума позицій = рахунок, ордер від 5 $. pos — { монета: $ зараз }; повертає нові $
export function rebalance(mo, pos, eq) { const L = Object.entries(mo).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])), keep = L.filter(([s, v], k) => v && (k < R.n || (k < R.buf && pos[s] && Math.sign(pos[s]) === Math.sign(v)))), g = keep.reduce((a, [, v]) => a + Math.abs(v), 0), t = {}; for (const [s, v] of keep) { const u = v / g * eq; if (Math.abs(u) >= R.min) t[s] = u; }
  const o = {}; let to = 0, n = 0; for (const s of new Set([...Object.keys(pos), ...Object.keys(t)])) { const a = pos[s] || 0, b = t[s] || 0, x = (b === 0 && a !== 0) || Math.abs(b - a) >= R.min ? b : a; if (x !== a) { to += Math.abs(x - a); n++; } if (x) o[s] = x; } return { o, to, n }; }
// сила 0–100: місце |балу| серед усіх |балів| за 365 діб (scale — 1001 квантиль)
export function strength(s, scale) { const a = Math.abs(s); let lo = 0, hi = scale.length; while (lo < hi) { const k = (lo + hi) >> 1; if (scale[k] < a) lo = k + 1; else hi = k; } return Math.round(Math.sign(s) * Math.min(100, lo / (scale.length - 1) * 100)); }
