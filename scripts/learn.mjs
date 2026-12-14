// Самонавчання «Аналізу» (з 14.12.2026). Запускається з analysis.mjs.
// Ідея: раз на тиждень програма сама перераховує, які чинники реально дають прибуток, і де ставити TP2.
// Запобіжники від підгонки під історію:
//   • мінімум MIN_ALL закритих угод; чинник змінює оцінку лише при ≥ MIN_BUCKET угод у своєму кошику (ще й зі «стисненням» до середнього);
//   • навчання на старіших 2/3 угод, перевірка на новіших 1/3 (яких модель «не бачила»);
//   • модель-кандидат спершу живе в тіні: лише ставить свій прогноз кожному новому сетапу;
//     замінює правила, тільки якщо на свіжих угодах (після свого створення) краща за правила;
//   • якщо активна модель на наступних угодах гірша за правила — автоматичний відкат;
//   • кожна подія пишеться в журнал (learn.log).

export const LEARN = { everyD: 7, minAll: 100, minBucket: 30, shrinkK: 30, minPicks: 10, freshMin: 30, freshD: 7, rollbackN: 30, tp2Opts: [2, 2.5, 3, 3.5, 4] };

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
const stat = a => ({ n: a.length, R: +sum(a).toFixed(2), avg: a.length ? +(sum(a) / a.length).toFixed(3) : null, pf: pfOf(a) });

// навчити ваги: для кожного кошика — середній R, стиснутий до загального середнього (k угод «довіри»); менше minBucket — 0
function fit(rows) {
  const g = sum(rows.map(r => r.R)) / rows.length, w = {}, table = [];
  for (const [name, fn] of Object.entries(FACT)) {
    const by = {};
    for (const r of rows) { const b = fn(feat(r)); if (b == null) continue; (by[b] ||= []).push(r.R); }
    for (const [b, a] of Object.entries(by)) {
      const m = sum(a) / a.length, sh = (a.length * m + LEARN.shrinkK * g) / (a.length + LEARN.shrinkK);
      const d = a.length >= LEARN.minBucket ? sh - g : 0;
      (w[name] ||= {})[b] = +d.toFixed(4);
      table.push({ f: name, b, n: a.length, avg: +m.toFixed(3), d: +d.toFixed(3) });
    }
  }
  return { g: +g.toFixed(4), w, table };
}
export function pred(m, s) { if (!m) return null; const f = feat(s); let p = m.g; for (const [name, fn] of Object.entries(FACT)) { const b = fn(f); if (b != null && m.w[name] && m.w[name][b] != null) p += m.w[name][b]; } return +p.toFixed(4); }

// поріг прогнозу: найкраща сума R на навчальних даних, але не менше 20% угод (щоб не вибрати 3 щасливі угоди)
function pickThr(m, rows) {
  const ps = rows.map(r => ({ p: pred(m, r), R: r.R })).sort((a, b) => b.p - a.p);
  const minN = Math.max(LEARN.minPicks, Math.ceil(rows.length * 0.2));
  let best = null, acc = 0;
  ps.forEach((x, i) => { acc += x.R; const n = i + 1; if (n >= minN && (i === ps.length - 1 || ps[i + 1].p < x.p) && (!best || acc > best.acc)) best = { thr: x.p, acc, n }; });
  return best ? best.thr : null;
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
    state.arch.push({ id: s.id, c: s.c, side: s.side, t: s.t, tc: s.tc, score: s.score, f: feat(s), R: s.R, res: s.res, mfe: s.mfe, mae: s.mae, stopPct: s.stopPct, tp2R0: +(Math.abs(s.tp2 - s.entry) / risk).toFixed(2), shadow: !!s.shadow, lp: s.lp ?? null, lpV: s.lpV ?? null });
  }
  state.arch = state.arch.filter(a => NOW - a.t < 180 * D);
  // R могли перерахувати (комісії) — оновлюємо
  const byId = new Map([...state.setups, ...state.shadow].map(s => [s.id, s]));
  for (const a of state.arch) { const s = byId.get(a.id); if (s && s.st === 'closed') a.R = s.R; }
}

// головний крок: навчання раз на тиждень, перевірка кандидата на свіжих угодах, відкат
export function learnStep(state, NOW, CFG) {
  const L = state.learn ||= { t: 0, log: [], cand: null, active: null, last: null };
  const log = msg => { L.log.unshift({ t: NOW, msg }); L.log = L.log.slice(0, 50); };
  const A = state.arch.slice().sort((a, b) => a.tc - b.tc);
  const minScore = CFG.minScore;

  // 1) кандидат у тіні → перевірка на свіжих угодах (створених після кандидата)
  if (L.cand && !L.active) {
    const fresh = A.filter(a => a.t > L.cand.t && a.lpV === L.cand.v);
    if (fresh.length >= LEARN.freshMin && NOW - L.cand.t >= LEARN.freshD * D) {
      const mp = fresh.filter(a => a.lp >= L.cand.thr).map(a => a.R), bp = fresh.filter(a => a.score >= minScore).map(a => a.R);
      const ms = stat(mp), bs = stat(bp);
      L.cand.fresh = { model: ms, rules: bs, at: NOW };
      if (ms.n >= LEARN.minPicks && ms.R > bs.R && (ms.avg ?? -9) > (bs.avg ?? -9)) { L.active = { ...L.cand, since: NOW }; log(`Модель v${L.cand.v} УВІМКНЕНО: на свіжих угодах ${ms.n} уг. ${ms.R}R (сер. ${ms.avg}) проти правил ${bs.n} уг. ${bs.R}R (сер. ${bs.avg})`); }
      else { log(`Модель v${L.cand.v} відхилено на свіжих угодах: ${ms.n} уг. ${ms.R}R проти правил ${bs.n} уг. ${bs.R}R`); L.cand = null; }
    }
  }
  // 2) активна модель: відкат, якщо на наступних угодах гірша за правила
  if (L.active) {
    const after = A.filter(a => a.t > L.active.since && a.lpV === L.active.v);
    const mp = after.filter(a => a.lp >= L.active.thr).map(a => a.R), bp = after.filter(a => a.score >= minScore).map(a => a.R);
    if (mp.length >= LEARN.rollbackN) {
      const ms = stat(mp), bs = stat(bp); L.active.live = { model: ms, rules: bs, at: NOW };
      if (ms.R < 0 && bs.R > ms.R) { log(`ВІДКАТ моделі v${L.active.v}: після увімкнення ${ms.n} уг. ${ms.R}R, правила ${bs.n} уг. ${bs.R}R — повернено ручні правила`); L.cand = null; L.active = null; }
    }
  }
  // 3) раз на тиждень — нове навчання
  if (NOW - L.t < LEARN.everyD * D) return;
  L.t = NOW;
  const rows = A.filter(a => a.R != null);
  if (rows.length < LEARN.minAll) { L.t = NOW - (LEARN.everyD - 1) * D; /* даних мало — пробуємо знову завтра */ L.last = { t: NOW, n: rows.length, status: `мало даних: ${rows.length} закритих угод з ${LEARN.minAll} потрібних` }; if (!L.log.length || L.log[0].msg.indexOf('мало даних') !== 0) log(L.last.status); else L.log[0] = { t: NOW, msg: L.last.status }; return; }
  const cut = Math.floor(rows.length * 2 / 3), train = rows.slice(0, cut), test = rows.slice(cut);
  const m = fit(train), thr = pickThr(m, train);
  const mT = stat(test.filter(r => pred(m, r) >= thr).map(r => r.R)), bT = stat(test.filter(r => r.score >= minScore).map(r => r.R));
  // TP2: яка ціль дала б більше на навчальних і на перевірочних
  const tp2 = LEARN.tp2Opts.map(X => { const tr = train.map(r => rWithTp2(r, X, CFG)).filter(x => x != null), te = test.map(r => rWithTp2(r, X, CFG)).filter(x => x != null); return { X, train: +sum(tr).toFixed(2), test: +sum(te).toFixed(2) }; });
  const cur = tp2.find(o => o.X === CFG.tp2R), bestT = tp2.slice().sort((a, b) => b.train - a.train)[0];
  const tp2R = bestT && cur && bestT.X !== CFG.tp2R && bestT.train > cur.train * 1.1 && bestT.test > cur.test ? bestT.X : null;
  const ok = mT.n >= LEARN.minPicks && mT.R > bT.R && (mT.avg ?? -9) > (bT.avg ?? -9);
  const v = (L.vN = (L.vN || 0) + 1);
  L.last = { t: NOW, v, n: rows.length, train: train.length, test: test.length, thr, model: m, testModel: mT, testRules: bT, tp2, tp2R, ok, trainRange: [train[0].t, train[train.length - 1].t], testRange: [test[0].t, test[test.length - 1].t] };
  if (ok && !L.active) { L.cand = { v, t: NOW, g: m.g, w: m.w, thr, tp2R }; log(`Модель v${v}: на перевірочних угодах ${mT.n} уг. ${mT.R}R (сер. ${mT.avg}) проти правил ${bT.n} уг. ${bT.R}R — працює в тіні, перевірка на свіжих угодах`); }
  else if (ok && L.active) { log(`Модель v${v} краща на перевірці (${mT.R}R проти ${bT.R}R), але активна v${L.active.v} ще працює — без змін`); }
  else log(`Модель v${v} не краща за правила на перевірочних угодах (${mT.n} уг. ${mT.R}R проти ${bT.n} уг. ${bT.R}R) — правила без змін`);
}
