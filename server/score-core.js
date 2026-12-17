// Бальна картка «Сетап · бали» — три схеми в одному коді (17.12.2026, Богдан: «роби краще від нас і від них в одне»).
// Файл без import/export: той самий код рахує на сторінці (наживо) і на сервері (щогодинний журнал scores.mjs).
//
//  v1  «стара наша» (15.12): тиск — повний індекс (стакан, дельти спот/перп, фандинг, ліквідації, OI);
//      полиці — баланс найсильнішої бід- і аск-полиці: round(4·(B−A)/(B+A)).
//  mtp «як у Liga P3 / Liquidar» — НАША РЕКОНСТРУКЦІЯ з їхніх карток, формул вони не публікують:
//      тиск лише по споту (≥60 → +1, ≥65 → +2); полиця — лише сильніший бік, бал за к-стю бірж, де вона стоїть (3/3 → ±4).
//  v2  «нова, основна»: тиск лише по споту (їхня ідея «вірити споту»), пороги наші (≥60 / ≥70);
//      полиці — наш баланс бід проти аска, але вага полиці множиться на підтвердження біржами (0,5 + 0,5·частка бірж);
//      стіни лише живі (стоять ≥ 10 хв зараз).
//  Спільне для всіх: стакани ±2, алерт-радар ±1, вето «А», пороги ярлика (|S| ≥ 7 дисбаланс, ≥ 4 перекіс).
//  Ваги й пороги бектестом НЕ перевірені — для цього журнал server/scores.mjs.
//
// Вхід X: { px, shS (частка бідів спота ±1%, 0..1|null), cS:{sh,d}|null (CVD спота 1 год: частка купівель і дельта в монетах),
//           idx (повний індекс 0..100|null), sw:{walls,gone}, pw:{walls,gone}|null, nS, nP (к-сть спот/перп майданчиків) }
// Стіна: { s:'b'|'a', p, u ($), r (× медіани), age (хв), v (на скількох біржах кошик ≥ ×3 медіани цієї біржі; старі дані — без v) }
function scoreCore(X) {
  const clip = x => Math.max(-1, Math.min(1, x));
  const px = X.px, cS = X.cS && X.cS.sh != null ? X.cS : null;
  // спот-тиск: стакан спота ±1% (вага 60) + CVD спота за 1 год (40), шкали як у повному індексі
  const sb = X.shS != null ? clip((2 * X.shS - 1) * 5) : 0, sd = cS ? clip((2 * cS.sh - 1) * 9) : 0;
  const spi = X.shS == null && !cS ? null : 50 + 0.5 * (60 * sb + 40 * sd);
  const thr = (i, a, b) => i == null ? 0 : i >= b ? 2 : i >= a ? 1 : i <= 100 - b ? -2 : i <= 100 - a ? -1 : 0;

  // 1 стакани (усі схеми)
  let s1 = 0; if (X.shS != null) s1 += X.shS >= .55 ? 1 : X.shS <= .45 ? -1 : 0; if (cS) s1 += cS.sh >= .55 ? 1 : cS.sh <= .45 ? -1 : 0;
  // 2 алерт-радар (усі схеми): зникла за годину сильна стіна — бід −1, аск +1; нова сильна полиця ±1% (10–60 хв) — бід +1, аск −1
  const sw = X.sw || { walls: [], gone: [] }, pw = X.pw || { walls: [], gone: [] };
  const gone = [...(sw.gone || []), ...(pw.gone || [])];
  const nw = [...(sw.walls || []), ...(pw.walls || [])].filter(w => w.r >= 5 && w.age < 60 && w.age >= 10 && Math.abs(w.p / px - 1) <= .01);
  const rv = gone.reduce((a, g) => a + (g.s === 'b' ? -1 : 1), 0) + nw.reduce((a, w) => a + (w.s === 'b' ? 1 : -1), 0), s2 = Math.sign(rv);

  // полиці: найсильніша полиця кожного боку в межах 1% (≥ ×5, стоїть ≥ 10 хв); conf — множник підтвердження біржами
  const shelf = (walls, n, conf) => {
    const S = (walls || []).filter(w => w.r >= 5 && w.age >= 10), pick = side => {
      let best = null;
      for (const w of S) { if (side === 'b' ? w.p >= px : w.p <= px) continue; const d = Math.abs(w.p / px - 1); if (d > .01) continue;
        const vv = Math.min(w.v || 1, n || 1), k = conf ? .5 + .5 * vv / (n || 1) : 1, val = w.u * (1 - d / .01) * k;
        if (!best || val > best.val) best = { ...w, d, vv, val }; }
      return best; };
    const b = pick('b'), a = pick('a'), B = b ? b.val : 0, A = a ? a.val : 0;
    return { b, a, dom: B + A ? (B - A) / (B + A) : 0 };
  };
  const nS = X.nS || 1, nP = X.nP || 1;
  const SP1 = shelf(sw.walls, nS, false), PP1 = shelf(pw.walls, nP, false), SP2 = shelf(sw.walls, nS, true), PP2 = shelf(pw.walls, nP, true);
  // mtp: лише сильніший бік; спот — ±round(4·біржі/усього), перп — ±1
  const one = (sh, n, max) => { const w = sh.dom > 0 ? sh.b : sh.dom < 0 ? sh.a : null; if (!w) return 0; return Math.sign(sh.dom) * Math.max(1, Math.round(max * Math.min(w.vv, n) / n)); };

  const mk = (s3, s4, s5, SP, PP) => {
    const p = [s1, s2, s3, s4, s5], S = p.reduce((a, x) => a + x, 0), dir = S >= 4 ? 1 : S <= -4 ? -1 : 0;
    const aL = X.shS != null && X.shS >= .5 && !!cS && cS.sh > .5, aS = X.shS != null && X.shS <= .5 && !!cS && cS.sh < .5;
    return { S, p, dir, A: dir > 0 ? aL : dir < 0 ? aS : false, aL, aS, SP, PP, lab: Math.abs(S) >= 7 ? 'ДИСБАЛАНС' : dir ? 'ПЕРЕКІС' : 'РІВНОВАГА' };
  };
  const cl4 = x => Math.max(-4, Math.min(4, Math.round(4 * x)));
  return {
    spi, idx: X.idx, s1, s2, gone, nw,
    v1: mk(thr(X.idx, 60, 70), cl4(SP1.dom), Math.round(PP1.dom), SP1, PP1),
    mtp: mk(thr(spi, 60, 65), one(SP1, nS, 4), one(PP1, nP, 1), SP1, PP1),
    v2: mk(thr(spi, 60, 70), cl4(SP2.dom), Math.round(PP2.dom), SP2, PP2)
  };
}
if (typeof module !== 'undefined') module.exports = { scoreCore };
