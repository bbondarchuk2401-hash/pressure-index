// «Радар» — картка на кожну монету + тіньовий журнал аномалій стакану (17.12.2026, Богдан: «як у Mr. Trader Pro / Liquidar,
// особливо по кожній монеті окремо»). Оновлюється після кожного скану стін (≈5 хв).
//
// Картка: частка бідів у ±1 % і ±2 % від ціни (сума $ по біржах, чий стакан покриває смугу з обох боків) і окремо по кожній біржі;
// скільки бірж згодні з перекосом; CVD за 1 год (tape-proc → flow1h.json) окремо спот (Binance, OKX, Coinbase) і перп
// (Binance, OKX, Bybit); найближчі полиці покупця/продавця зі зведених стін (±5 %) і з живого стакану Binance Perp (lw).
//
// ПРАВИЛА АНОМАЛІЇ (записані 17.12 ДО будь-якої перевірки; не міняти заднім числом):
//   лонг — частка бідів ±1 % ≥ 65 %; шорт — ≤ 35 %.
//   «підтверджена» — CVD 1 год і на споті, і на перпі в той самий бік (частка купівель > 50 % для лонгу, < 50 % для шорту)
//                    і згодні ≥ 2/3 бірж (своя частка бідів > 50 % для лонгу / < 50 % для шорту); інакше «часткова».
//   «тонкий стакан» — біди + аски в ±1 % (усі біржі) < 300 000 $ — окрема група, незалежно від підтвердження.
//   Запис у журнал — не частіше 1 разу на 60 хв для тієї самої монети й боку.
//   Результат — свічки 1m Binance Perp від моменту запису: зміна до закриття через 1 год і 4 год, макс. у бік угоди / проти (за 4 год),
//   знак — у бік аномалії (+ = ціна пішла туди, куди «показував» стакан). Комісії не враховані.
// Файли: radar-journal.json (записи 60 днів), radar-YYYY-MM-DD.jsonl (знімок кожні ~5 хв по всіх монетах, для бектесту, 60 днів).
const SPOT = ['bs', 'os', 'cb'], PERP = ['bp', 'op', 'yp'];
const VN = { 'Binance Spot': 'Binance спот', 'Binance Perp': 'Binance перп', 'OKX Spot': 'OKX спот', 'OKX Perp': 'OKX перп', 'Bybit Perp': 'Bybit перп', 'Coinbase Spot': 'Coinbase' };
export const RADAR_RULES = { hi: 0.65, lo: 0.35, thinUsd: 3e5, agree: 2 / 3, gapMin: 60 };

export function startRadar({ LIST, F, log, J, readJ, writeJ, WALLS, fs }) {
  const R = RADAR_RULES;
  let CUR = { t: 0, coins: [] };
  const JR = readJ(F('radar-journal.json'), { since: Date.now(), rules: R, list: [] });
  const day = t => new Date(t).toISOString().slice(0, 10);
  const shr = (b, a) => (b + a > 0 ? b / (b + a) : null);
  const r4 = x => (x == null ? null : +x.toFixed(4));

  function card(c, X, FL, flFull) {
    const vb = X.vb || [];
    let B1 = 0, A1 = 0, B2 = 0, A2 = 0;
    const ven = vb.map(([k, b1, a1, b2, a2]) => { if (b1 != null) { B1 += b1; A1 += a1; } if (b2 != null) { B2 += b2; A2 += a2; } return { k: VN[k] || k, b1, a1, sh1: b1 != null ? r4(shr(b1, a1)) : null, sh2: b2 != null ? r4(shr(b2, a2)) : null }; });
    const sh1 = r4(shr(B1, A1)), sh2 = r4(shr(B2, A2));
    const side = sh1 == null ? null : sh1 >= R.hi ? 'L' : sh1 <= R.lo ? 'S' : null;
    const lean = sh1 == null ? null : sh1 >= 0.5 ? 'L' : 'S';
    const withB = ven.filter(v => v.sh1 != null), m = withB.length, n = withB.filter(v => (lean === 'L' ? v.sh1 > 0.5 : v.sh1 < 0.5)).length;
    const fsum = vs => { let b = 0, s = 0; for (const v of vs) { const x = FL && FL[v]; if (x) { b += x[0]; s += x[1]; } } return { b, s, sh: r4(shr(b, s)) }; };
    const cs = fsum(SPOT), cp = fsum(PERP);
    const dirOk = (f, sd) => f.sh != null && (sd === 'L' ? f.sh > 0.5 : f.sh < 0.5);
    const thin = B1 + A1 < R.thinUsd;
    let conf = null;
    if (side) conf = dirOk(cs, side) && dirOk(cp, side) && m > 0 && n / m >= R.agree - 1e-9 ? 'conf' : 'part';
    // полиці: зведені стіни (≥ ×5, інакше будь-яка ≥ ×3) — найближча з кожного боку; живі ф'ючерсні — найближча з кожного боку
    const mid = X.mid, W = X.walls || [];
    const near = (s) => { const L = W.filter(w => w.s === s && (s === 'a' ? w.p > mid : w.p < mid)); const strong = L.filter(w => w.r >= 5), P = strong.length ? strong : L; P.sort((x, y) => Math.abs(x.p - mid) - Math.abs(y.p - mid)); const w = P[0]; return w ? { p: w.p, u: w.u, r: w.r, age: w.age, d: +((w.p / mid - 1) * 100).toFixed(2) } : null; };
    const lnear = (s) => { const L = (X.lw || []).filter(w => w[0] === s && (s === 'a' ? w[1] > mid : w[1] < mid)).sort((x, y) => Math.abs(x[1] - mid) - Math.abs(y[1] - mid)); const w = L[0]; return w ? { p: w[1], u: w[2], age: Math.round(w[3] / 60), r: w[4], d: +((w[1] / mid - 1) * 100).toFixed(2) } : null; };
    return { c, mid, sh1, sh2, B1: Math.round(B1), A1: Math.round(A1), B2: Math.round(B2), A2: Math.round(A2), ven, n, m, lean, side, conf, thin,
      cvdS: { b: Math.round(cs.b), s: Math.round(cs.s), sh: cs.sh }, cvdP: { b: Math.round(cp.b), s: Math.round(cp.s), sh: cp.sh }, flFull,
      shelf: { a: near('a'), b: near('b') }, live: { a: lnear('a'), b: lnear('b') }, wt: X.t };
  }

  async function evaluate() {
    const now = Date.now();
    for (const e of JR.list) {
      if (e.done || now < e.t + 4 * 3600e3 + 120e3) continue;
      try {
        const k = await J(`https://fapi.binance.com/fapi/v1/klines?symbol=${e.c}USDT&interval=1m&startTime=${Math.floor(e.t / 60e3) * 60e3}&limit=241`);
        if (!k || k.length < 200) { e.err = 'мало свічок'; if (now > e.t + 6 * 3600e3) e.done = 1; continue; }
        const p0 = +k[0][1], sg = e.side === 'L' ? 1 : -1;
        let hi = -Infinity, lo = Infinity; for (const x of k) { hi = Math.max(hi, +x[2]); lo = Math.min(lo, +x[3]); }
        const ch = p => +((p / p0 - 1) * 100 * sg).toFixed(3);
        e.p0 = p0; e.r1 = ch(+k[Math.min(60, k.length) - 1][4]); e.r4 = ch(+k[k.length - 1][4]);
        e.mfe = sg > 0 ? ch(hi) : ch(lo); e.mae = sg > 0 ? ch(lo) : ch(hi); e.done = 1;
      } catch (er) { e.err = er.message; }
    }
    const cut = now - 60 * 864e5; JR.list = JR.list.filter(e => e.t >= cut);
    writeJ(F('radar-journal.json'), JR);
  }

  function summary() {
    const G = { conf: 'підтверджена', part: 'часткова', thin: 'тонкий стакан' }, out = [];
    for (const g of Object.keys(G)) for (const sd of ['L', 'S', '*']) {
      const L = JR.list.filter(e => e.done && e.r4 != null && (g === 'thin' ? e.thin : !e.thin && e.conf === g) && (sd === '*' || e.side === sd));
      if (sd !== '*' && !L.length) continue;
      const avg = k => (L.length ? +(L.reduce((a, e) => a + e[k], 0) / L.length).toFixed(3) : null);
      out.push({ g, name: G[g], side: sd, n: L.length, r1: avg('r1'), r4: avg('r4'), win4: L.length ? +(L.filter(e => e.r4 > 0).length / L.length).toFixed(3) : null, mfe: avg('mfe'), mae: avg('mae') });
    }
    return out;
  }

  let evBusy = false;
  return {
    update() {
      const t = Date.now();
      const fl = readJ(F('flow1h.json'), null), fresh = fl && t - fl.t < 120e3, flFull = !!(fresh && t - fl.since >= 3600e3);
      const cards = [];
      for (const c of LIST) { const X = WALLS.coins[c]; if (!X || !X.vb || t - X.t > 15 * 60e3) continue; cards.push(card(c, X, fresh ? fl.coins[c] : null, flFull)); }
      CUR = { t, flFull, flMin: fresh ? Math.min(60, Math.round((t - fl.since) / 60e3)) : 0, rules: R, coins: cards };
      // журнал
      for (const x of cards) {
        if (!x.side) continue;
        if (JR.list.some(e => e.c === x.c && e.side === x.side && t - e.t < R.gapMin * 60e3)) continue;
        JR.list.push({ id: `${x.c}-${x.side}-${t}`, t, c: x.c, side: x.side, conf: x.conf, thin: x.thin, sh1: x.sh1, sh2: x.sh2, usd1: x.B1 + x.A1, n: x.n, m: x.m, cS: x.cvdS.sh, cP: x.cvdP.sh, flFull: x.flFull, mid: x.mid });
        log('радар: аномалія', x.c, x.side, x.conf, x.thin ? 'тонкий' : '', x.sh1);
      }
      writeJ(F('radar-journal.json'), JR);
      try { fs.appendFileSync(F(`radar-${day(t)}.jsonl`), cards.map(x => JSON.stringify([t, x.c, x.mid, x.sh1, x.sh2, x.B1, x.A1, x.n, x.m, x.cvdS.sh, x.cvdP.sh, x.cvdS.b - x.cvdS.s, x.cvdP.b - x.cvdP.s, x.side, x.conf, x.thin ? 1 : 0])).join('\n') + '\n'); } catch (e) { log('радар запис', e.message); }
      try { for (const f of fs.readdirSync(F('.').replace(/\/\.$/, ''))) { const mm = f.match(/^radar-(\d{4}-\d\d-\d\d)\.jsonl$/); if (mm && t - Date.parse(mm[1]) > 60 * 864e5) fs.unlinkSync(F(f)); } } catch {}
      if (!evBusy) { evBusy = true; evaluate().catch(e => log('радар оцінка', e.message)).finally(() => { evBusy = false; }); }
    },
    get() {
      const L = JR.list.slice(-80).reverse();
      return { ...CUR, journal: { since: JR.since, total: JR.list.length, open: JR.list.filter(e => !e.done).length, summary: summary(), last: L } };
    },
  };
}
