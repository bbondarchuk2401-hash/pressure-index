// Самонавчання «Аналізу» (з 14.12.2026). Запускається з analysis.mjs.
// Ідея: раз на тиждень програма сама перераховує, які чинники реально дають прибуток, і де ставити TP2.
// Запобіжники від підгонки під історію:
//   • мінімум MIN_ALL закритих угод; чинник змінює оцінку лише при ≥ MIN_BUCKET угод у своєму кошику (ще й зі «стисненням» до середнього);
//   • навчання на старіших 2/3 угод, перевірка на новіших 1/3 (яких модель «не бачила»);
//   • модель-кандидат спершу живе в тіні: лише ставить свій прогноз кожному новому сетапу;
//     замінює правила, тільки якщо на свіжих угодах (після свого створення) краща за правила;
//   • якщо активна модель на наступних угодах гірша за правила — автоматичний відкат;
//   • кожна подія пишеться в журнал (learn.log).

export const LEARN = { tMin: 2.0, tMinTest: 1.28, everyD: 7, minAll: 100, minBucket: 30, shrinkK: 30, wCap: 0.3, minPicks: 10, minHalf: 5, margin: 0.05, freshMin: 30, freshPicks: 10, freshD: 7, rollbackN: 30, tp2Opts: [2, 2.5, 3, 3.5, 4] };

const D = 864e5;

// числові чинники сетапу: нові записи мають поле f; для старих (до 14.12) відновлюємо те, що збереглося
export function feat(s) {
  if (s.f) return s.f;
  return { side: s.side === 'long' ? 1 : -1, crowdP: s.crowd && s.crowd.p != null ? s.crowd.p : null, net: s.net ?? 0, book: null, etf: null, fund: null, wall: s.wall === 'own' ? 'own' : s.wall ? 'none' : null, stop: s.stopPct, dist: null, atr: null, hr: new Date(s.t).getUTCHours(), reg: s.reg || null, tp2R: null };
}

// кошики чинників (зрозумілі людині)
const FACT = {
  'сторона': f => f.side > 0 ? 'лонг' : 'шорт',
  'натовп': f => f.crowdP == null ? null : (f.side > 0 ? 'лонг, ' : 'шорт, ') + (f.crowdP >= 0.9 ? 'натовп ≥90%' : f.crowdP >= 0.8 ? 'натовп 80–90%' : 'натовп <80%'),
  'кити/топ-30': f => f.net * f.side >= 3e5 ? 'у бік угоди' : f.net * f.side <= -3e5 ? 'проти угоди' : 'тихо',
  'стакан ±0,5%': f => f.book == null ? null : f.book >= 0.58 ? 'за вхід' : f.book <= 0.42 ? 'проти входу' : 'рівно',
  'стіни': f => f.wall == null ? null : f.wall === 'own' ? 'своя стіна перед стопом' : 'без своєї стіни',
  'фандинг': f => f.fund == null ? null : (f.side < 0 ? f.fund > 0.0025 : f.fund < -0.001) ? 'платить натовп' : 'звичайний',
  'режим ринку': f => f.reg || null,
  'стоп': f => f.stop == null ? null : f.stop < 1 ? '<1%' : f.stop <= 1.5 ? '1–1,5%' : '>1,5%',
  'відстань до входу': f => f.dist == null ? null : f.dist < 0.8 ? '<0,8%' : f.dist <= 1.5 ? '0,8–1,5%' : '>1,5%',
  'сесія (UTC)': f => f.hr == null ? null : f.hr < 7 ? 'Азія 00–07' : f.hr < 13 ? 'Європа 07–13' : f.hr < 21 ? 'США 13–21' : 'ніч 21–24',
};

const sum = a => a.reduce((p, x) => p + x, 0);
const pfOf = a => { const w = sum(a.filter(x => x > 0)), l = -sum(a.filter(x => x < 0)); return l ? +(w / l).toFixed(2) : null; };
const stat = a => { const n = a.length, m = n ? sum(a) / n : null, sd = n > 1 ? Math.sqrt(sum(a.map(x => (x - m) ** 2)) / (n - 1)) : null; return { n, R: +sum(a).toFixed(2), avg: m == null ? null : +m.toFixed(3), sd: sd == null ? null : +sd.toFixed(3), pf: pfOf(a) }; };
// t-статистика різниці середніх (Велч): наскільки перевага моделі не схожа на випадковість
// розкид береться по ВСІХ угодах періоду (pooled), а не по малих групах — щоб мала група з випадково малим розкидом не роздувала t
const tStat = (m, b, sd) => (m.n < 2 || b.n < 2 || !sd) ? 0 : +((m.avg - b.avg) / (sd * Math.sqrt(1 / m.n + 1 / b.n))).toFixed(2);

// навчити ваги: для кожного кошика — середній R, стиснутий до загального середнього (k угод «довіри»); менше minBucket — 0
function fit(rows) {
  const g = sum(rows.map(r => r.R)) / rows.length, w = {}, table = [];
  for (const [name, fn] of Object.entries(FACT)) {
    const by = {};
    for (const r of rows) { const b = fn(feat(r)); if (b == null) continue; (by[b] ||= []).push(r.R); }
    for (const [b, a] of Object.entries(by)) {
      const m = sum(a) / a.length, sh = (a.length * m + LEARN.shrinkK * g) / (a.length + LEARN.shrinkK);
      const d = a.length >= LEARN.minBucket ? Math.max(-LEARN.wCap, Math.min(LEARN.wCap, sh - g)) : 0; // вплив одного чинника не більше ±0,3R
      (w[name] ||= {})[b] = +d.toFixed(4);
      table.push({ f: name, b, n: a.length, avg: +m.toFixed(3), d: +d.toFixed(3) });
    }
  }
  return { g: +g.toFixed(4), w, table };
}
export function pred(m, s) { if (!m) return null; const f = feat(s); let p = m.g; for (const [name, fn] of Object.entries(FACT)) { const b = fn(f); if (b != null && m.w[name] && m.w[name][b] != null) p += m.w[name][b]; } return +p.toFixed(4); }

// поріг прогнозу: модель бере ТАКУ Ж частку угод, як той, хто зараз обирає (правила/активна модель), — 10…50%.
// Так порівнюється саме вміння вибирати кращі угоди, а не «більше угод = більша сума R».
function pickThr(m, rows, share) {
  const ps = rows.map(r => pred(m, r)).sort((a, b) => b - a);
  const k = Math.max(LEARN.minPicks, Math.round(rows.length * Math.max(0.1, Math.min(0.5, share))));
  return ps[Math.min(k, ps.length) - 1];
}

// R при іншому TP2 — оцінка з макс. ходу ціни (mfe). Консервативно: якщо стара ціль була ближча, а нової ціна не досягла — вважаємо беззбиток
function rWithTp2(r, X, CFG) {
  if (r.mfe == null) return null;
  const be = 0.3 * CFG.tp1R - 0.7 * CFG.feeTaker / (r.stopPct / 100);
  if (r.res === 'стоп') return r.R;
  if (r.mfe >= X && r.mfe >= CFG.tp1R) return +(0.3 * CFG.tp1R + 0.7 * X).toFixed(3);
  const x0 = r.tp2R0 ?? CFG.tp2R;
  if (r.res === 'TP2' && X > x0) return +be.toFixed(3);
  return r.R;
}

// компактний архів закритих угод (180 днів) — щоб навчання бачило більше за 45 днів журналу
export function archive(state, NOW) {
  state.arch ||= [];
  const have = new Set(state.arch.map(a => a.id));
  for (const s of [...state.setups, ...state.shadow]) {
    if (s.st !== 'closed' || have.has(s.id) || s.mfe == null) continue;
    const risk = Math.abs(s.entry - s.stop);
    state.arch.push({ id: s.id, c: s.c, side: s.side, t: s.t, tc: s.tc, score: s.score, f: feat(s), R: s.R, res: s.res, mfe: s.mfe, mae: s.mae, stopPct: s.stopPct, tp2R0: +(Math.abs(s.tp2 - s.entry) / risk).toFixed(2), shadow: !!s.shadow, lpA: s.lpA ?? null, lpAV: s.lpAV ?? null, lpC: s.lpC ?? null, lpCV: s.lpCV ?? null });
  }
  state.arch = state.arch.filter(a => NOW - a.t < 180 * D);
  // R могли перерахувати (комісії) — оновлюємо
  const byId = new Map([...state.setups, ...state.shadow].map(s => [s.id, s]));
  for (const a of state.arch) { const s = byId.get(a.id); if (s && s.st === 'closed') a.R = s.R; }
}

// хто зараз обирає сетапи: активна модель або ручні правила (оцінка ≥ minScore)
function curPick(L, CFG) {
  if (L.active) { const v = L.active.v, thr = L.active.thr; return { name: `модель v${v}`, ok: a => a.lpAV === v, pick: a => a.lpA >= thr, pickT: r => pred(L.active, r) >= thr }; }
  return { name: 'правила', ok: () => true, pick: a => a.score >= CFG.minScore, pickT: r => r.score >= CFG.minScore };
}
// «краща» = більша сума R І більший середній R (з запасом margin) І вибірка не замала
// а також: різниця середніх статистично значуща (t ≥ 1,65 — шанс, що це випадковість, ≈5%)
function better(m, b, sd, minN, tMin = LEARN.tMin) { return m.n >= minN && b.n >= LEARN.minPicks && m.R >= b.R && (m.avg ?? -9) >= (b.avg ?? -9) + LEARN.margin && tStat(m, b, sd) >= tMin; }

// головний крок. Запобіжники від хибного навчання (підгонки під історію):
//  1) мінімум 100 закритих угод; чинник впливає лише при ≥30 угодах у кошику, вплив стиснутий до середнього і обмежений ±0,3R;
//  2) навчання на старіших 2/3 (+ перевага має бути статистично значущою, t ≥ 1,65)
//  2а) навчання на старіших 2/3, перевірка на новіших 1/3 — модель має бути кращою за того, хто зараз обирає сетапи
//     (правила або активна модель), з запасом +0,05R у середньому, І в КОЖНІЙ половині перевірочного періоду окремо;
//  3) пройшовши перевірку, модель ≥7 днів живе в тіні і заміняє поточну, лише якщо краща на свіжих угодах (≥30 угод, ≥10 її виборів);
//  4) активна модель після 30 своїх угод у мінусі і гірша за правила — відкат до правил;
//  5) одна перевірка в тіні за раз, навчання раз на тиждень; кожна подія — у журналі.
export function learnStep(state, NOW, CFG) {
  const L = state.learn ||= { t: 0, log: [], cand: null, active: null, last: null };
  const log = msg => { L.log.unshift({ t: NOW, msg }); L.log = L.log.slice(0, 50); };
  const A = state.arch.slice().sort((a, b) => a.tc - b.tc);

  // 1) кандидат у тіні → перевірка на свіжих угодах проти поточного вибору
  if (L.cand) {
    const cp = curPick(L, CFG), cv = L.cand.v, thr = L.cand.thr;
    const fresh = A.filter(a => a.t > L.cand.t && a.lpCV === cv && cp.ok(a));
    const mp = fresh.filter(a => a.lpC >= thr).map(a => a.R);
    if (fresh.length >= LEARN.freshMin && mp.length >= LEARN.freshPicks && NOW - L.cand.t >= LEARN.freshD * D) {
      const ms = stat(mp), bs = stat(fresh.filter(cp.pick).map(a => a.R)), sdF = stat(fresh.map(a => a.R)).sd;
      L.cand.fresh = { model: ms, cur: bs, vs: cp.name, at: NOW };
      if (better(ms, bs, sdF, LEARN.freshPicks)) { const old = L.active; L.active = { ...L.cand, since: NOW }; L.cand = null; log(`Модель v${cv} УВІМКНЕНО замість «${cp.name}»: на свіжих угодах ${ms.n} уг. ${ms.R}R (сер. ${ms.avg}) проти ${bs.n} уг. ${bs.R}R (сер. ${bs.avg}), t = ${tStat(ms, bs, sdF)}`); }
      else { log(`Модель v${cv} не пройшла перевірку на свіжих угодах: ${ms.n} уг. ${ms.R}R (сер. ${ms.avg}) проти «${cp.name}» ${bs.n} уг. ${bs.R}R (сер. ${bs.avg}), t = ${tStat(ms, bs, sdF)} — залишається «${cp.name}»`); L.cand = null; }
    } else if (NOW - L.cand.t > 28 * D) { log(`Модель v${cv}: за 4 тижні замало свіжих угод (${fresh.length}, її виборів ${mp.length}) — знято з перевірки`); L.cand = null; }
  }
  // 2) активна модель: відкат до правил, якщо після увімкнення в мінусі і гірша за правила
  if (L.active) {
    const v = L.active.v, after = A.filter(a => a.t > L.active.since && a.lpAV === v);
    const mp = after.filter(a => a.lpA >= L.active.thr).map(a => a.R);
    if (mp.length >= LEARN.rollbackN) {
      const ms = stat(mp), bs = stat(after.filter(a => a.score >= CFG.minScore).map(a => a.R)); L.active.live = { model: ms, rules: bs, at: NOW };
      if (ms.R < 0 && bs.R > ms.R) { log(`ВІДКАТ моделі v${v}: після увімкнення ${ms.n} уг. ${ms.R}R, правила ${bs.n} уг. ${bs.R}R — повернено ручні правила`); L.cand = null; L.active = null; }
    }
  }
  // 3) раз на тиждень — нове навчання
  if (NOW - L.t < LEARN.everyD * D) return;
  L.t = NOW;
  const rows = A.filter(a => a.R != null);
  if (rows.length < LEARN.minAll) { L.t = NOW - (LEARN.everyD - 1) * D; L.last = { t: NOW, n: rows.length, status: `мало даних: ${rows.length} закритих угод з ${LEARN.minAll} потрібних` }; if (!L.log.length || L.log[0].msg.indexOf('мало даних') !== 0) log(L.last.status); else L.log[0] = { t: NOW, msg: L.last.status }; return; }
  if (L.cand) { log(`Нове навчання пропущено: модель v${L.cand.v} ще перевіряється в тіні`); return; }
  const cut = Math.floor(rows.length * 2 / 3), train = rows.slice(0, cut), test = rows.slice(cut), half = Math.floor(test.length / 2);
  const cp = curPick(L, CFG), m = fit(train), share = train.filter(cp.pickT).length / train.length, thr = pickThr(m, train, share);
  const mOn = a => pred(m, a) >= thr;
  const mT = stat(test.filter(mOn).map(r => r.R)), bT = stat(test.filter(cp.pickT).map(r => r.R));
  const halves = [test.slice(0, half), test.slice(half)].map(h => ({ model: stat(h.filter(mOn).map(r => r.R)), cur: stat(h.filter(cp.pickT).map(r => r.R)) }));
  const halvesOk = halves.every(h => h.model.n >= LEARN.minHalf && h.model.R > h.cur.R);
  // TP2: яка ціль дала б більше і на навчальних, і на перевірочних
  const tp2 = LEARN.tp2Opts.map(X => { const tr = train.map(r => rWithTp2(r, X, CFG)).filter(x => x != null), te = test.map(r => rWithTp2(r, X, CFG)).filter(x => x != null); return { X, train: +sum(tr).toFixed(2), test: +sum(te).toFixed(2) }; });
  const curTp2 = (L.active && L.active.tp2R) || CFG.tp2R, cur = tp2.find(o => o.X === curTp2), bestT = tp2.slice().sort((a, b) => b.train - a.train)[0];
  const tp2R = bestT && cur && bestT.X !== curTp2 && bestT.train > cur.train * 1.1 && bestT.test > cur.test ? bestT.X : (L.active && L.active.tp2R) || null;
  const sdT = stat(test.map(r => r.R)).sd, ok = better(mT, bT, sdT, LEARN.minPicks, LEARN.tMinTest) && halvesOk; // перший фільтр (t ≥ 1,28); остаточний — на свіжих угодах (t ≥ 1,65)
  const v = (L.vN = (L.vN || 0) + 1);
  L.last = { t: NOW, v, n: rows.length, train: train.length, test: test.length, thr, model: m, testModel: mT, testRules: bT, vs: cp.name, halves, halvesOk, tp2, tp2R, ok, trainRange: [train[0].t, train[train.length - 1].t], testRange: [test[0].t, test[test.length - 1].t] };
  if (ok) { L.cand = { v, t: NOW, g: m.g, w: m.w, thr, tp2R }; log(`Модель v${v} краща за «${cp.name}» на перевірочних угодах (${mT.n} уг. ${mT.R}R, сер. ${mT.avg} проти ${bT.n} уг. ${bT.R}R, сер. ${bT.avg}; t = ${tStat(mT, bT, sdT)}; обидві половини — так) → тиждень у тіні`); }
  else log(`Модель v${v} не пройшла перевірку проти «${cp.name}» (${mT.n} уг. ${mT.R}R, сер. ${mT.avg} проти ${bT.n} уг. ${bT.R}R, сер. ${bT.avg}; t = ${tStat(mT, bT, sdT)}; половини: ${halves.map(h => h.model.R + ' / ' + h.cur.R).join(' і ')}) — без змін`);
}
