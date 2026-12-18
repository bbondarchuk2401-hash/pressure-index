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
// КОПІЯ LIGA P3 · AI-PIT (записано 17.12.2026 22:10 ДО перевірки; Богдан: «Додавай»). Їхні параметри з картинок 17.12:
//   лонг — біди ±1 % ≥ 70 % і CVD спота за 1 год > 0 (купівлі > продажів); шорт — дзеркально (≤ 30 %, CVD спота < 0). Потрібна повна година CVD.
//   1 монета = 1 відкрита угода (на варіант), до 10 відкритих одночасно. Вхід — open 1m свічки Binance Perp у хвилину запису.
//   A «TP5/SL5»: тейк +5 %, стоп −5 %, без беззбитку; якщо за 24 год нічого — закриття по ціні.
//   B «конвеєр 8 год»: 30 % на +3 %, 40 % на +6 %, 30 % на +10 %, стоп −5 % на залишок без беззбитку, закриття залишку через 7 год 45 хв.
//   Стоп і тейк в одній свічці — рахую стоп. Комісія 0,2 % від позиції за угоду. Їхній «флип 2 год» (розворот стакану) не відтворюю.
//   Позиція в $ — 10 % депозиту 945 $ (ризик 0,5 % при стопі 5 %).
//   Контроль: середня зміна всіх монет списку за той самий час (у бік угоди) — щоб відділити сигнал від ринку.
export const P3_RULES = { hi: 0.70, lo: 0.30, maxOpen: 10, fee: 0.2, dep: 945, posPct: 10,
  A: { tp: [[1, 5]], sl: 5, hz: 24 * 60 }, B: { tp: [[0.3, 3], [0.4, 6], [0.3, 10]], sl: 5, hz: 465 } };

export function startRadar({ LIST, F, log, J, readJ, writeJ, WALLS, fs }) {
  const R = RADAR_RULES;
  let CUR = { t: 0, coins: [] };
  const JR = readJ(F('radar-journal.json'), { since: Date.now(), rules: R, list: [] });
  const P3 = readJ(F('radar-p3.json'), { since: Date.now(), rules: P3_RULES, list: [] });
  const day = t => new Date(t).toISOString().slice(0, 10);
  const shr = (b, a) => (b + a > 0 ? b / (b + a) : null);
  const r4 = x => (x == null ? null : +x.toFixed(4));

  function card(c, X, FL, flFull) {
    const vb = X.vb || [];
    let B1 = 0, A1 = 0, B2 = 0, A2 = 0, B3 = 0, A3 = 0, B5 = 0, A5 = 0;
    const ven = vb.map(([k, b1, a1, b2, a2, b3, a3, b5, a5]) => { if (b1 != null) { B1 += b1; A1 += a1; } if (b2 != null) { B2 += b2; A2 += a2; } if (b3 != null) { B3 += b3; A3 += a3; } if (b5 != null) { B5 += b5; A5 += a5; } return { k: VN[k] || k, b1, a1, sh1: b1 != null ? r4(shr(b1, a1)) : null, sh2: b2 != null ? r4(shr(b2, a2)) : null }; });
    const sh1 = r4(shr(B1, A1)), sh2 = r4(shr(B2, A2)), sh3 = r4(shr(B3, A3)), sh5 = r4(shr(B5, A5));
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
    return { c, mid, sh1, sh2, sh3, sh5, B1: Math.round(B1), A1: Math.round(A1), B2: Math.round(B2), A2: Math.round(A2), ven, n, m, lean, side, conf, thin,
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


  // симуляція варіанта по 1m свічках (k — від хвилини запису); повертає null, якщо ще не закрито
  function sim(k, side, V, now, t0) {
    const sg = side === 'L' ? 1 : -1, p0 = +k[0][1], mv = p => (p / p0 - 1) * 100 * sg;
    let left = 1, pnl = 0, hit = 0;
    const n = Math.min(k.length, V.hz);
    for (let i = 0; i < n; i++) {
      const best = mv(sg > 0 ? +k[i][2] : +k[i][3]), worst = mv(sg > 0 ? +k[i][3] : +k[i][2]);
      if (worst <= -V.sl) { pnl += left * -V.sl; return { res: +(pnl - P3_RULES.fee).toFixed(3), how: hit ? `стоп після ${hit} TP` : 'стоп', min: i + 1 }; }
      for (let j = hit; j < V.tp.length; j++) { if (best >= V.tp[j][1]) { pnl += V.tp[j][0] * V.tp[j][1]; left -= V.tp[j][0]; hit = j + 1; } else break; }
      if (left <= 1e-9) return { res: +(pnl - P3_RULES.fee).toFixed(3), how: 'усі TP', min: i + 1 };
    }
    if (k.length >= V.hz) { pnl += left * mv(+k[V.hz - 1][4]); return { res: +(pnl - P3_RULES.fee).toFixed(3), how: hit ? `час (${hit} TP)` : 'час', min: V.hz }; }
    return null;
  }
  async function evalP3() {
    const now = Date.now(), mids = {}; for (const x of CUR.coins) mids[x.c] = x.mid;
    for (const e of P3.list) {
      const open = ['A', 'B'].filter(v => e[v] && e[v].st === 'open');
      if (!open.length || now < e.t + 120e3) continue;
      try {
        const k = await J(`https://fapi.binance.com/fapi/v1/klines?symbol=${e.c}USDT&interval=1m&startTime=${Math.floor(e.t / 60e3) * 60e3}&limit=1440`);
        if (!k || !k.length) continue;
        for (const v of open) {
          const V = P3_RULES[v], r = sim(k, e.side, V, now, e.t);
          if (r) Object.assign(e[v], { st: 'done', ...r, p0: +k[0][1] });
        }
      } catch (er) { e.err = er.message; }
      // контроль ринку: через ≈ 7 год 45 хв від запису (горизонт B)
      if (e.ctl == null && e.m0 && now >= e.t + P3_RULES.B.hz * 60e3 && now < e.t + (P3_RULES.B.hz + 30) * 60e3) {
        const sg = e.side === 'L' ? 1 : -1, ch = [];
        for (const c of Object.keys(e.m0)) if (mids[c] && e.m0[c]) ch.push((mids[c] / e.m0[c] - 1) * 100 * sg);
        if (ch.length >= 10) { e.ctl = +(ch.reduce((a, b) => a + b, 0) / ch.length).toFixed(3); if (mids[e.c] && e.m0[e.c]) e.coin8 = +((mids[e.c] / e.m0[e.c] - 1) * 100 * sg).toFixed(3); }
      }
    }
    const cut = now - 60 * 864e5; P3.list = P3.list.filter(e => e.t >= cut);
    writeJ(F('radar-p3.json'), P3);
  }
  function p3Summary() {
    const out = {}, posUsd = P3_RULES.dep * P3_RULES.posPct / 100;
    for (const v of ['A', 'B']) for (const sd of ['L', 'S', '*']) {
      const L = P3.list.filter(e => e[v] && e[v].st === 'done' && (sd === '*' || e.side === sd));
      const sum = L.reduce((a, e) => a + e[v].res, 0), C = L.filter(e => e.ctl != null && e.coin8 != null);
      out[v + sd] = { n: L.length, win: L.length ? +(L.filter(e => e[v].res > 0).length / L.length).toFixed(3) : null, avg: L.length ? +(sum / L.length).toFixed(3) : null,
        usd: +(sum / 100 * posUsd).toFixed(2), open: P3.list.filter(e => e[v] && e[v].st === 'open' && (sd === '*' || e.side === sd)).length,
        nc: C.length, edge: C.length ? +(C.reduce((a, e) => a + e.coin8 - e.ctl, 0) / C.length).toFixed(3) : null };
    }
    return out;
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
        JR.list.push({ id: `${x.c}-${x.side}-${t}`, t, c: x.c, side: x.side, conf: x.conf, thin: x.thin, sh1: x.sh1, sh2: x.sh2, usd1: x.B1 + x.A1, n: x.n, m: x.m, cS: x.cvdS.sh, cP: x.cvdP.sh, flFull: x.flFull, mid: x.mid,
          why: `Біди в ±1 % ${Math.round(x.sh1 * 100)} % (поріг ${x.side === 'L' ? '≥ 65' : '≤ 35'} %), згодні ${x.n} з ${x.m} бірж; купівлі за 1 год: спот ${x.cvdS.sh == null ? '—' : Math.round(x.cvdS.sh * 100) + ' %'}, перп ${x.cvdP.sh == null ? '—' : Math.round(x.cvdP.sh * 100) + ' %'}${x.thin ? '; стакан тонкий' : ''}` });
        log('радар: аномалія', x.c, x.side, x.conf, x.thin ? 'тонкий' : '', x.sh1);
      }
      writeJ(F('radar-journal.json'), JR);
      // копія P3
      const P = P3_RULES, m0 = {}; for (const x of cards) m0[x.c] = x.mid;
      for (const x of cards) {
        if (x.sh1 == null || !flFull || x.cvdS.sh == null) continue;
        const net = x.cvdS.b - x.cvdS.s, sd = x.sh1 >= P.hi && net > 0 ? 'L' : x.sh1 <= P.lo && net < 0 ? 'S' : null;
        if (!sd) continue;
        const busy = v => P3.list.some(e => e.c === x.c && e[v] && e[v].st === 'open'), full = v => P3.list.filter(e => e[v] && e[v].st === 'open').length >= P.maxOpen;
        const vA = !busy('A') && !full('A'), vB = !busy('B') && !full('B');
        if (!vA && !vB) continue;
        P3.list.push({ id: `p3-${x.c}-${sd}-${t}`, t, c: x.c, side: sd, sh1: x.sh1, cS: x.cvdS.sh, netS: Math.round(net), mid: x.mid, m0,
          A: vA ? { st: 'open' } : { st: 'skip' }, B: vB ? { st: 'open' } : { st: 'skip' },
          why: `Як у Liga P3: біди в ±1 % ${Math.round(x.sh1 * 100)} % (${sd === 'L' ? '≥ 70' : '≤ 30'} %) і спот за годину ${net > 0 ? 'купував' : 'продавав'} (нетто ${Math.round(net / 1e3)} тис. $)` });
        log('радар P3: сигнал', x.c, sd, x.sh1);
      }
      writeJ(F('radar-p3.json'), P3);
      try { fs.appendFileSync(F(`radar-${day(t)}.jsonl`), cards.map(x => JSON.stringify([t, x.c, x.mid, x.sh1, x.sh2, x.B1, x.A1, x.n, x.m, x.cvdS.sh, x.cvdP.sh, x.cvdS.b - x.cvdS.s, x.cvdP.b - x.cvdP.s, x.side, x.conf, x.thin ? 1 : 0, x.sh3, x.sh5])).join('\n') + '\n'); } catch (e) { log('радар запис', e.message); }
      try { for (const f of fs.readdirSync(F('.').replace(/\/\.$/, ''))) { const mm = f.match(/^radar-(\d{4}-\d\d-\d\d)\.jsonl$/); if (mm && t - Date.parse(mm[1]) > 60 * 864e5) fs.unlinkSync(F(f)); } } catch {}
      if (!evBusy) { evBusy = true; evaluate().then(evalP3).catch(e => log('радар оцінка', e.message)).finally(() => { evBusy = false; }); }
    },
    get() {
      const L = JR.list.slice(-80).reverse();
      return { ...CUR, journal: { since: JR.since, total: JR.list.length, open: JR.list.filter(e => !e.done).length, summary: summary(), last: L },
        p3: { since: P3.since, rules: P3_RULES, total: P3.list.length, summary: p3Summary(), last: P3.list.slice(-40).reverse().map(({ m0, ...e }) => e) } };
    },
  };
}
