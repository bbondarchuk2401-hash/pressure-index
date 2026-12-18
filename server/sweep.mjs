// «Знімання ліквідності + слід великого гравця» — тіньовий журнал (18.12.2026, Богдан: «ринком керують маркетмейкери, інституціонали,
// алгоритми і кити, і вони самі визначають, яку ліквідність їм треба, щоб розвернути ціну» → «Да»).
// Бектест 18.12 (study-2026-12-18-liquidity-horizons): на свічках знімання рівня будь-якого горизонту не відрізняє розворот від продовження (PF 0,75–0,88).
// Гіпотеза: відрізняє те, чи великий гравець показав себе на знятому рівні — у стакані й потоці.
//
// ПРАВИЛА (записані 18.12 ДО перевірки; не міняти заднім числом):
//  Рівні: лой / хай за 6 год, добу, 3 дні, тиждень (5m свічки Binance Perp), без останньої години.
//  Знімання: закрита 5m свічка проколола рівень, і за ≤ 3 свічки (15 хв) закриття повернулось за рівень. Горизонт — найстарший знятий рівень.
//  Слід великого гравця (вікно: від свічки проколу до моменту запису, перевірка кожні ~5 хв після повернення):
//   I  айсберг Binance Perp у бік розвороту (buy для лонгу) з ціною між екстремумом −0,3 % і рівнем +0,3 %;
//   W  сильна стіна в бік розвороту (≥ ×5 медіани, стоїть ≥ 5 хв) окремо на споті або на ф'ючерсах, між екстремумом −0,5 % і рівнем +0,5 %;
//   F  потік за останні 15 хв у бік розвороту: нетто купівлі спот + перп > 0 (для лонгу), окремо пишемо спот і перп.
//  Групи: «слід» = (I або W) і F; «частково» = щось одне; «без сліду» = нічого (контроль).
//  Угода (тіньова): вхід — open 1m свічки Binance Perp у хвилину запису; стоп за екстремум ∓0,2 %, не ближче 1 %, далі 3 % — запис без угоди;
//  TP 2R / SL 1R, 4 год, стоп і тейк в одній свічці → стоп; комісія 0,1 %. Контроль «понад ринок» — монета мінус середнє 30 монет за 4 год.
//  Висновки — від ≥ 30 закритих у групі.
// 18.12 08:40: у кожен запис — стан «Дельта +++» на 15m (dp: золота лінія, розворот, поглинання) — окремі рядки підсумку, групи не змінює.
// Файл: sweeps.json (60 днів). HTTP: /sweeps.
export const SWEEP_RULES = { win: { '6г': 72, 'доба': 288, '3 дні': 864, 'тиждень': 2016 }, excl: 12, recl: 3, iceTol: 0.003, wallTol: 0.005, wallR: 5, wallAge: 5,
  minRisk: 1, maxRisk: 3, tpR: 2, hzMin: 240, fee: 0.1, dep: 945, riskPct: 0.5 };

export function startSweeps({ LIST, F, log, J, readJ, writeJ, WALLS, ICE, sleep }) {
  const R = SWEEP_RULES, K = {}; // c -> [[t,o,h,l,c]] закриті 5m
  const S = readJ(F('sweeps.json'), { since: Date.now(), rules: R, list: [] });
  const seen = new Set(S.list.map(e => e.key));
  let ready = false, busy = false;
  const names = Object.keys(R.win);

  async function load(c) {
    const now = Date.now(), need = R.win['тиждень'] + 20, out = new Map();
    for (let start = now - need * 300e3; start < now; start += 1500 * 300e3) {
      const a = await J(`https://fapi.binance.com/fapi/v1/klines?symbol=${c}USDT&interval=5m&startTime=${start}&limit=1500`);
      for (const x of a || []) out.set(x[0], [x[0], +x[1], +x[2], +x[3], +x[4]]);
      await sleep(400);
    }
    K[c] = [...out.values()].filter(x => x[0] + 300e3 <= now).sort((a, b) => a[0] - b[0]);
  }
  async function refresh(c) {
    const a = await J(`https://fapi.binance.com/fapi/v1/klines?symbol=${c}USDT&interval=5m&limit=6`), now = Date.now(), L = K[c];
    for (const x of a || []) { if (+x[0] + 300e3 > now) continue; const r = [x[0], +x[1], +x[2], +x[3], +x[4]]; const i = L.findIndex(y => y[0] === r[0]); if (i >= 0) L[i] = r; else if (r[0] > L[L.length - 1][0]) L.push(r); }
    if (L.length > R.win['тиждень'] + 200) L.splice(0, L.length - (R.win['тиждень'] + 100));
  }
  (async () => { for (const c of LIST) { try { await load(c); } catch (e) { log('свіпи: свічки', c, e.message); } } ready = true; log('свіпи: свічки завантажено', Object.keys(K).length); })();

  // рівень на свічці i: мін/макс лоїв/хаїв свічок [i-w, i-excl)
  function level(L, i, w, side) { let v = side === 'L' ? Infinity : -Infinity; for (let k = i - w; k < i - R.excl; k++) { if (k < 0) return null; v = side === 'L' ? Math.min(v, L[k][3]) : Math.max(v, L[k][2]); } return v; }

  function detect(c, now, mids, flow) {
    const L = K[c]; if (!L || L.length < R.win['тиждень'] + 5) return;
    const last = L.length - 1;
    const rank = nm => names.indexOf(nm);
    for (const side of ['L', 'S']) {
      let best = null; // серед останніх 3 свічок беремо знімання найстаршого рівня
      for (let i = last - R.recl + 1; i <= last; i++) {   // свічка проколу — серед останніх 3
        let top = null, lev = null;
        for (const nm of names) { const v = level(L, i, R.win[nm], side); if (v == null) continue; if (side === 'L' ? L[i][3] < v : L[i][2] > v) { top = nm; lev = v; } }
        if (!top) continue;
        // повернення: перше закриття за рівнем на свічках i..last
        let j = -1; for (let k = i; k <= Math.min(last, i + R.recl - 1); k++) if (side === 'L' ? L[k][4] > lev : L[k][4] < lev) { j = k; break; }
        if (j < 0) continue;
        if (!best || rank(top) > rank(best.top)) best = { i, j, top, lev };
      }
      if (!best) continue;
      { const { i, j, top, lev } = best;
        const key = `${c}-${side}-${L[i][0]}`; if (seen.has(key)) continue;
        // одне знімання за 2 год на монету й бік; новий запис лише якщо знято старший рівень
        if (S.list.some(e => e.c === c && e.side === side && Math.abs(e.tSw - L[i][0]) < 2 * 3600e3 && rank(e.win) >= rank(top))) continue;
        let ext = side === 'L' ? Infinity : -Infinity; for (let k = i; k <= j; k++) ext = side === 'L' ? Math.min(ext, L[k][3]) : Math.max(ext, L[k][2]);
        // слід
        const lo = side === 'L' ? ext : lev, hi = side === 'L' ? lev : ext, t0 = L[i][0];
        const ice = ICE ? (ICE.get(c).events || []).filter(e => e.t1 >= t0 && e.s === (side === 'L' ? 'buy' : 'sell') && e.p >= lo * (1 - R.iceTol) && e.p <= hi * (1 + R.iceTol)) : [];
        const X = WALLS.coins[c] || {}, ws = (set) => ((set && set.walls) || []).filter(w => w.s === (side === 'L' ? 'b' : 'a') && w.r >= R.wallR && w.age >= R.wallAge && w.p >= lo * (1 - R.wallTol) && w.p <= hi * (1 + R.wallTol));
        const wS = ws(X.sw), wP = ws(X.pw);
        const f = flow || {}, sum = vs => { let b = 0, s = 0; for (const v of vs) { const x = f[v]; if (x) { b += x[0]; s += x[1]; } } return b - s; };
        const nS = sum(['bs', 'os', 'cb']), nP = sum(['bp', 'op', 'yp']), sg = side === 'L' ? 1 : -1;
        const I = ice.length > 0, W = wS.length + wP.length > 0, Fl = flow ? sg * (nS + nP) > 0 : null;
        const g = (I || W) && Fl ? 'trace' : (I || W || Fl) ? 'part' : 'none';
        seen.add(key);
        S.list.push({ key, t: now, tSw: t0, c, side, win: top, lev, ext, grp: g, I, W, wS: wS.length, wP: wP.length, F: Fl, nS: Math.round(nS), nP: Math.round(nP),
          ice: ice.slice(-3).map(e => [e.p, e.usd, e.score]), walls: [...wS.map(w => ['S', w.p, w.u, w.r, w.age]), ...wP.map(w => ['P', w.p, w.u, w.r, w.age])].slice(0, 4),
          m0: mids, st: 'open', dpNeed: 1 });
        log('свіп:', c, side, top, g, I ? 'айсберг' : '', W ? 'стіна' : '', Fl ? 'потік' : '');
      }
    }
  }


  // «Дельта +++» на 15m з 1m свічок Binance Perp — формули індикатора (код v13, 18.12): дельта = Σ обсяг 1m зі знаком кольору свічки (доджі 0),
  // avgAbs = SMA20(|дельта|); nd = дельта / avgAbs; золота = EMA9(nd) / stdev100(EMA9) (strongK 2, amp 1); розворот ↑: золота росте після локального мінімуму < −1;
  // поглинання «покупець поглинув продажі»: |дельта| ≥ 2·avgAbs, |дельта| / обсяг ≥ 35 %, дельта < 0, (open − close) ≤ 0,3·ATR14 (дзеркально для продавця).
  const ema = (a, n) => { const o = new Array(a.length).fill(null), k = 2 / (n + 1); let s = 0, c = 0, prev = null; for (let i = 0; i < a.length; i++) { const v = a[i]; if (v == null) continue; if (prev == null) { s += v; c++; if (c === n) { prev = s / n; o[i] = prev; } } else { prev = v * k + prev * (1 - k); o[i] = prev; } } return o; };
  async function deltaPP(c, now) {
    const m1 = new Map();
    for (const st of [now - 3000 * 60e3, now - 1500 * 60e3]) { const a = await J(`https://fapi.binance.com/fapi/v1/klines?symbol=${c}USDT&interval=1m&startTime=${st}&limit=1500`); for (const x of a || []) m1.set(+x[0], x); await sleep(300); }
    const B = new Map(); // 15m
    for (const x of m1.values()) { const t = +x[0], o = +x[1], cl = +x[4], v = +x[5]; if (t + 60e3 > now) continue; const k = Math.floor(t / 900e3) * 900e3; const b = B.get(k) || { t: k, o: null, h: -Infinity, l: Infinity, c: 0, v: 0, d: 0, n: 0, first: Infinity };
      if (t < b.first) { b.first = t; b.o = o; } b.h = Math.max(b.h, +x[2]); b.l = Math.min(b.l, +x[3]); b.lastT = Math.max(b.lastT || 0, t); if (t >= (b.lastT || 0)) b.c = cl; b.v += v; b.d += cl > o ? v : cl < o ? -v : 0; b.n++; B.set(k, b); }
    const bars = [...B.values()].filter(b => b.n === 15 && b.t + 900e3 <= now).sort((a, b) => a.t - b.t);
    if (bars.length < 130) return null;
    const N = bars.length, absd = bars.map(b => Math.abs(b.d)), avg = bars.map((_, i) => i < 19 ? null : absd.slice(i - 19, i + 1).reduce((a, x) => a + x, 0) / 20);
    const nd = bars.map((b, i) => avg[i] > 0 ? b.d / avg[i] : 0), gold = ema(nd, 9);
    const gA = gold.map((g, i) => { if (g == null || i < 99) return null; const w = gold.slice(i - 99, i + 1); if (w.some(x => x == null)) return null; const mu = w.reduce((a, x) => a + x, 0) / 100, sd = Math.sqrt(w.reduce((a, x) => a + (x - mu) ** 2, 0) / 100); return sd > 0 ? g / sd : 0; });
    const tr = bars.map((b, i) => i ? Math.max(b.h - b.l, Math.abs(b.h - bars[i - 1].c), Math.abs(b.l - bars[i - 1].c)) : b.h - b.l);
    const atr = []; let r = null; for (let i = 0; i < N; i++) { if (i < 13) { atr.push(null); continue; } r = r == null ? tr.slice(0, 14).reduce((a, x) => a + x, 0) / 14 : (r * 13 + tr[i]) / 14; atr.push(r); }
    const fl = i => { const b = bars[i], st = avg[i] != null && Math.abs(b.d) >= 2 * avg[i], sh = b.v > 0 ? Math.abs(b.d) / b.v : 0, mv = (b.c - b.o) * Math.sign(b.d);
      return { absB: st && sh >= 0.35 && b.d < 0 && atr[i] != null && mv <= 0.3 * atr[i], absS: st && sh >= 0.35 && b.d > 0 && atr[i] != null && mv <= 0.3 * atr[i],
        up: i >= 2 && gA[i] != null && gA[i - 1] != null && gA[i - 2] != null && gA[i] > gA[i - 1] && gA[i - 1] <= gA[i - 2] && gA[i - 1] < -1,
        dn: i >= 2 && gA[i] != null && gA[i - 1] != null && gA[i - 2] != null && gA[i] < gA[i - 1] && gA[i - 1] >= gA[i - 2] && gA[i - 1] > 1 }; };
    const L = [N - 3, N - 2, N - 1].map(fl);
    return { t: bars[N - 1].t, gold: gA[N - 1] == null ? null : +gA[N - 1].toFixed(3), d: Math.round(bars[N - 1].d), absB: L.some(x => x.absB), absS: L.some(x => x.absS), up: L.some(x => x.up), dn: L.some(x => x.dn) };
  }

  async function evaluate(now, mids) {
    for (const e of S.list) {
      if (e.st !== 'open') continue;
      if (now < e.t + R.hzMin * 60e3 + 120e3) continue;
      try {
        const k = await J(`https://fapi.binance.com/fapi/v1/klines?symbol=${e.c}USDT&interval=1m&startTime=${Math.floor(e.t / 60e3) * 60e3}&limit=${R.hzMin + 1}`);
        if (!k || k.length < R.hzMin * 0.9) { if (now > e.t + 8 * 3600e3) e.st = 'err'; continue; }
        const sg = e.side === 'L' ? 1 : -1, p0 = +k[0][1];
        const stopP = e.ext * (1 - sg * 0.002), risk = Math.max(R.minRisk, Math.abs(p0 - stopP) / p0 * 100);
        e.p0 = p0; e.risk = +risk.toFixed(3);
        if (risk > R.maxRisk) { e.st = 'skip'; continue; }
        const stp = p0 * (1 - sg * risk / 100), tp = p0 * (1 + sg * R.tpR * risk / 100);
        let res = null, how = 'час';
        for (let m = 1; m < k.length; m++) {   // хвилина входу — лише з наступної
          const h = +k[m][2], l = +k[m][3];
          if (sg > 0 ? l <= stp : h >= stp) { res = -1; how = 'стоп'; break; }
          if (sg > 0 ? h >= tp : l <= tp) { res = R.tpR; how = 'тейк'; break; }
        }
        if (res == null) res = ((+k[k.length - 1][4] / p0 - 1) * 100 * sg) / risk;
        e.R = +(res - R.fee / risk).toFixed(3); e.how = how; e.chg = +((+k[k.length - 1][4] / p0 - 1) * 100 * sg).toFixed(3); e.st = 'done';
        if (e.m0) { const ch = []; for (const c of Object.keys(e.m0)) if (mids[c] && e.m0[c]) ch.push((mids[c] / e.m0[c] - 1) * 100 * sg); if (ch.length >= 10 && now < e.t + (R.hzMin + 40) * 60e3) e.ctl = +(ch.reduce((a, b) => a + b, 0) / ch.length).toFixed(3); }
        delete e.m0;
      } catch (er) { e.err = er.message; }
    }
    const cut = now - 60 * 864e5; S.list = S.list.filter(e => e.t >= cut);
  }

  function summary() {
    const G = { trace: 'слід (айсберг/стіна + потік)', part: 'частково', none: 'без сліду (контроль)' }, out = [], posR = R.dep * R.riskPct / 100;
    for (const g of Object.keys(G)) for (const sd of ['*', 'L', 'S']) {
      const L = S.list.filter(e => e.st === 'done' && e.grp === g && (sd === '*' || e.side === sd));
      const gp = L.filter(e => e.R > 0).reduce((a, e) => a + e.R, 0), gl = -L.filter(e => e.R < 0).reduce((a, e) => a + e.R, 0);
      const C = L.filter(e => e.ctl != null);
      out.push({ g, name: G[g], side: sd, n: L.length, open: S.list.filter(e => e.st === 'open' && e.grp === g && (sd === '*' || e.side === sd)).length,
        win: L.length ? +(L.filter(e => e.R > 0).length / L.length).toFixed(3) : null, sumR: +(gp - gl).toFixed(2), pf: gl > 0 ? +(gp / gl).toFixed(2) : null,
        usd: +((gp - gl) * posR).toFixed(2), edge: C.length ? +(C.reduce((a, e) => a + e.chg - e.ctl, 0) / C.length).toFixed(3) : null, nc: C.length });
    }
    // «Дельта +++» в момент запису (будь-яка група): поглинання / розворот золотої / золота лінія на боці угоди
    for (const [k, nm] of [['abs', 'Д+++: поглинання в бік'], ['turn', 'Д+++: розворот золотої'], ['side', 'Д+++: золота на боці угоди']]) for (const v of [true, false]) {
      const L = S.list.filter(e => e.st === 'done' && e.dp && e.dp[k] === v), gp = L.filter(e => e.R > 0).reduce((a, e) => a + e.R, 0), gl = -L.filter(e => e.R < 0).reduce((a, e) => a + e.R, 0);
      out.push({ g: 'dp-' + k + (v ? '1' : '0'), name: nm + (v ? ' — так' : ' — ні'), side: '*', n: L.length, open: S.list.filter(e => e.st === 'open' && e.dp && e.dp[k] === v).length, win: L.length ? +(L.filter(e => e.R > 0).length / L.length).toFixed(3) : null, sumR: +(gp - gl).toFixed(2), pf: gl > 0 ? +(gp / gl).toFixed(2) : null, usd: +((gp - gl) * posR).toFixed(2), edge: null, nc: 0 });
    }
    return out;
  }

  return {
    async update(flow15) {
      if (!ready || busy) return; busy = true;
      const now = Date.now(), mids = {}; for (const c of LIST) { const x = WALLS.coins[c]; if (x && x.mid) mids[c] = x.mid; }
      try {
        for (const c of LIST) { if (!K[c]) continue; try { await refresh(c); detect(c, now, mids, flow15 ? flow15[c] : null); } catch (e) { log('свіпи', c, e.message); } await sleep(150); }
        for (const e of S.list) if (e.dpNeed) { try { const x = await deltaPP(e.c, now); if (x) { const sg = e.side === 'L'; e.dp = { ...x, abs: sg ? x.absB : x.absS, turn: sg ? x.up : x.dn, side: x.gold == null ? null : (sg ? x.gold > 0 : x.gold < 0) }; } } catch (er) { e.dpErr = er.message; } delete e.dpNeed; }
        await evaluate(now, mids);
        writeJ(F('sweeps.json'), S);
      } finally { busy = false; }
    },
    get() { return { since: S.since, rules: R, ready, total: S.list.length, summary: summary(), last: S.list.slice(-60).reverse().map(({ m0, ...e }) => e) }; },
  };
}
