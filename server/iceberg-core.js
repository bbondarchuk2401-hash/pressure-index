// Детектор «айсбергів» / поповнення заявок (ідея — Flowdepth, код власний).
// Вхід: угоди Binance Perp (aggTrade) і верхні 5 рівнів стакану кожні 100 мс (depth5@100ms).
// Логіка: агресивні угоди раз за разом б'ють у видиму заявку на рівні, заявка відновлюється, а ціна крізь рівень не йде.
// Продавці б'ють у бід, бід тримається → «айсберг на купівлю»; покупці б'ють в аск, аск тримається → «айсберг на продаж».
// Облік на рівні між двома кадрами стакану: поповнення = видимо_зараз + виконано − видимо_до (≥0); скасування = очікувано − видимо_зараз, де очікувано = видимо_до − виконано.
// Це ознака пасивного поглинання, а не доказ справжнього айсберга: те саме дають кілька звичайних заявок або маркет-мейкер.
// Файл без import/export — той самий код ганяється в браузері для перевірки і на сервері (через iceberg.mjs).
function createIcebergDetector(onEvent, opt) {
  const O = Object.assign({ idleMs: 5000, maxMs: 30000, lagMs: 250, minCycles: 3, minRatio: 2.5, minRefill: 0.5, maxAdverse: 1, minScore: 70, winMs: 60000 }, opt || {});
  const C = {}; // coin -> стан
  const st = c => C[c] || (C[c] = { trades: [], frames: [], prev: null, ep: new Map(), sizes: [], touch: [], tick: null });
  const q75 = a => { if (!a.length) return 0; const s = a.slice().sort((x, y) => x - y); return s[Math.floor(s.length * 0.75)]; };
  const med = a => { if (!a.length) return 0; const s = a.slice().sort((x, y) => x - y); return s[s.length >> 1]; };

  // угода: p ціна, q к-сть, T час біржі, sellAggr — продавець був агресором (m=true у Binance)
  function trade(c, p, q, T, sellAggr) {
    const S = st(c); S.trades.push({ p, q, T, s: sellAggr ? 'b' : 'a' });
    S.sizes.push([T, q]); const cut = T - O.winMs; while (S.sizes.length && S.sizes[0][0] < cut) S.sizes.shift();
  }
  // кадр стакану: b, a — [[ціна, к-сть]…] від найкращої; T час біржі. Обробляємо із затримкою lagMs, щоб угоди з іншого потоку встигли прийти.
  function frame(c, b, a, T) { const S = st(c); S.frames.push({ b, a, T, rx: Date.now() }); }
  function pump(now) {
    now = now || Date.now();
    for (const c in C) {
      const S = C[c];
      while (S.frames.length && now - S.frames[0].rx >= O.lagMs) step(c, S, S.frames.shift());
      for (const [k, e] of S.ep) if (now - e.rxLast > O.idleMs + O.lagMs + 500) close(c, S, k, e, 'тиша');
    }
  }
  function step(c, S, f) {
    const bm = new Map(f.b), am = new Map(f.a), bb = f.b.length ? f.b[0][0] : null, ba = f.a.length ? f.a[0][0] : null;
    if (bb == null || ba == null) return;
    // крок ціни — найменша різниця сусідніх рівнів, що траплялась
    for (const L of [f.b, f.a]) for (let i = 1; i < L.length; i++) { const d = Math.abs(L[i][0] - L[i - 1][0]); if (d > 0 && (S.tick == null || d < S.tick)) S.tick = +d.toPrecision(6); }
    S.touch.push([f.T, (f.b[0][1] + f.a[0][1]) / 2]); const cut = f.T - O.winMs; while (S.touch.length && S.touch[0][0] < cut) S.touch.shift();
    // угоди між попереднім кадром і цим
    const ex = { b: new Map(), a: new Map() };
    let i = 0; for (; i < S.trades.length && S.trades[i].T <= f.T; i++) { const t = S.trades[i]; const m = ex[t.s]; m.set(t.p, (m.get(t.p) || 0) + t.q); }
    S.trades.splice(0, i);
    const P = S.prev; S.prev = { bm, am, bb, ba, T: f.T };
    if (!P) return;
    // поріг відкриття епізоду: max(p75 розміру угоди, 25% медіанної глибини на найкращій ціні) за 60 с; перераховуємо раз на секунду
    if (!S.thrT || f.T - S.thrT > 1000) { S.thrT = f.T; S.thr = Math.max(q75(S.sizes.map(x => x[1])), 0.25 * med(S.touch.map(x => x[1]))); }
    const thr = S.thr;
    for (const side of ['b', 'a']) {
      const prevM = side === 'b' ? P.bm : P.am, curM = side === 'b' ? bm : am;
      const lo = side === 'b' ? f.b[f.b.length - 1][0] : f.a[0][0], hi = side === 'b' ? f.b[0][0] : f.a[f.a.length - 1][0];
      for (const [p, xq] of ex[side]) {
        if (!prevM.has(p)) continue; // рівень не був видимий — не рахуємо
        const vis0 = prevM.get(p), expd = Math.max(vis0 - xq, 0);
        const inView = p >= lo && p <= hi, cur = curM.get(p) || 0;
        const k = side + p; let e = S.ep.get(k);
        if (!e) { if (xq < thr) continue; e = { side, p, t0: P.T, tl: f.T, rxLast: Date.now(), exec: 0, refill: 0, cycles: 0, peak: vis0, adverse: 0, cancel: 0, frames: 0 }; S.ep.set(k, e); }
        e.exec += xq; e.frames++; e.tl = f.T; e.rxLast = Date.now(); e.peak = Math.max(e.peak, vis0, cur);
        // поповнення = видимо_зараз + виконано − видимо_до; якщо рівень зник з вікна — хоча б те, що виконали понад видиме (поповнили всередині кадру)
        const r = inView ? Math.max(cur + xq - vis0, 0) : Math.max(xq - vis0, 0);
        if (r > 0) { e.refill += r; e.cycles++; }
        if (inView && cur < expd) e.cancel += expd - cur;
      }
    }
    // перевірка «ціна пройшла крізь рівень» і завершення епізодів
    for (const [k, e] of S.ep) {
      const t = S.tick || 0;
      const adv = e.side === 'b' ? (bb < e.p ? Math.round((e.p - bb) / (t || 1)) : 0) : (ba > e.p ? Math.round((ba - e.p) / (t || 1)) : 0);
      e.adverse = Math.max(e.adverse, adv);
      if (e.adverse > O.maxAdverse) close(c, S, k, e, 'пробили');
      else if (f.T - e.t0 > O.maxMs) close(c, S, k, e, 'ліміт часу');
      else if (f.T - e.tl > O.idleMs) close(c, S, k, e, 'тиша');
    }
  }
  function close(c, S, k, e, why) {
    S.ep.delete(k);
    const ratio = e.exec / (e.peak || 1e-12), rr = e.refill / (e.exec || 1e-12);
    const score = Math.max(0, Math.min(100, Math.round(
      22 * Math.min(1, ratio / 5) + 18 * Math.min(1, rr) + 18 * Math.min(1, e.cycles / 8) + 15 * (e.adverse === 0 ? 1 : 0.5) +
      12 * Math.min(1, (e.tl - e.t0) / 10000) + 10 * Math.min(1, e.frames / 10) + 5 * (why === 'пробили' ? 0 : 1) - 20 * Math.min(1, e.cancel / (e.exec || 1)))));
    const pass = why !== 'пробили' && e.cycles >= O.minCycles && ratio >= O.minRatio && rr >= O.minRefill && e.adverse <= O.maxAdverse && score >= O.minScore;
    if (O.onClose) O.onClose({ c, why, cyc: e.cycles, ratio: +ratio.toFixed(2), rr: +rr.toFixed(2), adv: e.adverse, score, pass, usd: Math.round(e.exec * e.p) }); // для діагностики
    if (!pass) return;
    onEvent({ c, s: e.side === 'b' ? 'buy' : 'sell', p: e.p, t0: e.t0, t1: e.tl, q: +e.exec.toPrecision(6), usd: Math.round(e.exec * e.p),
      peak: +e.peak.toPrecision(6), hid: +Math.max(e.exec - e.peak, 0).toPrecision(6), cyc: e.cycles, ratio: +ratio.toFixed(2), rr: +rr.toFixed(2), adv: e.adverse, score, why });
  }
  return { trade, frame, pump, state: C };
}
if (typeof module !== 'undefined') module.exports = { createIcebergDetector };
