// Звірка ядра сервера з навчанням на Python і «норма»: як виглядає розбір на 4 роках кроку вперед. Запуск: node brain/parity.mjs <тека з масивами>
import fs from 'node:fs'; import * as B from '../server/brain-core.mjs';
const D = process.argv[2], P = JSON.parse(fs.readFileSync(`${D}/par/par.json`)), MO = JSON.parse(fs.readFileSync(`${D}/br_models.json`)), M = P.meta, CA = new Map(), GOFF = P.T0;
const fd = Object.fromEntries('O H L C V TB LS F'.split(' ').map(k => [k, fs.openSync(`${D}/f/${k}.npy`)]));
function coin(j) { let o = CA.get(j); if (o) return o; const rd = k => { const b = Buffer.alloc(M.T * 4); fs.readSync(fd[k], b, 0, M.T * 4, M[k] + j * M.T * 4); return Float32Array.from(new Float32Array(b.buffer, b.byteOffset, M.T)); }; o = { o: rd('O'), h: rd('H'), l: rd('L'), c: rd('C'), v: rd('V'), b: rd('TB'), ls: rd('LS'), fu: rd('F') }; CA.set(j, o); return o; }
const cut = (o, a, z) => ({ o: o.o.subarray(a, z), h: o.h.subarray(a, z), l: o.l.subarray(a, z), c: o.c.subarray(a, z), v: o.v.subarray(a, z), b: o.b.subarray(a, z) });
const XP = new Map(JSON.parse(fs.readFileSync(`${D}/par/x.json`)).map(x => [x[0] + '|' + x[1], x[2]])); let dx = 0, nx = 0, badX = 0, dr = 0, nr = 0, dR = 0, badR = 0; const TR = [];
for (const [t, j, s, R, t1, hour, R0, mi, rk] of P.trades) {
  const set = P.sets[t], F = set.map(q => { const o = coin(q), FU = []; for (let g = t - 71; g <= t + 1; g++) if (o.fu[g]) FU.push([g, o.fu[g]]); return B.coinFeat(cut(o, t - 719, t + 1), 719, k => o.ls[t - k], FU, t); }); B.relative(F);
  const sc = B.pct(F.map(f => B.score(MO[mi][s > 0 ? 'L' : 'S'], Float64Array.from(new Float32Array(f.X))))), me = set.indexOf(j); nr++; if (Math.abs(sc[me] - rk) > 1e-6) { dr++; }
  const xp = XP.get(t + '|' + j); if (xp) { for (let k = 0; k < 36; k++) { const a = F[me].X[k], b = xp[k] == null ? NaN : xp[k]; nx++; if (Number.isNaN(a) !== Number.isNaN(b) || Math.abs(a - b) > 2e-3 * Math.max(1, Math.abs(b))) { badX++; if (badX < 9) console.log('ознака', B.NM[k], a, b); } } }
  const z = Math.min(t + 1 + 200, P.last[j] + 1), a = t + 1, H = cut(coin(j), a, z), d = B.dist(F[me].X[8]), cf = coin(j).fu, fund = (i0, i) => { let q = 0; for (let g = a + i0; g <= a + i; g++) q += cf[g] || 0; return q; }, q = B.sim(H, 0, s, d, fund); if (Math.abs(q.R - R) > 2e-3 || q.i + a !== t1) { badR++; if (badR < 9) console.log('угода', t, j, s, q, R, t1 - a); }
  const mv = i => P.mc[a + i], all = set.map(x => cut(coin(x), a, a + 73)).filter(h => h.o[0] > 0), tr = { i0: 0, i1: q.i, sg: s, d, p: H.o[0], x: q.x, R: q.R, how: q.how, late: s * F[me].X[3] };
  TR.push({ t, s, R: q.R, how: q.how, a: B.autopsy(tr, H, all, mv, fund, hour) }); if (CA.size > 500) CA.clear(); }
console.log(`ознак звірено ${nx}, розбіжностей ${badX}; місць ${nr}, розбіжностей ${dr}; угод ${TR.length}, розбіжностей ${badR}`);
const all = B.digest(TR), yr = {}; for (const [k, f] of [['L', x => x.s > 0], ['S', x => x.s < 0]]) yr[k] = B.digest(TR.filter(f)); console.log(JSON.stringify(all, null, 1)); fs.writeFileSync(`${D}/par/tr.json`, JSON.stringify(TR)); fs.writeFileSync(`${D}/par/norm.json`, JSON.stringify({ from: '2023-01', to: '2026-12', all, ...yr }));
