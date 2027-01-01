// ПОСЕКУНДНИЙ ЗАПИС BTC, ETH, SOL (30.12.2026, Богдан: «Так записуй»). Питання: що в ударі перше — ринковий ордер чи відступ лімітних заявок.
// Стакан Binance ф'ючерсів — diff-потік 100 мс із часом біржі T; угоди — із часом біржі. Кожну зміну рівня ділимо на з'їдене і решту:
//   зміна рівня + з'їдено угодами на цій ціні за той самий проміжок = чистий прихід (≥ 0 — додали) або чисте зняття (< 0 — зняли). Додали й зняли той самий рівень
//   в одному проміжку 100 мс взаємно гасяться, тому «додали» і «зняли» — нижні межі.
// 31.12.2026 (Богдан: «поправляй, але щоб усе працювало»): у гарячі хвилини угоди доходять із запізненням. Тепер оновлення стакана чекає, доки прийде угода Binance з ПІЗНІШИМ часом
//   (потік угод монети впорядкований, тож усі попередні вже тут) або дозавантаження пропуску; не довше MAXW (з 01.01.2027 — 7 хв: 31.12 о 03:00 угоди спізнювались на 300+ с; рядок хвилини пишеться приблизно через 7 хв 10 с). Дозавантажені угоди теж враховуємо. Що таки спізнилось — у колонці 20, такі секунди в аналіз не брати.
// sec-ДАТА.jsonl — рядок на монету за хвилину, колонки по 60 секунд:
//   [t хвилини, монета, база ціни, mid (відхилення від бази, 1e-7), спред (1e-7), біди ±0,02 %, аски ±0,02 %, біди ±0,1 %, аски ±0,1 %,
//    бід: додали, зняли, з'їли; аск: додали, зняли, з'їли (у ±0,1 %), [купили по майданчиках bp yp op bs os cb], [продали …], [остання ціна майданчика, відхилення від бази 1e-7, null — угод не було], оновлень стакана, розривів, спізнілі угоди bp тис. $, або −1: угод не дочекались за MAXW (з 31.12.2026)]
//   суми — тис. $. mid = null — оновлень стакана в цю секунду не було. Рядки з однаковим [t, монета] (перезапуск) — різні частини хвилини: суми додавати, mid брати непорожній.
// burst-ДАТА.jsonl — те саме через кожне оновлення (≈ 100 мс) навколо удару (|хід за 10 с| ≥ 3 медіани |ходу за 60 с| за добу; від −30 до +10 с) і навколо випадкових моментів (для порівняння):
//   [t, монета, 1 удар угору | −1 униз | 0 випадковий момент, медіана 60-с ходу 1e-7, база ціни, [мс від t], [найкращий бід 1e-7], [найкращий аск], біди ±0,02, аски ±0,02, біди ±0,1, аски ±0,1,
//    бід: додали, зняли, з'їли; аск: додали, зняли, з'їли; купили bp, продали bp, купили решта, продали решта]
export const DELAY = 3000, MAXW = 420e3, VEN = ['bp', 'yp', 'op', 'bs', 'os', 'cb'], BACK = 30, FWD = 10, CTRL = 40 / 86400;
const Z = n => Array(n).fill(0), k3 = x => x ? +(x / 1e3).toPrecision(3) : 0, med = a => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
export function startSec({ COINS, out, state = {}, rnd = Math.random, maxDay = 200 }) {
  const X = {}, S = { rows: 0, bursts: 0, ctrl: 0, gaps: 0, late: 0, eaten: 0, unmatched: 0, lastT: 0, waitMax: 0 };
  for (const c of COINS) X[c] = { c, q: [], tr: new Map(), ot: new Map(), k0: 0, wm: 0, held: 0, ring: [], min: new Map(), hist: (state[c] || []).slice(-1441), sm: new Map(), pend: [], trig: 0, sec: 0, mid: 0, T: 0, u: 0, day: '', n: 0, done: 0 };
  for (const x of Object.values(X)) setU(x);
  function setU(x) { const h = x.hist, d = []; for (let i = 1; i < h.length; i++) if (h[i][0] - h[i - 1][0] === 60) d.push(Math.abs(Math.log(h[i][1] / h[i - 1][1]))); x.u = d.length >= 30 ? med(d) : 0; }
  function minute(x, T) { const t = Math.floor(T / 6e4) * 6e4; if (t <= x.done) return null; let m = x.min.get(t); if (!m) x.min.set(t, m = { t, mid: Array(60).fill(null), sp: Z(60), d: [Z(60), Z(60), Z(60), Z(60)], f: [0, 1, 2, 3, 4, 5].map(() => Z(60)), vb: VEN.map(() => Z(60)), vs: VEN.map(() => Z(60)), px: VEN.map(() => Array(60).fill(null)), nd: Z(60), g: Z(60), lt: Z(60), to: Z(60) }); return m; }
  const put = (M, T, r) => { const k = Math.floor(T / 100), a = M.get(k); if (a) a.push(r); else M.set(k, [r]); };
  function onTrade(c, v, T, price, usd, sell, bf) {
    const x = X[c]; if (!x) return; const m = minute(x, T), i = VEN.indexOf(v), s = Math.floor(T / 1e3) % 60;
    if (m) { m[sell ? 'vs' : 'vb'][i][s] += usd; if (!bf || m.px[i][s] == null) m.px[i][s] = price; }
    if (v === 'bp') { if (!bf && T > x.wm) x.wm = T; if (T <= x.T) { S.late++; if (m) m.lt[s] += usd; } else put(x.tr, T, [T, price, usd, sell]); } // T ≤ x.T — стакан цього моменту вже пораховано
    else if (T > x.T) put(x.ot, T, [T, usd, sell]); else S.lateOt = (S.lateOt || 0) + 1;
  }
  const hold = (c, d) => { if (X[c]) X[c].held = Math.max(0, X[c].held + d); }; // дозавантаження пропуску угод Binance: +1 на початку, −1 наприкінці
  function take(M, k0, T) { const o = [], k1 = Math.floor(T / 100); for (let k = k0; k <= k1; k++) { const a = M.get(k); if (!a) continue; if (k < k1) { for (const r of a) o.push(r); M.delete(k); } else { const keep = []; for (const r of a) (r[0] > T ? keep : o).push(r); if (keep.length) M.set(k, keep); else M.delete(k); } } return o; }
  // перед застосуванням оновлення: які рівні в ±0,1 % змінились і на скільки $
  function pre(c, B, e) { const x = X[c]; if (!x || !x.mid) return []; const lo = x.mid * 0.999, hi = x.mid * 1.001, o = [];
    for (const [s, L, M] of [[0, e.b, B.bids], [1, e.a, B.asks]]) for (const [p, q] of L) { const P = +p; if (P < lo || P > hi) continue; const d = (+q - (M.get(P) || 0)) * P; if (d) o.push(s, P, d); } return Float64Array.from(o); } // трійками: бік, ціна, зміна $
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
    let n = x.nb && near(x); if (!n) { rebuild(x, B); n = x.nb && near(x); } if (!n) return; x.mid = n.mid; if (gap) S.gaps++; x.q.push([e.T || e.E, ch, n, gap ? 1 : 0]); if (!x.k0) { x.k0 = Math.floor((e.T || e.E) / 100); for (const M of [x.tr, x.ot]) for (const k of M.keys()) if (k < x.k0) M.delete(k); } }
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
  function tail(x) { // на кожній новій секунді: сплески, у яких настав кінець вікна, і обрізання кільця
    if (x.pend.length) x.pend = x.pend.filter(([at, kind]) => { if (x.sec < at + FWD) return true; dump(x, at, kind); return false; });
    const cut = (x.sec - BACK - FWD - 15) * 1e3; let j = 0; while (j < x.ring.length && x.ring[j][0] < cut) j++; if (j > 50) x.ring.splice(0, j);
  }
  function run(now) {
    for (const x of Object.values(X)) {
      if (!x.q.length && x.tr.size + x.ot.size > 9000) { const old = Math.floor((now - MAXW - 6e4) / 100); for (const M of [x.tr, x.ot]) for (const k of M.keys()) if (k < old) M.delete(k); } // стакана довго немає — не накопичуємо угоди в пам'яті
      let k = 0; while (k < x.q.length) { const T = x.q[k][0], w = now - T; if (w < DELAY || (w < MAXW && (x.held || x.wm <= T))) break; if (w > S.waitMax) S.waitMax = w; if (x.held || x.wm <= T) x.q[k][4] = 1; k++; } // [4] — угод не дочекались
      for (const [T, ch, n, gap, tmo] of x.q.splice(0, k)) {
        const lvl = new Map(), f = [0, 0, 0, 0, 0, 0], z = [0, 0, 0, 0];
        for (const r of take(x.tr, x.k0, T)) { const s = r[3] ? 0 : 1, key = s + '|' + r[1]; lvl.set(key, (lvl.get(key) || 0) + r[2]); f[s ? 5 : 2] += r[2]; z[s ? 0 : 1] += r[2]; }
        for (const r of take(x.ot, x.k0, T)) z[r[2] ? 3 : 2] += r[1]; x.k0 = Math.floor(T / 100);
        S.eaten += f[2] + f[5];
        if (!ch) lvl.clear(); for (let i = 0; ch && i < ch.length; i += 3) { const s = ch[i], P = ch[i + 1], d = ch[i + 2], key = s + '|' + P, net = d + (lvl.get(key) || 0); lvl.delete(key); if (net >= 0) f[s * 3] += net; else f[s * 3 + 1] -= net; }
        for (const [key, u] of lvl) { f[key[0] === '0' ? 0 : 3] += u; S.unmatched += u; } // з'їли, а рівень не змінився — отже, долили (або угода на межі проміжку)
        const s = Math.floor(T / 1e3); if (x.sec && s > x.sec) second(x, x.sec); if (s > x.sec) { x.sec = s; tail(x); } x.sm.set(s, n.mid); x.T = T; S.lastT = T;
        const m = minute(x, T), i = s % 60; if (m) { m.mid[i] = n.mid; m.sp[i] = n.ba - n.bb; for (let j = 0; j < 4; j++) m.d[j][i] = n.r[j]; for (let j = 0; j < 6; j++) m.f[j][i] += f[j]; m.nd[i]++; m.g[i] += gap; if (tmo) { m.to[i] = 1; S.timeout = (S.timeout || 0) + 1; } }
        x.ring.push([T, n.bb, n.ba, ...n.r, ...f, ...z]);
      }
      for (const t of [...x.min.keys()]) if (now > t + 6e4 + MAXW + 1e4 && (!x.held || now > t + 9e5)) close(x, t); // чекаємо спізнілі й дозавантажені угоди
    }
  }
  function close(x, t) {
    const m = x.min.get(t); x.min.delete(t); x.done = Math.max(x.done, t); const base = m.mid.find(p => p) || m.px.flat().find(p => p); if (!base) return;
    const rel = p => p == null ? null : Math.round((p / base - 1) * 1e7), K = a => a.map(k3), last = m.nd.reduce((a, v, i) => v ? i : a, -1);
    out.sec.push([t, x.c, base, m.mid.map(rel), m.sp.map(p => Math.round(p / base * 1e7)), ...m.d.map(K), ...m.f.map(K), m.vb.map(K), m.vs.map(K), m.px.map(a => a.map(rel)), m.nd, m.g, m.lt.map((v, i) => v ? k3(v) : m.to[i] ? -1 : 0)]); S.rows++;
  }
  return { onTrade, hold, pre, post, reset, run, end() { run(Date.now() + MAXW + DELAY); for (const x of Object.values(X)) for (const t of [...x.min.keys()]) close(x, t); }, state: () => Object.fromEntries(Object.values(X).map(x => [x.c, x.hist])), stat: () => ({ ...S, waitMax: Math.round(S.waitMax / 1e3), queue: Object.values(X).map(x => x.q.length), held: Object.values(X).map(x => x.held), eaten: Math.round(S.eaten / 1e6), unmatched: +(100 * S.unmatched / (S.eaten || 1)).toFixed(1), u: Object.fromEntries(Object.values(X).map(x => [x.c, Math.round(x.u * 1e7)])) }) };
}
