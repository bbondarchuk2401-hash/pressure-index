// «МАГНІТ» — ціна йде до ближчої ліквідності: журнали MG, MGF (за трендом BTC 1h) і MGW (стіна за спиною).
// 22.12.2026 (Богдан: «прибирай лишнє і невдале») прибрано за власними правилами кожного: «знімання ліквідності + слід» (848 закритих, PF 0,44–0,69),
// «розворот від лою» DL (190, PF 0,41), «від хаю» DH (102, PF 0,63), перемикач режиму і його варіанти (MG у бік режиму 76, PF 0,57).
// Старий код — у git до цього коміту; файли sweeps.json і liq-model.json на сервері лишились. Правила MG / MGF / MGW не змінено.
export const SWEEP_RULES = { win: { 'тиждень': 2016 }, dep: 945, riskPct: 0.5 };

// МОДЕЛЬ «ЛІКВІДНІСТЬ» (18.12.2026, Богдан: «підкоригуй програму пошуку сетапів… подивимось на журналі»; основа — study-2026-12-18-liquidity-targets-big-collection).
// Записано ДО перевірки:
//  Рівні: незняті свінги 15m (фрактал 5+5, за 7 днів), хай/лой останніх 24 год, хай/лой Азії сьогодні (00–06 UTC, після 06 UTC). Незнятий = ціна після нього за нього не заходила.
//  «Магніт» (MG): ціль — найближчий незнятий рівень. Верх у ≥ 3 рази ближче за низ → лонг (і дзеркально). Якщо відстані різняться < 1,5 раза:
//    стіни (≥ ×5) між ціною і нижнім рівнем ≥ 2× стін між ціною і верхнім → лонг (дзеркально); інакше золота лінія Дельта +++ ≥ +0,5 → лонг, ≤ −0,5 → шорт.
//    Ціль 0,8–4 % від ціни; тейк — за 0,05 % до рівня; стоп = max(1 %, ½ відстані до цілі) з протилежного боку; 8 год; комісія 0,1 %; ≤ 10 відкритих; монета — одна відкрита, наступна ≥ 1 год після закриття.
//  Ризик 0,5 % від 945 $ (1R = 4,725 $). Висновки — від ≥ 30 закритих на тип.
//  18.12 10:10 (Богдан: «поєднай до цього аномалію»): кожен запис позначається аномалією стакану (біди ±1 % ≥ 65 % / ≤ 35 %, як у Радарі);
//  правила входу НЕ змінюються, у підсумку окремі групи «+ аномалія в бік угоди» (+A) і «без неї» (−A).
export const LIQ_RULES = { ratioStrong: 3, ratioTie: 1.5, wallK: 2, goldTh: 0.5, minT: 0.8, maxT: 4, tpPad: 0.05, minStop: 1, hz: 480, fee: 0.1, maxOpen: 10, gapMin: 60, liveMin: 0.2 };

// 5m → закриті бари таймфрейму tf (хв)
export function aggr(L, tf, now) {
  const P = tf * 60e3, need = tf / 5, m = new Map();
  for (const x of L) { const k = Math.floor(x[0] / P) * P; const b = m.get(k); if (!b) m.set(k, [k, x[1], x[2], x[3], x[4], 1]); else { b[2] = Math.max(b[2], x[2]); b[3] = Math.min(b[3], x[3]); b[4] = x[4]; b[5]++; } }
  return [...m.values()].filter(b => b[5] === need && b[0] + P <= now).sort((a, b) => a[0] - b[0]).map(b => b.slice(0, 5));
}
// МАГНІТ ЗА ТРЕНДОМ (MGF) — 21.12.2026, Богдан: «росте — шукає лонги, падає — шорти… злам з підтвердженням»; «що до флету — працювати від границь флету»;
// «ми не будемо торгувати, я буду слідкувати за цими сетапами і дивитись їх на графіку». Окремий журнал mg-trend.json; магніт MG НЕ змінюється.
// Записано ДО перевірки (21.12 ≈22:15 Київ):
//  Напрям: BTC 1h (з 5m Binance Perp, лише закриті години), свінги — фрактал 2+2. Злам = 1h-свічка закрилась за останнім свінгом (нижче свінг-лою — вниз,
//   вище свінг-хаю — угору); ПІДТВЕРДЖЕННЯ = наступна 1h-свічка теж закрилась за тим самим рівнем. Не підтвердилось — злам хибний, напрям не змінюється.
//   Напрям тримається до протилежного підтвердженого зламу. (Перевірено вручну на 18–21.12: лонг з 18.12 19:00, шорт з 20.12 07:00 Київ.)
//  Флет: напрям є, підтвердження було ≥ 12 год тому, і за останні 12 закритих 1h BTC не оновив екстремум тренду (для шорту — лой після підтвердження,
//   для лонгу — хай). Границі флету — хай і лой монети за ті самі 12 год (1h). У флеті сторона угоди не залежить від напряму, але вхід лише від границі:
//   лонг — ціна в нижній третині діапазону монети, шорт — у верхній третині.
//  Сетап — той самий, що вибрав магніт (рівні, ціль, тейк, стоп, 8 год, комісія 0,1 %). Поза флетом — лише в бік напряму.
//  Угоди, що не пройшли фільтр, теж пишуться (ok:false) — щоб бачити, що фільтр відрізав; на графік не малюються, ліміти рахуються окремо.
//  Ліміти (для ok:true і окремо для ok:false): одна відкрита на монету, наступна ≥ 1 год після закриття, ≤ 10 відкритих.
//  Не торгуємо — лише спостереження. Висновки — від ≥ 30 закритих і з днями і росту, і падіння.
// МАГНІТ + СТІНА ЗА СПИНОЮ (MGW) — 22.12.2026, Богдан: «давай робити щось з магнітом». Окремий журнал mg-wall.json; MG і MGF НЕ змінюються.
// Записано ДО форварду (22.12): беремо лише гілку магніту «ліквідність у ≥ 3 рази ближча» і лише коли за спиною (для лонгу — під ціною, для шорту — над ціною)
//  на відстані ≤ 1 % є своя стіна зведеного стакану ≥ ×5, що стоїть ≥ 60 хв. Ціль, тейк, стоп, 8 год, комісія — як у MG. Гілки «стіни» і «золота лінія» не беремо.
//  ok:false — та сама гілка без такої стіни (контроль, на графік не малюється). Ліміти: одна на монету, пауза ≥ 1 год, ≤ 10 відкритих, окремо для ok і контролю.
//  Підстава: 13.12 17:30 – 22.12 06:00 UTC, зі стінами: 171 угода, win 64 %, PF 1,42 (13–18.12 1,23; 18–22.12 1,76); перевірка на випадковість p = 0,13 — НЕ доведено.
//  Рішення: ≥ 100 закритих ok: PF ≥ 1,3 і кращий за контроль → далі; PF < 1,0 → відкинути.
export const MGW_RULES = { ratio: 3, wallR: 5, ageMin: 60, distPct: 1, staleMin: 15 };
export function wallBehind(walls, side, p, R = MGW_RULES) { // walls: [{s:'b'|'a', p, u, r, age(хв)}] → найбільша своя стара стіна за спиною або null
  const sg = side === 'L' ? 1 : -1, own = side === 'L' ? 'b' : 'a';
  return (walls || []).filter(w => w.s === own && w.r >= R.wallR && w.age >= R.ageMin && sg * (p - w.p) > 0 && sg * (p - w.p) < p * R.distPct / 100).sort((a, b) => b.u - a.u)[0] || null;
}
export const MGF_RULES = { fr: 2, flatH: 12, third: 1 / 3 };
// напрям BTC 1h: bars = [[t,o,h,l,c]] закриті 1h → { dir, lev, tConf, iConf, flat, why }
export function trend1h(bars, R = MGF_RULES) {
  const n = R.fr, SH = [], SL = []; let dir = null, pend = null, lev = null, iConf = null; const fake = [];
  for (let i = 0; i < bars.length; i++) {
    const j = i - n;
    if (j >= n) { let isH = true, isL = true; for (let k = j - n; k <= j + n; k++) { if (k === j) continue; if (bars[k][2] >= bars[j][2]) isH = false; if (bars[k][3] <= bars[j][3]) isL = false; } if (isH) SH.push([j, bars[j][2]]); if (isL) SL.push([j, bars[j][3]]); }
    const cl = bars[i][4];
    if (pend) { const ok = pend.side === 'S' ? cl < pend.lev : cl > pend.lev; if (ok && dir !== pend.side) { dir = pend.side; lev = pend.lev; iConf = i; } if (!ok) fake.push({ side: pend.side, lev: pend.lev, t: bars[pend.i][0] }); pend = null; if (ok) continue; }
    const sl = SL.length ? SL[SL.length - 1] : null, sh = SH.length ? SH[SH.length - 1] : null;
    if (sl && sl[0] < i && cl < sl[1] && dir !== 'S') pend = { side: 'S', lev: sl[1], i };
    else if (sh && sh[0] < i && cl > sh[1] && dir !== 'L') pend = { side: 'L', lev: sh[1], i };
  }
  if (!dir) return { dir: null, why: 'BTC 1h: підтвердженого зламу за 7 днів немає' };
  const N = bars.length, tConf = bars[iConf][0] + 3600e3; let flat = false;
  if (N - 1 - iConf >= R.flatH) { // екстремум тренду від підтвердження до початку останніх 12 год
    let ext = dir === 'S' ? Infinity : -Infinity; for (let k = iConf; k < N - R.flatH; k++) ext = dir === 'S' ? Math.min(ext, bars[k][3]) : Math.max(ext, bars[k][2]);
    let w = dir === 'S' ? Infinity : -Infinity; for (let k = N - R.flatH; k < N; k++) w = dir === 'S' ? Math.min(w, bars[k][3]) : Math.max(w, bars[k][2]);
    flat = dir === 'S' ? w > ext : w < ext;
  }
  const f = x => (+x).toFixed(1).replace('.', ','), tm = t => { try { return new Date(t).toLocaleString('uk-UA', { timeZone: 'Europe/Kyiv', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); } catch { return new Date(t).toISOString().slice(5, 16) + ' UTC'; } };
  const why = `BTC 1h: підтверджений злам ${dir === 'L' ? 'угору' : 'вниз'} за ${f(lev)} (з ${tm(tConf)} Київ) → ${dir === 'L' ? 'ЛОНГИ' : 'ШОРТИ'}` +
    (flat ? `; за останні ${R.flatH} год BTC не оновив ${dir === 'L' ? 'хай' : 'лой'} тренду → ФЛЕТ: лише від границь (лонг у нижній третині, шорт у верхній)` : '');
  return { dir, lev, tConf, flat, fake: fake.slice(-3), why };
}

// застарілий сетап: до цілі від живої ціни лишилось < LIQ_RULES.liveMin % (або ціль уже пройдено)
export function staleSetup(side, tgt, live) { return live > 0 && (tgt / live - 1) * 100 * (side === 'L' ? 1 : -1) < LIQ_RULES.liveMin; }

export function startSweeps({ LIST, F, log, J, readJ, writeJ, WALLS, ICE, sleep, pushAll, PAGE }) {
  const R = SWEEP_RULES, K = {}; // c -> [[t,o,h,l,c]] закриті 5m
  const M = readJ(F('liq-model.json'), { since: Date.now(), rules: LIQ_RULES, list: [] }); // модель «Ліквідність» (з 18.12)
  const MF = readJ(F('mg-trend.json'), { since: Date.now(), rules: MGF_RULES, list: [] }); // магніт за трендом BTC 1h (з 21.12), лише спостереження
  const MW = readJ(F('mg-wall.json'), { since: Date.now(), rules: MGW_RULES, list: [] }); // магніт + стіна за спиною (з 22.12), лише спостереження
  let TR = { dir: null, why: 'BTC 1h: ще не пораховано' }, MFR = null; // TR — напрям зараз; MFR — дорахунок по журналу MG
  let ready = false, busy = false;
  const cutK = (L, t) => { if (!L) return null; let n = L.length; while (n > 0 && L[n - 1][0] + 300e3 > t) n--; return L.slice(0, n); };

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

  // ---- модель «Ліквідність» ----
  const fmtP = x => (+x).toPrecision(6).replace(/\.?0+$/, '').replace('.', ',');
  const fmtU = u => u >= 1e6 ? (u / 1e6).toFixed(2).replace('.', ',') + ' млн $' : Math.round(u / 1e3) + ' тис. $';
  function levels(c) {
    const L = K[c]; if (!L || L.length < 600) return null;
    const last = L[L.length - 1], p = last[4], now = last[0] + 300e3;
    const b15 = []; for (const x of L) { const k = Math.floor(x[0] / 900e3) * 900e3; const y = b15[b15.length - 1]; if (y && y[0] === k) { y[2] = Math.max(y[2], x[2]); y[3] = Math.min(y[3], x[3]); y[4] = x[4]; } else b15.push([k, x[1], x[2], x[3], x[4]]); }
    const out = [];
    for (let i = 5; i < b15.length - 6; i++) {
      let isH = true, isL = true; for (let j = i - 5; j <= i + 5; j++) { if (j === i) continue; if (b15[j][2] > b15[i][2]) isH = false; if (b15[j][3] < b15[i][3]) isL = false; }
      if (isH) { let ok = true; for (let j = i + 1; j < b15.length; j++) if (b15[j][2] > b15[i][2]) { ok = false; break; } if (ok) out.push({ s: 'H', p: b15[i][2], typ: 'свінг 15m', t: b15[i][0] }); }
      if (isL) { let ok = true; for (let j = i + 1; j < b15.length; j++) if (b15[j][3] < b15[i][3]) { ok = false; break; } if (ok) out.push({ s: 'L', p: b15[i][3], typ: 'свінг 15m', t: b15[i][0] }); }
    }
    const d24 = L.slice(-288); out.push({ s: 'H', p: Math.max(...d24.map(x => x[2])), typ: 'хай доби' }, { s: 'L', p: Math.min(...d24.map(x => x[3])), typ: 'лой доби' });
    const day = Math.floor(now / 864e5) * 864e5;
    if (now >= day + 6 * 3600e3) { const a = L.filter(x => x[0] >= day && x[0] < day + 6 * 3600e3), aft = L.filter(x => x[0] >= day + 6 * 3600e3);
      if (a.length >= 60) { const ah = Math.max(...a.map(x => x[2])), al = Math.min(...a.map(x => x[3])); if (!aft.some(x => x[2] > ah)) out.push({ s: 'H', p: ah, typ: 'хай Азії' }); if (!aft.some(x => x[3] < al)) out.push({ s: 'L', p: al, typ: 'лой Азії' }); } }
    const up = out.filter(x => x.s === 'H' && x.p > p * 1.0005).sort((a, b) => a.p - b.p), dn = out.filter(x => x.s === 'L' && x.p < p * 0.9995).sort((a, b) => b.p - a.p);
    return { p, up: up[0] || null, dn: dn[0] || null };
  }

  // аномалія стакану (як у Радарі): частка бідів у ±1 % по біржах, що покривають смугу; ≥ 65 % — лонг-аномалія, ≤ 35 % — шорт-аномалія (18.12: «поєднай аномалію»)
  function anomaly(c) { const vb = (WALLS.coins[c] || {}).vb || []; let B = 0, A = 0; for (const x of vb) if (x[1] != null) { B += x[1]; A += x[2]; } if (!(B + A > 0)) return null; const sh = B / (B + A); return { sh: +sh.toFixed(4), side: sh >= 0.65 ? 'L' : sh <= 0.35 ? 'S' : null }; }
  const anTxt = (a, side) => a == null ? 'аномалії стакану: даних немає' : a.side === side ? `аномалія стакану в бік угоди: біди ${Math.round(a.sh * 100)} %` : a.side ? `аномалія стакану ПРОТИ угоди: біди ${Math.round(a.sh * 100)} %` : `аномалії стакану немає (біди ${Math.round(a.sh * 100)} %)`;
  const mOpen = () => M.list.filter(e => e.st === 'open' && e.kind === 'MG'); // 22.12: лише місця самого магніту; залишки DL/DH їх не займають
  // MGF: рішення фільтра для сетапу магніту (монета c, сторона side, ціна p, час t); T — напрям BTC 1h на цей час
  function mfDecide(c, side, p, t, T) {
    if (!T || !T.dir) return { ok: false, mode: 'none', why: (T && T.why) || 'BTC 1h: напряму ще немає' };
    if (!T.flat) { const ok = T.dir === side; return { ok, mode: 'trend', why: T.why + (ok ? ' → сетап у бік тренду' : ' → сетап ПРОТИ тренду, відсіяно') }; }
    const L = cutK(K[c], t); const b = L ? aggr(L, 60, t).slice(-MGF_RULES.flatH) : [];
    if (b.length < MGF_RULES.flatH) return { ok: false, mode: 'flat', why: T.why + '; свічок монети для границь флету замало' };
    const hi = Math.max(...b.map(x => x[2])), lo = Math.min(...b.map(x => x[3])), pos = hi > lo ? (p - lo) / (hi - lo) : 0.5;
    const ok = side === 'L' ? pos <= MGF_RULES.third : pos >= 1 - MGF_RULES.third;
    return { ok, mode: 'flat', hi, lo, pos: +pos.toFixed(3), why: T.why + `; границі флету монети ${fmtP(lo)} – ${fmtP(hi)}, ціна на ${Math.round(pos * 100)} % діапазону → ` +
      (ok ? (side === 'L' ? 'лонг від нижньої границі' : 'шорт від верхньої границі') : (side === 'L' ? 'лонг не від нижньої границі, відсіяно' : 'шорт не від верхньої границі, відсіяно')) };
  }
  function trendAt(t) { const B = cutK(K.BTC, t); if (!B || B.length < 600) return null; return trend1h(aggr(B, 60, t)); }
  // сповіщення MGW (22.12, Богдан: «як я дізнаюсь про магніт стіну?»); 23:00–08:00 Київ — без звуку/сповіщень, сетап усе одно в журналі
  function mwPush(c, side, p, tpPct, stopPct, w, now) {
    if (!pushAll) return; const h = +new Date(now).toLocaleString('en-GB', { timeZone: 'Europe/Kyiv', hour: '2-digit', hour12: false }); if (h >= 23 || h < 8) return;
    const sg = side === 'L' ? 1 : -1;
    Promise.resolve(pushAll({ title: `ТЕСТ · Магніт + стіна: ${c} ${side === 'L' ? 'ЛОНГ' : 'ШОРТ'}`, body: `Вхід ${fmtP(p)} · стоп ${fmtP(p * (1 - sg * stopPct / 100))} · тейк ${fmtP(p * (1 + sg * tpPct / 100))}\nСтіна ${fmtP(w.p)} (${fmtU(w.u)}, стоїть ${Math.round(w.age)} хв). Спостереження, не вхід.`, url: (PAGE || '') + '#an', tag: 'mgw-' + c })).then(n => log('MGW push', c, n)).catch(e => log('MGW push', e.message));
  }
  const mwBlocked = (c, ok, now) => MW.list.some(e => e.ok === ok && e.c === c && (e.st === 'open' || now - (e.tEnd || e.t) < LIQ_RULES.gapMin * 60e3)) || MW.list.filter(e => e.ok === ok && e.st === 'open').length >= LIQ_RULES.maxOpen;
  const mfBlocked = (c, ok, now) => MF.list.some(e => e.ok === ok && e.c === c && (e.st === 'open' || now - (e.tEnd || e.t) < LIQ_RULES.gapMin * 60e3)) || MF.list.filter(e => e.ok === ok && e.st === 'open').length >= LIQ_RULES.maxOpen;
  async function magnet(c, now) {
    const LV = levels(c); if (!LV || !LV.up || !LV.dn) return;
    const mgBlocked = M.list.some(e => e.kind === 'MG' && e.c === c && (e.st === 'open' || now - (e.tEnd || e.t) < LIQ_RULES.gapMin * 60e3)) || mOpen().length >= LIQ_RULES.maxOpen;
    if (mgBlocked && mfBlocked(c, true, now) && mfBlocked(c, false, now) && mwBlocked(c, true, now) && mwBlocked(c, false, now)) return;
    const { p, up, dn } = LV, du = (up.p / p - 1) * 100, dd = (1 - dn.p / p) * 100, Rr = LIQ_RULES;
    let side = null, why = [];
    why.push(`Над ціною: ${up.typ} ${fmtP(up.p)} (+${du.toFixed(2).replace('.', ',')} %), під ціною: ${dn.typ} ${fmtP(dn.p)} (−${dd.toFixed(2).replace('.', ',')} %)`);
    if (du * Rr.ratioStrong <= dd) { side = 'L'; why.push(`верх у ${(dd / du).toFixed(1).replace('.', ',')} раза ближче → ціна частіше йде до ближчої ліквідності`); }
    else if (dd * Rr.ratioStrong <= du) { side = 'S'; why.push(`низ у ${(du / dd).toFixed(1).replace('.', ',')} раза ближче → ціна частіше йде до ближчої ліквідності`); }
    else if (Math.max(du, dd) / Math.min(du, dd) < Rr.ratioTie) {
      const W = ((WALLS.coins[c] || {}).walls || []).filter(w => w.r >= 5);
      const B = W.filter(w => w.s === 'b' && w.p < p && w.p >= dn.p * 0.998).reduce((a, w) => a + w.u, 0), A = W.filter(w => w.s === 'a' && w.p > p && w.p <= up.p * 1.002).reduce((a, w) => a + w.u, 0);
      why.push(`рівні майже однаково далеко; стіни під ціною ${fmtU(B)}, над ціною ${fmtU(A)}`);
      if (B >= Rr.wallK * Math.max(A, 1)) { side = 'L'; why.push('стіни під ціною вдвічі більші → штовхають угору'); }
      else if (A >= Rr.wallK * Math.max(B, 1)) { side = 'S'; why.push('стіни над ціною вдвічі більші → тиснуть униз'); }
      else { let g = null; try { const x = await deltaPP(c, now); g = x && x.gold; } catch {} if (g != null) { why.push(`золота лінія Дельта +++ ${g.toFixed(2).replace('.', ',')}`); if (g >= Rr.goldTh) side = 'L'; else if (g <= -Rr.goldTh) side = 'S'; } }
    }
    if (!side) return;
    const tgt = side === 'L' ? up : dn, dist = side === 'L' ? du : dd;
    if (dist < Rr.minT || dist > Rr.maxT) return;
    // 23.12.2026: рівні рахуються від закритої 5m, а вхід — за живою ціною. Якщо вона вже за ціллю або ближче liveMin % до неї — сетап застарів, не пишемо
    // (так було у 5 з 308 угод MG: ZEC ×2, VVV, SKY, ONDO 22.12). Не вдалося взяти ціну — пишемо, як раніше.
    let live = null; try { const q = await J(`https://fapi.binance.com/fapi/v1/ticker/price?symbol=${c}USDT`); live = q && +q.price; } catch {}
    if (staleSetup(side, tgt.p, live)) { log('магніт: ціна вже біля цілі, пропуск', c, side, live, tgt.p); return; }
    const tpPct = dist - Rr.tpPad, stopPct = Math.max(Rr.minStop, dist / 2);
    why.push(`ціль ${tgt.typ} ${fmtP(tgt.p)}; тейк +${tpPct.toFixed(2).replace('.', ',')} %, стоп −${stopPct.toFixed(2).replace('.', ',')} %`);
    const an = anomaly(c);
    // MGF — окремий журнал, на магніт не впливає
    try { const d = mfDecide(c, side, p, now, TR);
      if (!mfBlocked(c, d.ok, now)) { MF.list.push({ id: `MGF-${c}-${now}`, kind: 'MGF', t: now, c, side, p, tgtP: tgt.p, tgtTyp: tgt.typ, tpPct: +tpPct.toFixed(3), stopPct: +stopPct.toFixed(3),
        ok: d.ok, mode: d.mode, fl: d.mode === 'flat' ? { hi: d.hi, lo: d.lo, pos: d.pos } : null, trDir: TR.dir || null, why: why.join('; ') + '; ФІЛЬТР: ' + d.why, st: 'open' });
        if (d.ok) log('магніт за трендом:', c, side, d.mode, tgt.typ); } } catch (er) { log('MGF', er.message); }
    // MGW — окремий журнал, на магніт не впливає
    try { const X = WALLS.coins[c]; if (dist * MGW_RULES.ratio <= Math.max(du, dd) && X && now - X.t < MGW_RULES.staleMin * 60e3) {
      const w = wallBehind(X.walls, side, p), ok = !!w;
      if (!mwBlocked(c, ok, now)) { MW.list.push({ id: `MGW-${c}-${now}`, kind: 'MGW', t: now, c, side, p, tgtP: tgt.p, tgtTyp: tgt.typ, tpPct: +tpPct.toFixed(3), stopPct: +stopPct.toFixed(3), ok, wall: w ? { p: w.p, u: w.u, r: w.r, age: w.age } : null,
        why: why.join('; ') + '; СТІНА ЗА СПИНОЮ: ' + (w ? `${fmtP(w.p)} · ${fmtU(w.u)} · ×${String(w.r).replace('.', ',')} · стоїть ${Math.round(w.age)} хв → беремо` : 'немає своєї стіни ≥ ×5 віком ≥ 60 хв до 1 % → контроль, не беремо'), st: 'open' });
        if (ok) { log('магніт + стіна:', c, side, w.p); mwPush(c, side, p, tpPct, stopPct, w, now); } } } } catch (er) { log('MGW', er.message); }
    if (mgBlocked) return;
    why.push(anTxt(an, side));
    M.list.push({ id: `MG-${c}-${now}`, kind: 'MG', t: now, c, side, p, tgtP: tgt.p, tgtTyp: tgt.typ, tpPct: +tpPct.toFixed(3), stopPct: +stopPct.toFixed(3), an: an && an.sh, anOk: an ? an.side === side : null, why: why.join('; '), st: 'open' });
    log('ліквідність: МАГНІТ', c, side, tgt.typ, dist.toFixed(2));
  }
  async function evalModel(now, LST = M) {
    for (const e of LST.list) {
      if (e.st !== 'open' || now < e.t + 3 * 60e3) continue;
      try {
        const n = Math.min(LIQ_RULES.hz + 1, Math.floor((now - e.t) / 60e3));
        const k = await J(`https://fapi.binance.com/fapi/v1/klines?symbol=${e.c}USDT&interval=1m&startTime=${Math.floor(e.t / 60e3) * 60e3}&limit=${n}`);
        if (!k || k.length < 2) continue;
        const sg = e.side === 'L' ? 1 : -1, p0 = +k[0][1], sp = p0 * (1 - sg * e.stopPct / 100), tp = p0 * (1 + sg * e.tpPct / 100);
        e.p0 = p0; let res = null, how = null, end = null;
        for (let m = 1; m < k.length; m++) { const h = +k[m][2], l = +k[m][3];
          if (sg > 0 ? l <= sp : h >= sp) { res = -e.stopPct; how = 'стоп'; end = +k[m][0]; break; }
          if (sg > 0 ? h >= tp : l <= tp) { res = e.tpPct; how = 'тейк'; end = +k[m][0]; break; } }
        if (res == null && k.length >= LIQ_RULES.hz + 1) { res = (+k[LIQ_RULES.hz][4] / p0 - 1) * 100 * sg; how = 'час (8 год)'; end = +k[LIQ_RULES.hz][0]; }
        if (res != null) { e.pct = +(res - LIQ_RULES.fee).toFixed(3); e.R = +(e.pct / e.stopPct).toFixed(3); e.how = how; e.tEnd = end; e.exitP = +(p0 * (1 + sg * res / 100)).toPrecision(7); e.st = 'done'; }
      } catch (er) { e.err = er.message; }
    }
    const cut = now - 60 * 864e5; LST.list = LST.list.filter(e => e.t >= cut);
  }
  function mSummary() {
    const out = [], posR = R.dep * R.riskPct / 100;
    for (const kd of ['MG']) for (const sd of ['*', 'L', 'S']) {
      const f = e => e.kind === kd && (sd === '*' || e.side === sd);
      const L = M.list.filter(e => e.st === 'done' && f(e));
      const gp = L.filter(e => e.R > 0).reduce((a, e) => a + e.R, 0), gl = -L.filter(e => e.R < 0).reduce((a, e) => a + e.R, 0);
      out.push({ kind: kd, side: sd, n: L.length, open: M.list.filter(e => e.st === 'open' && f(e)).length,
        win: L.length ? +(L.filter(e => e.R > 0).length / L.length).toFixed(3) : null, sumR: +(gp - gl).toFixed(2), pf: gl > 0 ? +(gp / gl).toFixed(2) : null, usd: +((gp - gl) * posR).toFixed(2) });
    }
    return out;
  }

  const stR = L => { const posR = R.dep * R.riskPct / 100, gp = L.filter(e => e.R > 0).reduce((a, e) => a + e.R, 0), gl = -L.filter(e => e.R < 0).reduce((a, e) => a + e.R, 0);
    return { n: L.length, win: L.length ? +(L.filter(e => e.R > 0).length / L.length).toFixed(3) : null, sumR: +(gp - gl).toFixed(2), pf: gl > 0 ? +(gp / gl).toFixed(2) : null, usd: +((gp - gl) * posR).toFixed(2) }; };
  function mfRetro() { // дорахунок: закриті угоди магніту MG з 18.12 → що пропустив би фільтр (на момент входу, без майбутнього); ліміти MG, не MGF
    const D = M.list.filter(e => e.kind === 'MG' && e.st === 'done'), cache = new Map(), ok = [], cut = [];
    for (const e of D) { const k = Math.floor(e.t / 3600e3); let T = cache.get(k); if (T === undefined) { T = trendAt(e.t); cache.set(k, T); } if (!T) continue;
      const d = mfDecide(e.c, e.side, e.p, e.t, T); (d.ok ? ok : cut).push(e); }
    MFR = { t: Date.now(), from: D.length ? Math.min(...D.map(e => e.t)) : null, ok: stR(ok), cut: stR(cut), all: stR(ok.concat(cut)) };
  }
  function mfSummary() {
    const D = MF.list.filter(e => e.st === 'done'), rows = [];
    const add = (k, name, f) => { const L = D.filter(f); rows.push({ k, name, ...stR(L), open: MF.list.filter(e => e.st === 'open' && f(e)).length }); };
    add('ok', 'Взяв (у бік тренду або від границі флету)', e => e.ok); add('okL', '— з них лонги', e => e.ok && e.side === 'L'); add('okS', '— з них шорти', e => e.ok && e.side === 'S');
    add('okT', '— у тренді', e => e.ok && e.mode === 'trend'); add('okF', '— у флеті від границь', e => e.ok && e.mode === 'flat');
    add('cut', 'Відсіяв фільтр (для порівняння)', e => !e.ok);
    return rows;
  }
  return {
    async update() {
      if (!ready || busy) return; busy = true;
      const now = Date.now();
      try {
        try { if (K.BTC) await refresh('BTC'); } catch (e) { log('BTC 5m', e.message); }
        try { if (K.BTC) { const T = trend1h(aggr(K.BTC, 60, now)); TR = T; } } catch (e) { log('тренд 1h', e.message); }
        for (const c of LIST) { if (!K[c]) continue; try { await refresh(c); await magnet(c, now); } catch (e) { log('свіпи', c, e.message); } await sleep(150); }
        await evalModel(now); writeJ(F('liq-model.json'), M);
        try { await evalModel(now, MF); writeJ(F('mg-trend.json'), MF); if (!MFR || now - MFR.t > 15 * 60e3) mfRetro(); } catch (e) { log('MGF eval', e.message); }
        try { await evalModel(now, MW); writeJ(F('mg-wall.json'), MW); } catch (e) { log('MGW eval', e.message); }
      } finally { busy = false; }
    },
    mgTrend() { return { since: MF.since, rules: MGF_RULES, ready, trend: TR, summary: mfSummary(), retro: MFR, last: MF.list.slice(-120).reverse() }; },
    mgWall() { const D = MW.list.filter(e => e.st === 'done'), row = (k, name, f) => ({ k, name, ...stR(D.filter(f)), open: MW.list.filter(e => e.st === 'open' && f(e)).length });
      return { since: MW.since, rules: MGW_RULES, ready, summary: [row('ok', 'Стіна за спиною (взяв)', e => e.ok), row('okL', '— з них лонги', e => e.ok && e.side === 'L'), row('okS', '— з них шорти', e => e.ok && e.side === 'S'), row('ctl', 'Без стіни (контроль)', e => !e.ok)], last: MW.list.slice(-150).reverse() }; },
    mgDraw() { return MF.list.filter(e => e.ok).concat(MW.list.filter(e => e.ok)); },
    model(all) { const L = M.list.filter(e => e.kind === 'MG'); return { since: M.since, rules: LIQ_RULES, ready, total: L.length, summary: mSummary(), last: (all ? L : L.slice(-80)).slice().reverse() }; }, // ?all=1 — увесь журнал для аналізу (20.12)
  };
}
