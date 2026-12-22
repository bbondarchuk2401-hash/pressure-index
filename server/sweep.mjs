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

// МОДЕЛЬ «ЛІКВІДНІСТЬ» (18.12.2026, Богдан: «підкоригуй програму пошуку сетапів… подивимось на журналі»; основа — study-2026-12-18-liquidity-targets-big-collection).
// Записано ДО перевірки:
//  Рівні: незняті свінги 15m (фрактал 5+5, за 7 днів), хай/лой останніх 24 год, хай/лой Азії сьогодні (00–06 UTC, після 06 UTC). Незнятий = ціна після нього за нього не заходила.
//  «Магніт» (MG): ціль — найближчий незнятий рівень. Верх у ≥ 3 рази ближче за низ → лонг (і дзеркально). Якщо відстані різняться < 1,5 раза:
//    стіни (≥ ×5) між ціною і нижнім рівнем ≥ 2× стін між ціною і верхнім → лонг (дзеркально); інакше золота лінія Дельта +++ ≥ +0,5 → лонг, ≤ −0,5 → шорт.
//    Ціль 0,8–4 % від ціни; тейк — за 0,05 % до рівня; стоп = max(1 %, ½ відстані до цілі) з протилежного боку; 8 год; комісія 0,1 %; ≤ 10 відкритих; монета — одна відкрита, наступна ≥ 1 год після закриття.
//  «Розворот від лою» (DL): зняття лою доби / 3 днів / тижня з поверненням ≤ 15 хв (з журналу зняттів) → лонг; стоп за екстремум −0,2 % (1–3 %);
//    тейк — найближчий незнятий хай, якщо він ≥ 1R, інакше 2R; 8 год. Шортів від зняття хаю не відкриває (дані: хай частіше пробивають далі).
//  Ризик 0,5 % від 945 $ (1R = 4,725 $). Висновки — від ≥ 30 закритих на тип.
//  18.12 10:10 (Богдан: «поєднай до цього аномалію»): кожен запис позначається аномалією стакану (біди ±1 % ≥ 65 % / ≤ 35 %, як у Радарі);
//  правила входу НЕ змінюються, у підсумку окремі групи «+ аномалія в бік угоди» (+A) і «без неї» (−A).
//  18.12 21:22 (Богдан: «ринок росте — шукаємо лонги, падає — шорти… не поруш роботу самої системи, тільки допоможи їй визначати, куди йде ринок
//  і хто повинен працювати»). Записано ДО перевірки:
//   ПЕРЕМИКАЧ РЕЖИМУ (rg): BTC 4h з 5m Binance Perp (лише закриті 4h). Свінги — фрактал 3+3. Злам угору = закриття 4h вище останнього незламаного
//   свінг-хаю; захисний лой = мінімум від того свінгу до свічки зламу. Режим «лонг» — останній злам угору і ціна BTC вище захисного лою; «шорт» — дзеркально;
//   інакше (злам ще не підтверджено або ціна за захисним рівнем) — «невизначено». 1h не використовується: злам 1h проти 4h — це і є відкат, на якому працює DL.
//   Правила входу MG і DL НЕ змінюються: кожен сетап, як і раніше, записується, лише позначається rg / rgOk («в режимі» чи ні).
//   «Розворот від хаю» (DH) — дзеркало DL: зняття хаю доби / 3 днів / тижня з поверненням ≤ 15 хв → шорт; стоп за екстремум +0,2 % (1–3 %);
//   тейк — найближчий незнятий лой, якщо ≥ 1R, інакше 2R; 8 год. DH не займає місць MG/DL (окремий ліміт: одна відкрита DH на монету; монету з відкритою MG/DL пропускає).
//   «Працює за перемикачем» (+R): MG у бік режиму, DL лише в режимі «лонг», DH лише в режимі «шорт». −R — те, що перемикач відсіяв (поза режимом / невизначено).
//   Висновки — від ≥ 30 закритих у +R і з днями падіння ринку.
export const LIQ_RULES = { ratioStrong: 3, ratioTie: 1.5, wallK: 2, goldTh: 0.5, minT: 0.8, maxT: 4, tpPad: 0.05, minStop: 1, hz: 480, fee: 0.1, maxOpen: 10, gapMin: 60, rgFr: 3, rgTf: 240 };

// структура: останній злам за закриттям (фрактал n+n). bars = [[t,o,h,l,c]] → { dir:'L'|'S', lev, prot, t } або null
export function lastBreak(bars, n) {
  let SH = null, SL = null, br = null;
  for (let i = 0; i < bars.length; i++) {
    const j = i - n; // свінг на j підтверджено на i
    if (j >= n) {
      let isH = true, isL = true;
      for (let k = j - n; k <= j + n; k++) { if (k === j) continue; if (bars[k][2] >= bars[j][2]) isH = false; if (bars[k][3] <= bars[j][3]) isL = false; }
      if (isH) SH = { j, p: bars[j][2] }; if (isL) SL = { j, p: bars[j][3] };
    }
    const c = bars[i][4];
    if (SH && i > SH.j && c > SH.p) { let pr = Infinity; for (let k = SH.j; k <= i; k++) pr = Math.min(pr, bars[k][3]); br = { dir: 'L', lev: SH.p, prot: pr, t: bars[i][0] }; SH = null; }
    else if (SL && i > SL.j && c < SL.p) { let pr = -Infinity; for (let k = SL.j; k <= i; k++) pr = Math.max(pr, bars[k][2]); br = { dir: 'S', lev: SL.p, prot: pr, t: bars[i][0] }; SL = null; }
  }
  return br;
}
// 5m → закриті бари таймфрейму tf (хв)
export function aggr(L, tf, now) {
  const P = tf * 60e3, need = tf / 5, m = new Map();
  for (const x of L) { const k = Math.floor(x[0] / P) * P; const b = m.get(k); if (!b) m.set(k, [k, x[1], x[2], x[3], x[4], 1]); else { b[2] = Math.max(b[2], x[2]); b[3] = Math.min(b[3], x[3]); b[4] = x[4]; b[5]++; } }
  return [...m.values()].filter(b => b[5] === need && b[0] + P <= now).sort((a, b) => a[0] - b[0]).map(b => b.slice(0, 5));
}
// режим ринку з 5m свічок BTC
export function regimeOf(L, now, R = LIQ_RULES) {
  if (!L || L.length < 600) return { dir: null, why: 'режим: свічок BTC ще немає' };
  const p = L[L.length - 1][4], b = aggr(L, R.rgTf, now), br = lastBreak(b, R.rgFr);
  const f = x => (+x).toFixed(1).replace('.', ','), tm = t => new Date(t).toISOString().slice(5, 16).replace('T', ' ').replace(/^(\d\d)-(\d\d)/, '$2.$1');
  if (!br) return { dir: null, p, why: 'режим: зламу структури BTC 4h за 7 днів немає → невизначено' };
  const ok = br.dir === 'L' ? p > br.prot : p < br.prot;
  const txt = `BTC 4h: злам ${br.dir === 'L' ? 'угору' : 'вниз'} ${f(br.lev)} (${tm(br.t)} UTC), захисний ${br.dir === 'L' ? 'лой' : 'хай'} ${f(br.prot)}, ціна ${f(p)}`;
  return { ...br, dir: ok ? br.dir : null, brDir: br.dir, p, why: ok ? `режим ${br.dir === 'L' ? 'ЛОНГ' : 'ШОРТ'} — ${txt}` : `режим НЕВИЗНАЧЕНО — ${txt}: ціна вже за захисним рівнем` };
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

export function startSweeps({ LIST, F, log, J, readJ, writeJ, WALLS, ICE, sleep, pushAll, PAGE }) {
  const R = SWEEP_RULES, K = {}; // c -> [[t,o,h,l,c]] закриті 5m
  const S = readJ(F('sweeps.json'), { since: Date.now(), rules: R, list: [] });
  const M = readJ(F('liq-model.json'), { since: Date.now(), rules: LIQ_RULES, list: [] }); // модель «Ліквідність» (з 18.12)
  const MF = readJ(F('mg-trend.json'), { since: Date.now(), rules: MGF_RULES, list: [] }); // магніт за трендом BTC 1h (з 21.12), лише спостереження
  const MW = readJ(F('mg-wall.json'), { since: Date.now(), rules: MGW_RULES, list: [] }); // магніт + стіна за спиною (з 22.12), лише спостереження
  let TR = { dir: null, why: 'BTC 1h: ще не пораховано' }, MFR = null; // TR — напрям зараз; MFR — дорахунок по журналу MG
  const seen = new Set(S.list.map(e => e.key));
  let ready = false, busy = false, RG = { dir: null, why: 'режим: ще не пораховано' };
  // позначка перемикача режиму (правила входу не змінює): rgOk — сетап у бік режиму ринку
  // 19.12 13:33 (Богдан: «Да запусти… треба враховувати все, чим більше аналітики, тим краще»). ВАРІАНТИ ПЕРЕМИКАЧА — лише позначки, входи не змінюють.
  // Записано ДО перевірки:
  //  h4   — BTC 4h структура (поточний перемикач, rg).
  //  h1   — те саме на BTC 1h (фрактал 3+3, захисний рівень).
  //  sw   — останнє зняття BTC лою / хаю доби, 3 днів чи тижня з поверненням ≤ 15 хв (журнал зняттів): лой → «лонг», хай → «шорт»;
  //         скасовується (невизначено), якщо після зняття ціна пішла за його екстремум.
  //  br   — ширина ринку: у скількох монетах списку останній злам 1h угору / вниз (і ціна не за захисним рівнем); ≥ 60 % монет з даними → цей бік.
  //  vote — голосування: ≥ 3 з 4 (h4, h1, sw, br) в один бік.
  //  Кожен запис MG/DL/DH отримує rv (стан усіх варіантів у момент входу); записи до 19.12 13:40 дораховано з тих самих 5m свічок (на момент входу, без майбутнього).
  //  Історія перемикань — rgHist (кожна зміна будь-якого варіанту; при першому запуску дораховано за 7 днів кроком 15 хв).
  const RV_NAMES = { h4: 'BTC 4h структура (поточний)', h1: 'BTC 1h структура', sw: 'Зняття лою / хаю доби BTC', br: 'Ширина ринку 1h (≥ 60 % монет)', vote: 'Голосування ≥ 3 з 4' };
  let RV = null;
  const cutK = (L, t) => { if (!L) return null; let n = L.length; while (n > 0 && L[n - 1][0] + 300e3 > t) n--; return L.slice(0, n); };
  function variantsAt(t) {
    const B = cutK(K.BTC, t); if (!B || B.length < 600) return null;
    const p = B[B.length - 1][4];
    const h4 = regimeOf(B, t).dir, h1 = regimeOf(B, t, { ...LIQ_RULES, rgTf: 60 }).dir;
    let sw = null; const ev = S.list.filter(e => e.c === 'BTC' && e.t <= t && ['доба', '3 дні', 'тиждень'].includes(e.win)).sort((a, b) => a.t - b.t).pop();
    if (ev) { const after = B.filter(x => x[0] >= ev.t); const broke = ev.side === 'L' ? after.some(x => x[3] < ev.ext) : after.some(x => x[2] > ev.ext); sw = broke ? null : ev.side; }
    let nL = 0, nS = 0, tot = 0;
    for (const c of LIST) { const L = cutK(K[c], t); if (!L || L.length < 600) continue; tot++; const br = lastBreak(aggr(L, 60, t), LIQ_RULES.rgFr), q = L[L.length - 1][4];
      if (br && (br.dir === 'L' ? q > br.prot : q < br.prot)) { if (br.dir === 'L') nL++; else nS++; } }
    const br = tot && nL >= 0.6 * tot ? 'L' : tot && nS >= 0.6 * tot ? 'S' : null;
    const v = [h4, h1, sw, br], vote = v.filter(x => x === 'L').length >= 3 ? 'L' : v.filter(x => x === 'S').length >= 3 ? 'S' : null;
    return { h4, h1, sw, br, vote, nL, nS, tot, p: +p.toPrecision(7), swAt: ev ? ev.t : null };
  }
  function rvNote() { const H = M.rgHist || (M.rgHist = []), x = RV; if (!x) return; const k = ['h4', 'h1', 'sw', 'br', 'vote'].map(v => x[v] || '-').join('');
    const last = H[H.length - 1]; if (!last || last.k !== k) H.push({ t: Date.now(), k, ...x }); const cut = Date.now() - 60 * 864e5; while (H.length && H[0].t < cut) H.shift(); }
  let rvBack = false;
  function rvBackfill(now) { // один раз після старту
    rvBack = true;
    for (const e of M.list) if (!e.rv) { try { const x = variantsAt(e.t); if (x) e.rv = x; } catch {} }
    if (!(M.rgHist && M.rgHist.length)) { const H = []; const B = K.BTC; if (!B) return; let prev = null;
      for (let t = Math.floor((B[0][0] + 2.5 * 864e5) / 900e3) * 900e3; t <= now; t += 900e3) { let x = null; try { x = variantsAt(t); } catch {} if (!x) continue;
        const k = ['h4', 'h1', 'sw', 'br', 'vote'].map(v => x[v] || '-').join(''); if (k !== prev) { H.push({ t, k, ...x, back: 1 }); prev = k; } }
      M.rgHist = H; }
  }
  function rvSummary() {
    const posR = R.dep * R.riskPct / 100, st = L => { const gp = L.filter(e => e.R > 0).reduce((a, e) => a + e.R, 0), gl = -L.filter(e => e.R < 0).reduce((a, e) => a + e.R, 0);
      return { n: L.length, win: L.length ? +(L.filter(e => e.R > 0).length / L.length).toFixed(3) : null, sumR: +(gp - gl).toFixed(2), pf: gl > 0 ? +(gp / gl).toFixed(2) : null, usd: +((gp - gl) * posR).toFixed(2) }; };
    const D = M.list.filter(e => e.st === 'done' && e.rv), base = D.filter(e => e.kind !== 'DH');
    const out = [{ v: 'all', name: 'Без перемикача (магніт + від лою, усі)', in: st(base), out: null, dh: st(D.filter(e => e.kind === 'DH')) }];
    for (const v of Object.keys(RV_NAMES)) out.push({ v, name: RV_NAMES[v], in: st(base.filter(e => e.rv[v] === e.side)), out: st(base.filter(e => e.rv[v] !== e.side)), dh: st(D.filter(e => e.kind === 'DH' && e.rv[v] === 'S')) });
    return out;
  }
  const rgTag = side => ({ rg: RG.dir, rgOk: RG.dir === side, rgWhy: RG.why, rv: RV });
  const rgTxt = side => RG.dir === side ? `перемикач: ${RG.why} → В РЕЖИМІ` : `перемикач: ${RG.why} → ПОЗА РЕЖИМОМ (відсіяв би)`;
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
          m0: mids, st: 'open', dpNeed: 1,
          why: `Знято ${side === 'L' ? 'лой' : 'хай'} (${top}) ${(+lev).toPrecision(6)}, прокол до ${(+ext).toPrecision(6)}, ціна повернулась за рівень. Слід: ` +
            [I ? `айсберг ${ice.length} шт.` : 'айсберга немає', W ? `стіна ${wS.length ? 'спот' : ''}${wS.length && wP.length ? '+' : ''}${wP.length ? 'перп' : ''}` : 'стіни немає',
             Fl == null ? 'потоку ще немає' : `потік 15 хв ${Fl ? 'за розворот' : 'проти'} (спот ${Math.round(nS / 1e3)} тис. $, перп ${Math.round(nP / 1e3)} тис. $)`].join(', ') });
        try { dayLow(S.list[S.list.length - 1], now); } catch (er) { log('DL', er.message); }
        try { dayHigh(S.list[S.list.length - 1], now); } catch (er) { log('DH', er.message); }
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
  const mOpen = () => M.list.filter(e => e.st === 'open' && e.kind !== 'DH'); // DH не займає місць MG/DL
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
    const mgBlocked = M.list.some(e => e.kind !== 'DH' && e.c === c && (e.st === 'open' || now - (e.tEnd || e.t) < LIQ_RULES.gapMin * 60e3)) || mOpen().length >= LIQ_RULES.maxOpen;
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
    why.push(anTxt(an, side)); why.push(rgTxt(side));
    M.list.push({ id: `MG-${c}-${now}`, kind: 'MG', t: now, c, side, p, tgtP: tgt.p, tgtTyp: tgt.typ, tpPct: +tpPct.toFixed(3), stopPct: +stopPct.toFixed(3), an: an && an.sh, anOk: an ? an.side === side : null, ...rgTag(side), why: why.join('; '), st: 'open' });
    log('ліквідність: МАГНІТ', c, side, tgt.typ, dist.toFixed(2));
  }
  function dayLow(e, now) { // з журналу зняттів
    if (e.side !== 'L' || !['доба', '3 дні', 'тиждень'].includes(e.win)) return;
    if (M.list.some(x => x.kind !== 'DH' && x.c === e.c && x.st === 'open')) return;
    const LV = levels(e.c), p = LV ? LV.p : null; if (!p) return;
    const stopPct = Math.max(LIQ_RULES.minStop, (p - e.ext * 0.998) / p * 100); if (stopPct > 3) return;
    const du = LV.up ? (LV.up.p / p - 1) * 100 : null, tpPct = du != null && du - LIQ_RULES.tpPad >= stopPct ? du - LIQ_RULES.tpPad : 2 * stopPct;
    const LN = { 'доба': 'лой доби', '3 дні': 'лой 3 днів', 'тиждень': 'лой тижня' };
    const why = `Знято ${LN[e.win]} ${fmtP(e.lev)} (прокол до ${fmtP(e.ext)}) і ціна повернулась вище за ≤ 15 хв (на 16–18.12 після зняття лою доби з поверненням: розворот ≥ 2 % — 35 %, продовження ≥ 2 % — 18 %); ` +
      (e.I ? 'на рівні був айсберг на купівлю; ' : '') + (e.W ? `на рівні стіна покупця (${e.wS ? 'спот' : ''}${e.wS && e.wP ? '+' : ''}${e.wP ? 'перп' : ''}); ` : '') + (e.F ? 'потік за 15 хв у плюс; ' : e.F === false ? 'потік за 15 хв ще в мінус; ' : '') +
      `ціль ${du != null && du - LIQ_RULES.tpPad >= stopPct ? LV.up.typ + ' ' + fmtP(LV.up.p) : '2R'}; тейк +${tpPct.toFixed(2).replace('.', ',')} %, стоп −${stopPct.toFixed(2).replace('.', ',')} %`;
    const an = anomaly(e.c);
    M.list.push({ id: `DL-${e.c}-${now}`, kind: 'DL', t: now, c: e.c, side: 'L', p, tpPct: +tpPct.toFixed(3), stopPct: +stopPct.toFixed(3), an: an && an.sh, anOk: an ? an.side === 'L' : null, ...rgTag('L'), why: why + '; ' + anTxt(an, 'L') + '; ' + rgTxt('L'), st: 'open' });
    log('ліквідність: РОЗВОРОТ ВІД ЛОЮ', e.c, e.win);
  }
  function dayHigh(e, now) { // DH — дзеркало DL (з 18.12 21:30)
    if (e.side !== 'S' || !['доба', '3 дні', 'тиждень'].includes(e.win)) return;
    if (M.list.some(x => x.c === e.c && x.st === 'open')) return; // одна відкрита на монету: DH не відкривається поверх MG/DL і другої DH
    if (M.list.some(x => x.kind === 'DH' && x.c === e.c && now - (x.tEnd || x.t) < LIQ_RULES.gapMin * 60e3)) return; // 19.12: пауза ≥ 1 год після попередньої DH (як у MG)
    const LV = levels(e.c), p = LV ? LV.p : null; if (!p) return;
    const stopPct = Math.max(LIQ_RULES.minStop, (e.ext * 1.002 - p) / p * 100); if (stopPct > 3) return;
    const dd = LV.dn ? (1 - LV.dn.p / p) * 100 : null, useLv = dd != null && dd - LIQ_RULES.tpPad >= stopPct, tpPct = useLv ? dd - LIQ_RULES.tpPad : 2 * stopPct;
    const HN = { 'доба': 'хай доби', '3 дні': 'хай 3 днів', 'тиждень': 'хай тижня' };
    const why = `Знято ${HN[e.win]} ${fmtP(e.lev)} (прокол до ${fmtP(e.ext)}) і ціна повернулась нижче за ≤ 15 хв; ` +
      (e.I ? 'на рівні був айсберг на продаж; ' : '') + (e.W ? `на рівні стіна продавця (${e.wS ? 'спот' : ''}${e.wS && e.wP ? '+' : ''}${e.wP ? 'перп' : ''}); ` : '') + (e.F ? 'потік за 15 хв у мінус; ' : e.F === false ? 'потік за 15 хв ще в плюс; ' : '') +
      `ціль ${useLv ? LV.dn.typ + ' ' + fmtP(LV.dn.p) : '2R'}; тейк +${tpPct.toFixed(2).replace('.', ',')} %, стоп −${stopPct.toFixed(2).replace('.', ',')} %`;
    const an = anomaly(e.c);
    M.list.push({ id: `DH-${e.c}-${now}`, kind: 'DH', t: now, c: e.c, side: 'S', p, tpPct: +tpPct.toFixed(3), stopPct: +stopPct.toFixed(3), an: an && an.sh, anOk: an ? an.side === 'S' : null, ...rgTag('S'), why: why + '; ' + anTxt(an, 'S') + '; ' + rgTxt('S'), st: 'open' });
    log('ліквідність: РОЗВОРОТ ВІД ХАЮ', e.c, e.win);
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
    for (const kd of ['MG', 'DL', 'DH', '*', 'MG+A', 'DL+A', '*+A', '*-A', 'MG+R', 'DL+R', 'DH+R', '*+R', '*-R']) for (const sd of ['*', 'L', 'S']) {
      const base = kd.replace(/[+-][AR]$/, ''), aF = kd.endsWith('+A') ? true : kd.endsWith('-A') ? false : null, rF = kd.endsWith('+R') ? true : kd.endsWith('-R') ? false : null;
      // +R / −R — лише записи з позначкою перемикача (з 18.12 21:30); старіші в ці рядки не входять
      // 19.12 (Богдан: «згоден»): «*» = лише MG + DL; DH — окремий тіньовий журнал, у загальні рядки не входить
      const f = e => (base === '*' ? e.kind !== 'DH' : e.kind === base) && (sd === '*' || e.side === sd) && (aF == null || (aF ? e.anOk === true : e.anOk !== true)) && (rF == null || e.rgOk === rF);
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
        try { if (K.BTC) { await refresh('BTC'); RG = regimeOf(K.BTC, now); } } catch (e) { log('режим', e.message); }
        try { if (K.BTC) { if (!rvBack) rvBackfill(now); RV = variantsAt(now + 1); rvNote(); } } catch (e) { log('варіанти режиму', e.message); }
        try { if (K.BTC) { const T = trend1h(aggr(K.BTC, 60, now)); TR = T; } } catch (e) { log('тренд 1h', e.message); }
        for (const c of LIST) { if (!K[c]) continue; try { await refresh(c); detect(c, now, mids, flow15 ? flow15[c] : null); await magnet(c, now); } catch (e) { log('свіпи', c, e.message); } await sleep(150); }
        await evalModel(now); writeJ(F('liq-model.json'), M);
        try { await evalModel(now, MF); writeJ(F('mg-trend.json'), MF); if (!MFR || now - MFR.t > 15 * 60e3) mfRetro(); } catch (e) { log('MGF eval', e.message); }
        try { await evalModel(now, MW); writeJ(F('mg-wall.json'), MW); } catch (e) { log('MGW eval', e.message); }
        for (const e of S.list) if (e.dpNeed) { try { const x = await deltaPP(e.c, now); if (x) { const sg = e.side === 'L'; e.dp = { ...x, abs: sg ? x.absB : x.absS, turn: sg ? x.up : x.dn, side: x.gold == null ? null : (sg ? x.gold > 0 : x.gold < 0) }; } } catch (er) { e.dpErr = er.message; } delete e.dpNeed; }
        await evaluate(now, mids);
        writeJ(F('sweeps.json'), S);
      } finally { busy = false; }
    },
    get() { return { since: S.since, rules: R, ready, total: S.list.length, summary: summary(), last: S.list.slice(-60).reverse().map(({ m0, ...e }) => e) }; },
    mgTrend() { return { since: MF.since, rules: MGF_RULES, ready, trend: TR, summary: mfSummary(), retro: MFR, last: MF.list.slice(-120).reverse() }; },
    mgWall() { const D = MW.list.filter(e => e.st === 'done'), row = (k, name, f) => ({ k, name, ...stR(D.filter(f)), open: MW.list.filter(e => e.st === 'open' && f(e)).length });
      return { since: MW.since, rules: MGW_RULES, ready, summary: [row('ok', 'Стіна за спиною (взяв)', e => e.ok), row('okL', '— з них лонги', e => e.ok && e.side === 'L'), row('okS', '— з них шорти', e => e.ok && e.side === 'S'), row('ctl', 'Без стіни (контроль)', e => !e.ok)], last: MW.list.slice(-150).reverse() }; },
    mgDraw() { return MF.list.filter(e => e.ok).concat(MW.list.filter(e => e.ok)); },
    model(all) { return { since: M.since, rules: LIQ_RULES, ready, regime: RG, variants: RV, rvNames: RV_NAMES, rv: rvSummary(), rgHist: (M.rgHist || []).slice(-60).reverse(), total: M.list.length, summary: mSummary(), last: (all ? M.list : M.list.slice(-80)).slice().reverse() }; }, // ?all=1 — увесь журнал для аналізу (20.12)
  };
}
