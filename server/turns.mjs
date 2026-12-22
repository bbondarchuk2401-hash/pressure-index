// «Великі розвороти» (22.12.2026, Богдан: «мені цікаві саме такі рухи… чому дійшли, що зупинило, чому розвернувся» → «Зроби»).
// Приклад: BTC 40 832 → 51 100 → 42 507. Розбір — claude/case-2026-12-22-btc-three-turns.md. Без угод і сповіщень.
//
// ПРАВИЛА (записано ДО прогону; не міняти до вироку):
//  • 5m свічки Binance, обсяг і потік = спот + ф'ючерси. Од. (u) = медіана 4-годинної амплітуди монети за 7 діб.
//  • Стеження починається, коли ціна вперше за 6 год оновлює екстремум 3 діб (без останніх 6 год). Екстремум рухається за ціною;
//    стеження знімається через 12 год без нового екстремуму або після розвороту.
//  • Зупинка = закриття 5m на 0,35u від екстремуму. У цю мить записуються ознаки (далі не змінюються):
//     1 хвиля слабша: обсяг І чистий натиск години до екстремуму менші, ніж у попереднього екстремуму (≥ 1 год раніше, до 2 діб);
//     2 щільна зона: попереду (одна годинна амплітуда) торгували за 7 діб у > 2 рази більше, ніж на такій самій смузі позаду;
//     3 поглинання: на 3 свічках навколо екстремуму натиск ще в бік руху, а закриття вже ≥ 0,1u назад;
//     4 зустрічний потік: від екстремуму до зупинки чистий потік проти руху > 10 % обсягу;
//     5 ліквідації в бік руху за годину ≥ 3× звичайної години доби;
//     6 велика заявка попереду (≤ 3 %, ≥ ×2 за наступну), виросла ≥ ×1,5 за 3 год;
//     7 OI (у монетах) за годину до зупинки впав ≥ 0,5 %.
//  • Результат: «розворот» — відхід на 1u раніше, ніж новий екстремум +0,1u; «великий» — на 2u. Порівняння — з випадковим блуканням
//    за тими самими відстанями. 72 год без відповіді — не рахується.
export const RULES = { look: 864, sep: 72, unitBars: 48, unitWin: 2016, stop: 0.35, renew: 0.1, idle: 144, maxBars: 864, densWin: 2016, densW: 1, need: 300, until: '2027-01-12' };
const med = a => { if (!a.length) return NaN; const b = [...a].sort((x, y) => x - y); return b[b.length >> 1]; };
// B: {t[],h[],l[],c[],v[],d[],oi[]} однакові 5m без дірок; ctx.liq(tEnd, side)->[за годину, звичайна година] | null; ctx.wall(t, side, price)->0|1|null
export function newState() { return { b: null, s: null }; }
export function step(B, i, st, ctx, onSnap, onDone) {
  const R = RULES; if (i < R.unitWin + 60) return;
  if (st.u == null || i % 12 === 0) { const a = [], a1 = [];
    for (let k = i - R.unitWin; k <= i - 47; k += 48) { let H = -1e99, L = 1e99; for (let q = k; q < k + 48; q++) { if (B.h[q] > H) H = B.h[q]; if (B.l[q] < L) L = B.l[q]; } a.push(H / L - 1); }
    for (let k = i - 288; k <= i - 11; k += 12) { let H = -1e99, L = 1e99; for (let q = k; q < k + 12; q++) { if (B.h[q] > H) H = B.h[q]; if (B.l[q] < L) L = B.l[q]; } a1.push(H / L - 1); }
    st.u = med(a); st.u1 = med(a1); }
  for (const side of ['s', 'b']) { // 's' — вершина (рух угору), 'b' — дно
    const g = side === 's' ? 1 : -1, X = k => (g > 0 ? B.h[k] : -B.l[k]), Y = k => (g > 0 ? B.l[k] : -B.h[k]);
    let S = st[side];
    if (!S) {
      let old = -1e99, rec = -1e99, oj = 0; const x = X(i);
      for (let k = i - R.sep; k < i; k++) { const y = X(k); if (y > rec) rec = y; } if (x <= rec) continue;
      for (let k = i - R.look; k < i - R.sep; k++) { const y = X(k); if (y > old) { old = y; oj = k; } }
      if (!(x > old && rec <= old)) continue;
      S = st[side] = { lvl: g * old, e: i, t0: B.t[i], armed: true, open: null };
    }
    // відкритий запис: гонитва
    if (S.open) { const o = S.open, E0 = g * o.ext, un = o.u * o.ext;
      const ren = X(i) >= E0 + R.renew * un, away = E0 - Y(i);
      if (away / un > o.mx && !ren) o.mx = +(away / un).toFixed(2);
      if (o.r1 == null && !ren && away >= un) { o.r1 = 1; o.t1 = B.t[i]; }
      if (ren) { if (o.r1 == null) o.r1 = 0; o.r2 = 0; o.tc = B.t[i]; onDone && onDone(o); S.open = null; S.armed = true; }
      else if (away >= 2 * un) { o.r2 = 1; o.tc = B.t[i]; onDone && onDone(o); st[side] = null; continue; }
      else if (i - o.i >= R.maxBars) { o.tc = B.t[i]; if (o.r1 == null) o.r1 = -1; o.r2 = -1; onDone && onDone(o); st[side] = null; continue; }
    }
    if (X(i) > X(S.e)) { S.e = i; if (!S.open) S.armed = true; }
    const e = S.e, E0 = X(e), pE = g * E0;
    if (!S.open && i - e > R.idle) { st[side] = null; continue; }
    const cb = E0 - g * B.c[i];
    if (S.open || !S.armed || i === e || cb < R.stop * st.u * pE) continue;
    S.armed = false; if (cb > 0.9 * st.u * pE) continue; // уже майже розвернулась — пізно
    // ---- ознаки
    const sum = (a, k0, k1) => { let q = 0; for (let k = Math.max(0, k0); k <= k1; k++) q += a[k]; return q; };
    let pj = e - 12; for (let k = e - 576; k <= e - 12; k++) if (k > 11 && X(k) > X(pj)) pj = k;
    const v1 = sum(B.v, e - 11, e), v0 = sum(B.v, pj - 11, pj), d1 = g * sum(B.d, e - 11, e), d0 = g * sum(B.d, pj - 11, pj);
    const wd = R.densW * st.u1 * pE; let fw = 0, bk = 0; for (let k = e - 12 - R.densWin; k < e - 12; k++) { if (k < 0) continue; const tp = g * (B.h[k] + B.l[k] + B.c[k]) / 3; if (tp >= E0 && tp < E0 + wd) fw += B.v[k]; else if (tp < E0 && tp >= E0 - wd) bk += B.v[k]; }
    const dens = fw / (bk || 1), ab = g * sum(B.d, e - 1, Math.min(i, e + 1)), abR = E0 - g * B.c[Math.min(i, e + 1)];
    const cf = -g * sum(B.d, e + 1, i) / (sum(B.v, e + 1, i) || 1);
    const lq = ctx.liq ? ctx.liq(B.t[e] + 3e5, side) : null, wl = ctx.wall ? ctx.wall(B.t[i] + 3e5, side, B.c[i]) : null;
    const o0 = B.oi[i - 12], o1 = B.oi[i], oi = o0 > 0 && o1 > 0 ? 100 * (o1 / B.c[i] / (o0 / B.c[i - 12]) - 1) : null;
    const f = [v1 < v0 && d1 < d0 ? 1 : 0, dens > 2 ? 1 : 0, ab > 0 && abR >= 0.1 * st.u * pE ? 1 : 0, cf > 0.1 ? 1 : 0, lq ? (lq[0] >= 3 * lq[1] && lq[0] > 0 ? 1 : 0) : null, wl, oi == null ? null : oi <= -0.5 ? 1 : 0];
    const un = st.u * pE, a = E0 + R.renew * un - g * B.c[i], p = k => a / (a + (g * B.c[i] - (E0 - k * un)));
    const o = { t: B.t[i] + 3e5, i, side, lvl: S.lvl, ext: pE, te: B.t[e], px: B.c[i], u: +st.u.toFixed(5), f, n: f.reduce((q, x) => q + (x || 0), 0),
      raw: { vol: +(v1 / (v0 || 1)).toFixed(2), dens: +dens.toFixed(2), cf: +cf.toFixed(3), oi: oi == null ? null : +oi.toFixed(2), liq: lq ? lq.map(Math.round) : null }, p1: +p(1).toFixed(3), p2: +p(2).toFixed(3), mx: 0, r1: null, r2: null };
    S.open = o; onSnap && onSnap(o);
  }
}

// ---------- жива частина (worker, раз на 5 хв). Головна ознака — «щільна зона»: на 18.06–15.12 (182 випадки) великий розворот 36 % проти 26 % випадкових,
// третини +9,0 / +14,6 / +7,2 п.п.; решта ознак і їхня кількість різниці не дали. Вирок: старіша історія bf7 (18.12.2025–18.06.2026, цим пошуком не бачена) +
// нові живі записи. ПРАВИЛО (до перегляду bf7): щільна зона > 2, результат «великий»: різниця з випадковим > 0 з 95 % інтервалом вище нуля і PF ≥ 1,2 → робимо
// підказку на графік; інакше — викидаємо разом із цим журналом. Кінцева дата в будь-якому разі — 12.01.2027.
import fs from 'node:fs';
export const NAMES = ['хвиля слабша', 'щільна зона обсягу', 'поглинання', 'зустрічний потік', 'ліквідації', 'велика заявка росте', 'OI впав'];
export function startTurns({ LIST, F, log, readJ, writeJ, WALLS, sleep }) {
  const M5 = 3e5, KEEP = 4700, H = 36e5;
  const J0 = readJ(F('turns.json'), { v: 1, since: Date.now(), rules: RULES, names: NAMES, list: [] }), BY = {}, WH = {};
  const raw = {}; for (const c of LIST) raw[c] = new Map();
  const lines = f => { try { return fs.readFileSync(F(f), 'utf8').split('\n'); } catch { return []; } };
  const day = t => new Date(t).toISOString().slice(0, 10);
  const put = r => { if (!r.p || !raw[r.c]) return; const s = r.s || [0, 0, 0, 0, 0, 0]; raw[r.c].set(r.t, [r.p[1], r.p[2], r.p[3], s[4] + r.p[4], 2 * s[5] - s[4] + 2 * r.p[5] - r.p[4], r.oi || 0]); };
  const loadFlow = f => { for (const l of lines(f)) if (l) try { put(JSON.parse(l)); } catch {} };
  async function boot() {
    const from = Date.now() - KEEP * M5;
    for (const c of LIST) { for (const l of lines(`bf6-${c}.jsonl`)) { if (!l || +l.slice(1, 14) < from) continue; try { const r = JSON.parse(l); if (r[10] != null) raw[c].set(r[0], [r[8], r[9], r[10], (r[5] || 0) + r[11], 2 * (r[6] || 0) - (r[5] || 0) + 2 * r[12] - r[11], r[13] || 0]); } catch {} } await sleep(50); }
    if (from < Date.UTC(2026, 11, 16)) loadFlow('flow-bf.jsonl');
    for (let t = Math.max(from, Date.UTC(2026, 11, 15)); t < Date.now(); t += 864e5) { loadFlow(`flow-${day(t)}.jsonl`); await sleep(50); }
  }
  function bars(c) {
    const m = raw[c], from = Date.now() - KEEP * M5; for (const t of m.keys()) if (t < from) m.delete(t);
    const ts = [...m.keys()]; if (ts.length < 3000) return null; const a = Math.min(...ts), z = Math.max(...ts);
    const B = { t: [], h: [], l: [], c: [], v: [], d: [], oi: [] }; let p = null;
    for (let t = a; t <= z; t += M5) { const x = m.get(t); if (x) p = x; const y = x || [p[2], p[2], p[2], 0, 0, 0]; B.t.push(t); B.h.push(y[0]); B.l.push(y[1]); B.c.push(y[2]); B.v.push(y[3]); B.d.push(y[4]); B.oi.push(y[5]); }
    return B;
  }
  function liqMap() { const m = {}; for (const f of [day(Date.now() - 864e5), day(Date.now())]) for (const l of lines(`liq-${f}.jsonl`)) if (l) try { const r = JSON.parse(l), k = r[1] + (r[3] === 'S' ? 's' : 'b'); (m[k] ||= new Map()).set(Math.floor(r[0] / M5), (m[k].get(Math.floor(r[0] / M5)) || 0) + r[5]); } catch {} return m; }
  function wall(c, side, p) {
    const h = WH[c] || [], sd = side === 's' ? 'a' : 'b', now = Date.now(); if (!h.length || now - h[0][0] < 2.9 * H) return null;
    const f = x => x.s === sd && Math.abs(x.p / p - 1) <= 0.03 && (sd === 'a' ? x.p > p : x.p < p), n = h[h.length - 1][1].filter(f).sort((x, y) => y.u - x.u);
    if (!n.length || (n[1] && n[0].u < 2 * n[1].u)) return 0;
    const old = [...h].reverse().find(x => x[0] <= now - 2.9 * H), o = old ? old[1].filter(x => x.s === sd && Math.abs(x.p / n[0].p - 1) < 0.0008) : [];
    return o.length && n[0].u >= 1.5 * Math.max(...o.map(x => x.u)) ? 1 : 0;
  }
  // результат уже записаної зупинки — окремо від стеження, лише за її власними числами
  function race(o, B) {
    const g = o.side === 's' ? 1 : -1, E0 = g * o.ext, un = o.u * o.ext; let r1 = null, r2 = null, mx = 0, tc = null;
    for (let k = 0; k < B.t.length; k++) { if (B.t[k] < o.t) continue;
      const x = g > 0 ? B.h[k] : -B.l[k], y = g > 0 ? B.l[k] : -B.h[k];
      if (x >= E0 + RULES.renew * un) { if (r1 == null) r1 = 0; r2 = 0; tc = B.t[k]; break; }
      const a = (E0 - y) / un; if (a > mx) mx = a; if (r1 == null && a >= 1) r1 = 1; if (a >= 2) { r2 = 1; tc = B.t[k]; break; }
      if (B.t[k] - o.t >= RULES.maxBars * M5) { if (r1 == null) r1 = -1; r2 = -1; tc = B.t[k]; break; } }
    Object.assign(o, { r1, r2, mx: +mx.toFixed(2), tc });
  }
  function summary() {
    const g = f => { const a = J0.list.filter(o => (o.r2 === 0 || o.r2 === 1) && f(o)), m = k => a.length ? +(100 * a.reduce((q, o) => q + o[k], 0) / a.length).toFixed(1) : null; return { n: a.length, big: m('r2'), rnd: m('p2') }; };
    return { all: g(() => true), dense: g(o => o.f[1] === 1), three: g(o => o.n >= 3) };
  }
  async function tick() {
    const now = Date.now();
    for (const c of LIST) { const w = WALLS.coins[c]; if (!w || !w.walls) continue; const h = WH[c] ||= []; if (!h.length || h[h.length - 1][2] !== w.t) h.push([now, w.walls.map(x => ({ s: x.s, p: x.p, u: x.u })), w.t]); while (h.length && now - h[0][0] > 3.3 * H) h.shift(); }
    loadFlow(`flow-${day(now - M5 * 3)}.jsonl`); if (day(now) !== day(now - M5 * 3)) loadFlow(`flow-${day(now)}.jsonl`);
    const LQ = liqMap(); let add = 0;
    for (const c of LIST) {
      const B = bars(c); if (!B) continue; const st = newState();
      const ctx = { liq: (t, s) => { const q = LQ[c + s]; const m = Math.floor(t / M5), h = k => { let a = 0; if (q) for (let j = 1; j <= 12; j++) a += q.get(k - j) || 0; return a; }; const a = []; for (let j = 1; j <= 24; j++) a.push(h(m - 12 * j)); return [h(m), med(a)]; }, wall: (t, s, p) => (now - t < 2 * M5 ? wall(c, s, p) : null) };
      const have = new Set(J0.list.filter(o => o.c === c).map(o => o.side + o.te));
      for (let i = 0; i < B.t.length; i++) step(B, i, st, ctx, o => { if (o.t < J0.since || now - o.t > 6 * H || have.has(o.side + o.te)) return; have.add(o.side + o.te); const { i: _, ...x } = o; J0.list.push({ c, ...x, late: now - o.t > 15 * 6e4 ? 1 : 0 }); add++; });
      for (const o of J0.list) if (o.c === c && o.r2 == null) race(o, B);
      await sleep(20);
    }
    J0.list = J0.list.filter(o => now - o.t < 60 * 864e5); J0.at = now; J0.summary = summary(); writeJ(F('turns.json'), J0);
    if (add) log('великі розвороти: +', add);
  }
  (async () => { await sleep(150e3); try { await boot(); } catch (e) { log('розвороти boot', e.message); } for (;;) { const t = Date.now(); try { await tick(); J0.ms = Date.now() - t; } catch (e) { log('розвороти', e.message); } await sleep(Math.max(6e4, M5 - (Date.now() - t))); } })();
  return { get: () => J0, tick, boot };
}
