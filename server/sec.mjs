// ПОСЕКУНДНИЙ ЗАПИС BTC, ETH, SOL (30.12.2026, Богдан: «Так записуй»). Питання: що в ударі перше — ринковий ордер чи відступ лімітних заявок.
// Стакан Binance ф'ючерсів — diff-потік 100 мс із часом біржі T; угоди — із часом біржі. Кожну зміну рівня ділимо на з'їдене і решту:
//   зміна рівня + з'їдено угодами на цій ціні за той самий проміжок = чистий прихід (≥ 0 — додали) або чисте зняття (< 0 — зняли). Додали й зняли той самий рівень
//   в одному проміжку 100 мс взаємно гасяться, тому «додали» і «зняли» — нижні межі. Рахуємо із запізненням DELAY, щоб угоди встигли дійти.
// sec-ДАТА.jsonl — рядок на монету за хвилину, колонки по 60 секунд:
//   [t хвилини, монета, база ціни, mid (відхилення від бази, 1e-7), спред (1e-7), біди ±0,02 %, аски ±0,02 %, біди ±0,1 %, аски ±0,1 %,
//    бід: додали, зняли, з'їли; аск: додали, зняли, з'їли (у ±0,1 %), [купили по майданчиках bp yp op bs os cb], [продали …], [остання ціна майданчика, відхилення від бази 1e-7, null — угод не було], оновлень стакана, розривів]
//   суми — тис. $. mid = null — оновлень стакана в цю секунду не було. Рядки з однаковим [t, монета] (перезапуск) — різні частини хвилини: суми додавати, mid брати непорожній.
// burst-ДАТА.jsonl — те саме через кожне оновлення (≈ 100 мс) навколо удару (|хід за 10 с| ≥ 3 медіани |ходу за 60 с| за добу; від −30 до +10 с) і навколо випадкових моментів (для порівняння):
//   [t, монета, 1 удар угору | −1 униз | 0 випадковий момент, медіана 60-с ходу 1e-7, база ціни, [мс від t], [найкращий бід 1e-7], [найкращий аск], біди ±0,02, аски ±0,02, біди ±0,1, аски ±0,1,
//    бід: додали, зняли, з'їли; аск: додали, зняли, з'їли; купили bp, продали bp, купили решта, продали решта]
export const DELAY = 3000, VEN = ['bp', 'yp', 'op', 'bs', 'os', 'cb'], BACK = 30, FWD = 10, CTRL = 40 / 86400;
const Z = n => Array(n).fill(0), k3 = x => x ? +(x / 1e3).toPrecision(3) : 0, med = a => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
export function startSec({ COINS, out, state = {}, rnd = Math.random, maxDay = 200 }) {
  const X = {}, S = { rows: 0, bursts: 0, ctrl: 0, gaps: 0, late: 0, eaten: 0, unmatched: 0, lastT: 0 };
  for (const c of COINS) X[c] = { c, q: [], tr: [], ot: [], ring: [], min: new Map(), hist: (state[c] || []).slice(-1441), sm: new Map(), pend: [], trig: 0, sec: 0, mid: 0, T: 0, u: 0, day: '', n: 0, done: 0 };
  for (const x of Object.values(X)) setU(x);
  function setU(x) { const h = x.hist, d = []; for (let i = 1; i < h.length; i++) if (h[i][0] - h[i - 1][0] === 60) d.push(Math.abs(Math.log(h[i][1] / h[i - 1][1]))); x.u = d.length >= 30 ? med(d) : 0; }
  function minute(x, T) { const t = Math.floor(T / 6e4) * 6e4; if (t <= x.done) return null; let m = x.min.get(t); if (!m) x.min.set(t, m = { t, mid: Array(60).fill(null), sp: Z(60), d: [Z(60), Z(60), Z(60), Z(60)], f: [0, 1, 2, 3, 4, 5].map(() => Z(60)), vb: VEN.map(() => Z(60)), vs: VEN.map(() => Z(60)), px: VEN.map(() => Array(60).fill(null)), nd: Z(60), g: Z(60) }); return m; }
  function onTrade(c, v, T, price, usd, sell) {
    const x = X[c]; if (!x) return; const m = minute(x, T), i = VEN.indexOf(v), s = Math.floor(T / 1e3) % 60;
    if (!m) { S.late++; return; }
    m[sell ? 'vs' : 'vb'][i][s] += usd; m.px[i][s] = price;
    if (T <= x.T) S.late++; // стакан цього моменту вже пораховано
    if (v === 'bp') x.tr.push([T, price, usd, sell]); else x.ot.push([T, usd, sell]);
  }
  // перед застосуванням оновлення: які рівні в ±0,1 % змінились і на скільки $
  function pre(c, B, e) { const x = X[c]; if (!x || !x.mid) return []; const lo = x.mid * 0.999, hi = x.mid * 1.001, o = [];
    for (const [s, L, M] of [[0, e.b, B.bids], [1, e.a, B.asks]]) for (const [p, q] of L) { const P = +p; if (P < lo || P > hi) continue; const d = (+q - (M.get(P) || 0)) * P; if (d) o.push([s, P, d]); } return o; }
  // найближча частина стакана (±0,3 %) окремо: повний стакан BTC має ≈ 17 000 рівнів, перебирати його 10 разів на секунду дорого
  function rebuild(x, B) { let bb = 0, ba = Infinity; for (const p of B.bids.keys()) if (p > bb) bb = p; for (const p of B.asks.keys()) if (p < ba) ba = p; x.nb = null; if (!(bb > 0) || !isFinite(ba)) return;
    const m = (bb + ba) / 2, lo = m * 0.997, hi = m * 1.003; x.lo = lo; x.hi = hi; x.ctr = m; x.nb = new Map(); x.na = new Map(); for (const [p, q] of B.bids) if (p >= lo) x.nb.set(p, q); for (const [p, q] of B.asks) if (p <= hi) x.na.set(p, q); }
  function near(x) {
    let bb = 0, ba = Infinity; for (const p of x.nb.keys()) if (p > bb) bb = p; for (const p of x.na.keys()) if (p < ba) ba = p;
    if (!(bb > 0) || !isFinite(ba) || bb >= ba) return null; const mid = (bb + ba) / 2, r = [0, 0, 0, 0];
    for (const [p, q] of x.nb) if (p >= mid * 0.999) { r[2] += p * q; if (p >= mid * 0.9998) r[0] += p * q; } for (const [p, q] of x.na) if (p <= mid * 1.001) { r[3] += p * q; if (p <= mid * 1.0002) r[1] += p * q; }
    return { bb, ba, mid, r }; }
  function post(c, B, e, ch, gap) {
    const x = X[c]; if (!x) return;
    if (!x.nb) { rebuild(x, B); ch = null; gap = 1; } // після знімка зміни рівнів невідомі: лише стан
    else if (Math.abs(x.mid / x.ctr - 1) > 0.0015) rebuild(x, B);
    else for (const [L, M] of [[e.b, x.nb], [e.a, x.na]]) for (const [p, q] of L) { const P = +p; if (P < x.lo || P > x.hi) continue; if (+q) M.set(P, +q); else M.delete(P); }
    let n = x.nb && near(x); if (!n) { rebuild(x, B); n = x.nb && near(x); } if (!n) return; x.mid = n.mid; if (gap) S.gaps++; x.q.push([e.T || e.E, ch, n, gap ? 1 : 0]); }
  const reset = c => { if (X[c]) X[c].nb = null; }; // стакан перезавантажено знімком
  function second(x, s) { // секунда s закрита
    const m = x.sm.get(s); if (m == null) return;
    if (s % 60 === 59) { x.hist.push([s, m]); if (x.hist.length > 1441) x.hist.shift(); setU(x); }
    const d = new Date(s * 1e3).toISOString().slice(0, 10); if (d !== x.day) { x.day = d; x.n = 0; }
    const p = x.sm.get(s - 10); if (p && x.u && s - x.trig >= 30 && Math.abs(Math.log(m / p)) >= 3 * x.u && x.n < maxDay) { x.trig = s; x.n++; x.pend.push([s, m > p ? 1 : -1]); }
    if (rnd() < CTRL) x.pend.push([s, 0]);
    for (const k of x.sm.keys()) if (k < s - 70) x.sm.delete(k); else break;
  }
  function dump(x, at, kind) {
    const t0 = (at - BACK) * 1e3, R = x.ring.filter(r => r[0] >= t0 && r[0] < (at + FWD) * 1e3); if (R.length < 50) return;
    const base = R[0][1], rel = p => Math.round((p / base - 1) * 1e7), col = i => R.map(r => k3(r[i]));
    out.burst.push([t0, x.c, kind, Math.round(x.u * 1e7), base, R.map(r => r[0] - t0), R.map(r => rel(r[1])), R.map(r => rel(r[2])), ...[3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16].map(col)]); if (kind) S.bursts++; else S.ctrl++;
  }
  function run(now) {
    for (const x of Object.values(X)) {
      let k = 0; while (k < x.q.length && x.q[k][0] <= now - DELAY) k++;
      for (const [T, ch, n, gap] of x.q.splice(0, k)) {
        const lvl = new Map(), f = [0, 0, 0, 0, 0, 0], z = [0, 0, 0, 0], keep = [], ko = [];
        for (const r of x.tr) { if (r[0] > T) { keep.push(r); continue; } const s = r[3] ? 0 : 1, key = s + '|' + r[1]; lvl.set(key, (lvl.get(key) || 0) + r[2]); f[s ? 5 : 2] += r[2]; z[s ? 0 : 1] += r[2]; } x.tr = keep;
        for (const r of x.ot) { if (r[0] > T) ko.push(r); else z[r[2] ? 3 : 2] += r[1]; } x.ot = ko;
        S.eaten += f[2] + f[5];
        if (!ch) lvl.clear(); for (const [s, P, d] of ch || []) { const key = s + '|' + P, net = d + (lvl.get(key) || 0); lvl.delete(key); if (net >= 0) f[s * 3] += net; else f[s * 3 + 1] -= net; }
        for (const [key, u] of lvl) { f[key[0] === '0' ? 0 : 3] += u; S.unmatched += u; } // з'їли, а рівень не змінився — отже, долили (або угода на межі проміжку)
        const s = Math.floor(T / 1e3); if (x.sec && s > x.sec) second(x, x.sec); if (s > x.sec) x.sec = s; x.sm.set(s, n.mid); x.T = T; S.lastT = T;
        const m = minute(x, T), i = s % 60; if (m) { m.mid[i] = n.mid; m.sp[i] = n.ba - n.bb; for (let j = 0; j < 4; j++) m.d[j][i] = n.r[j]; for (let j = 0; j < 6; j++) m.f[j][i] += f[j]; m.nd[i]++; m.g[i] += gap; }
        x.ring.push([T, n.bb, n.ba, ...n.r, ...f, ...z]);
      }
      const cut = x.T - (BACK + FWD + 15) * 1e3; let j = 0; while (j < x.ring.length && x.ring[j][0] < cut) j++; if (j > 50) x.ring.splice(0, j);
      if (x.pend.length) x.pend = x.pend.filter(([at, kind]) => { if (x.sec < at + FWD) return true; dump(x, at, kind); return false; });
      for (const t of [...x.min.keys()]) if (now > t + 6e4 + DELAY + 7e3) close(x, t);
    }
  }
  function close(x, t) {
    const m = x.min.get(t); x.min.delete(t); x.done = Math.max(x.done, t); const base = m.mid.find(p => p) || m.px.flat().find(p => p); if (!base) return;
    const rel = p => p == null ? null : Math.round((p / base - 1) * 1e7), K = a => a.map(k3), last = m.nd.reduce((a, v, i) => v ? i : a, -1);
    out.sec.push([t, x.c, base, m.mid.map(rel), m.sp.map(p => Math.round(p / base * 1e7)), ...m.d.map(K), ...m.f.map(K), m.vb.map(K), m.vs.map(K), m.px.map(a => a.map(rel)), m.nd, m.g]); S.rows++;
  }
  return { onTrade, pre, post, reset, run, end() { run(Date.now() + DELAY); for (const x of Object.values(X)) for (const t of [...x.min.keys()]) close(x, t); }, state: () => Object.fromEntries(Object.values(X).map(x => [x.c, x.hist])), stat: () => ({ ...S, eaten: Math.round(S.eaten / 1e6), unmatched: +(100 * S.unmatched / (S.eaten || 1)).toFixed(1), u: Object.fromEntries(Object.values(X).map(x => [x.c, Math.round(x.u * 1e7)])) }) };
}
