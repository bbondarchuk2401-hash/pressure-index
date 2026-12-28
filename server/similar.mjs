// «РАДАР ПОЗИЦІЙ» — 28.12.2026 (Богдан про шорт SOL 60,90 → 58,10: «саме такі я хочу щоб знаходив аналізатор»). НЕ сигнал: на році форма сама дає PF 0,81.
//  Сервер знаходить форму, рахує 4 ознаки, показує до 5 на день; Богдан відповідає «беру / не беру» до входу; обидві групи рахуються на папері.
//  Правила записані ДО старту: claude/plan-2026-12-28-position-radar.md, бектест форми: claude/plan-2026-12-28-sol-type-setup.md. Сповіщень немає, угод програма не ставить.
export const SIM_RULES = { fvg: 0.0025, atr: 0.7, minStop: 0.01, maxStop: 0.05, tp1: 1.1, part: 0.3, rrMin: 1.8, rrMax: 4, pad: 0.0025, waitH: 72, devD: 5, lookD: 30, holdD: 7, fee: 0.002, score: 2, perDay: 5, shelf: 50, crowdS: 0.6667, crowdL: 0.5, cpS: 0.504, cpL: 0.444, need: 30, pf: 1.3 };
const H = 36e5, H4 = 4 * H, M5 = 3e5, D = 864e5, R0 = SIM_RULES;
const kDay = t => new Date(t).toLocaleDateString('en-CA', { timeZone: 'Europe/Kyiv' });

// ---------- форма (чисті функції; звірено з бектестом на Python) ----------
// B — закриті 1h поспіль [t,o,h,l,c]; лонг — та сама логіка на дзеркальних цінах (−ціна). Повертає ліміти, що з'явились на закритті годин ≥ from
export function detect(B, side, from = 0) {
  const m = side === 'L' ? -1 : 1, b = side === 'L' ? B.map(x => [x[0], -x[1], -x[3], -x[2], -x[4]]) : B, Q = [];
  for (const x of b) { const k = Math.floor(x[0] / H4) * H4, q = Q[Q.length - 1]; if (!q || q[0] !== k) Q.push([k, x[1], x[2], x[3], x[4], x[0]]); else { q[2] = Math.max(q[2], x[2]); q[3] = Math.min(q[3], x[3]); q[4] = x[4]; q[5] = x[0]; } }
  while (Q.length && Q[Q.length - 1][5] !== Q[Q.length - 1][0] + 3 * H) Q.pop(); // остання 4h ще не закрита
  const n = Q.length, A = new Array(n).fill(null); let s = 0;
  for (let i = 0; i < n; i++) { const pc = i ? Q[i - 1][4] : Q[0][4], tr = Math.max(Q[i][2] - Q[i][3], Math.abs(Q[i][2] - pc), Math.abs(Q[i][3] - pc)); if (i < 14) { s += tr; if (i === 13) A[i] = s / 14; } else A[i] = (A[i - 1] * 13 + tr) / 14; }
  const dev = [], low = [];
  for (let i = 2; i < n - 2; i++) { const h = Q[i][2], l = Q[i][3];
    if (h > Q[i - 2][2] && h > Q[i - 1][2] && h > Q[i + 1][2] && h > Q[i + 2][2]) { let j = i + 3; while (j < n && !(Q[j][2] > h)) j++;
      if (j < n && Q[j][0] - Q[i][0] <= R0.lookD * D) for (let r = j; r < Math.min(j + 4, n); r++) if (Q[r][4] < h) { let k = j; for (let q = j; q <= r; q++) if (Q[q][2] > Q[k][2]) k = q; dev.push({ t: Q[r][0] + H4, tH: Q[k][0], H: Q[k][2], r, lv: h }); break; } }
    if (l < Q[i - 2][3] && l < Q[i - 1][3] && l < Q[i + 1][3] && l < Q[i + 2][3]) { const t0 = Q[i][0] + H4; let tk = Infinity; for (const x of b) if (x[0] >= t0 && x[3] < l) { tk = x[0]; break; } low.push({ t: Q[i][0], tc: Q[i][0] + 3 * H4, p: l, tk }); } }
  const out = [];
  for (let i = 2; i < b.length; i++) { const ts = b[i][0] + H; if (ts < from || b[i][0] - b[i - 2][0] !== 2 * H) continue;
    const top = b[i - 2][3], bot = b[i][2]; if (!(bot < top) || (top - bot) / Math.abs(top) < R0.fvg) continue;
    let k4 = -1; for (let q = n - 1; q >= 0; q--) if (Q[q][0] + H4 <= ts) { k4 = q; break; } if (k4 < 20) continue;
    const ok = dev.filter(d => { if (!(d.tH + H4 <= ts && b[i - 2][0] + H > d.tH && d.t <= ts && ts <= d.t + R0.devD * D)) return false; for (let q = d.r + 1; q <= k4; q++) if (Q[q][4] > d.H) return false; return true; }); if (!ok.length) continue;
    const top1 = ok.reduce((a, d) => d.H > a.H ? d : a), p = (top + bot) / 2, sl = top + R0.atr * A[k4], R = sl - p, c = b[i][4]; if (R / Math.abs(p) < R0.minStop || R / Math.abs(p) > R0.maxStop || c >= bot) continue;
    let tp2 = -Infinity, tg = null; for (const x of low) if (x.tc <= ts && ts - x.t <= R0.lookD * D && x.tk >= ts && x.p < c) { const z = x.p + R0.pad * Math.abs(x.p), rr = (p - z) / R; if (rr >= R0.rrMin && rr <= R0.rrMax && z > tp2) { tp2 = z; tg = x.p; } } if (tg == null) continue;
    out.push({ side, tS: ts, p: m * p, sl: m * sl, tp1: m * (p - R0.tp1 * R), tp2: m * tp2, H: m * top1.H, lv: m * top1.lv, zt: m * top, zb: m * bot, tg: m * tg, until: ts + R0.waitH * H, st: 'wait', last: ts - M5 }); }
  return out;
}
// одна закрита 5m-свічка [t,o,h,l,c]: ліміт → вхід → TP1 (30 %, беззбиток) → TP2; у свічці входу перевіряється лише стоп, у спірній — першим стоп
export function step(e, b) {
  if (e.st !== 'wait' && e.st !== 'open' || b[0] <= e.last) return e; const m = e.side === 'L' ? -1 : 1, t = b[0], h = m > 0 ? b[2] : -b[3], l = m > 0 ? b[3] : -b[2], c = m * b[4], p = m * e.p, sl = m * e.sl, R = sl - p, f = R0.fee * Math.abs(p) / R, t1 = p - R0.tp1 * R, t2 = m * e.tp2, a1 = R0.part * R0.tp1, a2 = 1 - R0.part; e.last = t; e.px = b[4];
  const end = (r, how, x) => Object.assign(e, { st: 'done', how, exitP: x == null ? null : +(m * x).toPrecision(7), tEnd: t + M5, R: +(r - f).toFixed(4) });
  if (e.st === 'wait') { if (t >= e.until) return Object.assign(e, { st: 'off', how: 'не дійшла за 72 год', tEnd: t });
    if (h >= p) { e.st = 'open'; e.tIn = t; if (h >= sl) return end(-1, 'стоп', sl); return e; }
    if (l <= t2) return Object.assign(e, { st: 'off', how: 'пішла без нас', tEnd: t + M5 });
    if ((t + M5) % H4 === 0 && c > m * e.H) return Object.assign(e, { st: 'off', how: '4h закрилась за заколом', tEnd: t + M5 }); return e; }
  if (!e.tT1) { if (h >= sl) return end(-1, 'стоп', sl); if (l <= t1) { e.tT1 = t; if (l <= t2) return end(a1 + a2 * (p - t2) / R, 'TP2', t2); } }
  else { if (h >= p) return end(a1, 'TP1 і беззбиток', p); if (l <= t2) return end(a1 + a2 * (p - t2) / R, 'TP2', t2); }
  if (t + M5 >= e.tIn + R0.holdD * D) end(e.tT1 ? a1 + a2 * (p - c) / R : (p - c) / R, 'час (7 діб)', c); return e;
}
// 4 ознаки; x: { sh: [{s,p,u,sc,mk}], ls, mc, d72 } — null, якщо даних немає
export function signs(e, x) { const S = e.side === 'S', a = Math.min(e.p, e.sl), z = Math.max(e.p, e.sl), lo = S ? a : a * 0.997, hi = S ? z * 1.003 : z;
  const w = (x.sh || []).filter(q => q.s === (S ? 'a' : 'b') && q.p >= lo && q.p <= hi && q.sc >= R0.shelf).sort((q, r) => r.sc - q.sc)[0] || null;
  const g = { shelf: x.sh ? (w ? 1 : 0) : null, crowd: x.ls == null ? null : (S ? x.ls >= R0.crowdS : x.ls <= R0.crowdL) ? 1 : 0, comp: x.mc == null ? null : (S ? x.mc > R0.cpS : x.mc <= R0.cpL) ? 1 : 0, delta: x.d72 == null ? null : (S ? x.d72 < 0 : x.d72 > 0) ? 1 : 0 };
  return { ...g, n: Object.values(g).reduce((s, v) => s + (v || 0), 0), w: w ? { p: w.p, u: w.u, mk: w.mk, sc: w.sc } : null, ls: x.ls, mc: x.mc, d72: x.d72, liq: x.liq || null }; }
// група для рахунку: відповідь діє, лише якщо дана до початку свічки входу
export const group = e => !e.show ? 'hid' : e.d && e.td <= e.tIn ? e.d : 'none';
export function sum(L) { let n = 0, w = 0, gp = 0, gl = 0; for (const r of L) { n++; if (r > 0) { w++; gp += r; } else gl -= r; } return { n, win: w, R: +(gp - gl).toFixed(2), pf: gl > 0 ? +(gp / gl).toFixed(2) : null }; }

export function startSimilar({ LIST, F, log, J, readJ, writeJ, sleep, fs, WALLS, shelves, compass }) {
  const S = readJ(F('similar.json'), { since: Date.now(), hour: 0, list: [], hid: { n: 0, win: 0, gp: 0, gl: 0 }, cnt: { found: 0, shown: 0 } }), K = {}, SRC = {}; let ok = 0, err = 0, tick = 0;
  const save = () => writeJ(F('similar.json'), S), rd = x => +(+x).toPrecision(7), act = e => e.st === 'wait' || e.st === 'open';
  const kl = async (c, iv, q) => { const g = async k => ((await J(`https://${k ? 'fapi.binance.com/fapi/v1' : 'api.binance.com/api/v3'}/klines?symbol=${c}USDT&interval=${iv}&${q}`)) || []).map(a => [a[0], +a[1], +a[2], +a[3], +a[4]]);
    if (SRC[c] == null) { let a = null; try { a = await g(0); } catch (e) { if (!/HTTP 400/.test(e.message)) throw e; } if (iv === '1h') { if (a && a.length >= 700) { SRC[c] = 0; return a; } SRC[c] = 1; } else if (a) return a; }
    return g(SRC[c]); };
  // дельта ф'ючерсів за 72 год (flow-*), частка лонг-рахунків (deriv-*), ліквідації за добу (liq-*) — з файлів сервера
  async function context(now) { const X = Object.fromEntries(LIST.map(c => [c, { d72: 0, n: 0, ls: null, tl: 0, liq: [0, 0] }])), days = n => Array.from({ length: n + 1 }, (_, i) => new Date(now - (n - i) * D).toISOString().slice(0, 10));
    const each = async (f, fn) => { let s; try { s = await fs.promises.readFile(F(f), 'utf8'); } catch { return; } let i = 0, k = 0; while (i < s.length) { let j = s.indexOf('\n', i); if (j < 0) j = s.length; fn(s.slice(i, j)); i = j + 1; if (++k % 5000 === 0) await sleep(1); } };
    for (const d of days(3)) await each(`flow-${d}.jsonl`, l => { try { const r = JSON.parse(l), x = X[r.c]; if (x && r.p && r.t >= now - 72 * H) { x.d72 += 2 * r.p[5] - r.p[4]; x.n++; } } catch {} });
    for (const d of days(1)) { await each(`deriv-${d}.jsonl`, l => { if (!l.includes(',"r",')) return; try { const r = JSON.parse(l), x = X[r[2]]; if (x && r[3] != null && r[0] > x.tl && now - r[0] < 2 * H) { x.ls = r[3]; x.tl = r[0]; } } catch {} });
      await each(`liq-${d}.jsonl`, l => { try { const r = JSON.parse(l), x = X[r[1]]; if (x && r[0] >= now - D) x.liq[r[3] === 'L' ? 0 : 1] += r[5]; } catch {} }); }
    for (const x of Object.values(X)) { if (x.n < 600) x.d72 = null; else x.d72 = Math.round(x.d72); x.liq = x.liq.map(Math.round); } return X; }
  let CTX = null;
  function ctxOf(c) { const x = (CTX && CTX[c]) || {}, h = shelves(c), cp = compass(), fresh = h && Date.now() - h.t < 20 * 6e4; let sh = null;
    if (fresh) { const f = h.sm && h.mid ? h.sm / h.mid : 1; sh = [...((h.spot || {}).list || []).map(w => ({ s: w.s, p: w.p, u: w.u, sc: w.sc, mk: 'спот' })), ...((h.perp || {}).list || []).map(w => ({ s: w.s, p: rd(w.p * f), u: w.u, sc: w.sc, mk: 'ф’ючерси' }))]; }
    return { sh, ls: x.ls ?? null, mc: cp && Date.now() - cp.t < 3 * H ? cp.mc : null, d72: x.d72 ?? null, liq: x.liq || null }; }
  const drop = e => { if (e.st === 'done') { try { fs.appendFileSync(F(`similar-${new Date(e.tEnd).toISOString().slice(0, 7)}.jsonl`), JSON.stringify({ ...e, g: group(e) }) + '\n'); } catch {} if (!e.show) { S.hid.n++; if (e.R > 0) { S.hid.win++; S.hid.gp += e.R; } else S.hid.gl -= e.R; } } };
  function choose(N) { // показуємо: бал ≥ 2, ≤ 5 нових на добу, одна на монету
    for (const e of N.sort((a, b) => b.g.n - a.g.n || (b.g.shelf + b.g.crowd) - (a.g.shelf + a.g.crowd) || b.tS - a.tS)) { if (e.g.n < R0.score) continue; const day = kDay(Date.now()), old = S.list.find(x => x !== e && x.show && act(x) && x.c === e.c);
      if (old && !(old.st === 'wait' && !old.d && e.g.n > old.g.n)) continue; if (!old && S.list.filter(x => x.show && x.day === day).length >= R0.perDay) continue;
      if (old) { old.show = 0; old.repl = 1; e.day = old.day; } else { e.day = day; S.cnt.shown++; } e.show = 1; e.tV = Date.now(); } }
  async function hourly() { const now = Date.now(), T = Math.floor(now / H) * H; if (S.hour >= T || now < T + 100e3) return; const first = !S.hour, from = first ? T - R0.waitH * H : Math.max(S.hour + H, T - 6 * H), N = []; let bad = 0;
    CTX = await context(now);
    for (const c of LIST) { try { const a = (await kl(c, '1h', 'limit=1000')).filter(x => x[0] < T); if (!a.length || a[a.length - 1][0] !== T - H) throw new Error('немає останньої години'); K[c] = a.slice(-120);
        for (const side of ['S', 'L']) for (const o of detect(a, side, from)) { const id = `PR-${c}-${side}-${o.tS / H}`; if (S.list.some(e => e.id === id)) continue; for (const k of ['p', 'sl', 'tp1', 'tp2', 'H', 'lv', 'zt', 'zb', 'tg']) o[k] = rd(o[k]);
          const e = { id, c, ...o }; if (o.tS < T) await follow(c, [e]); if (e.st !== 'wait') continue; // знайдене запізно (перший старт, перерва) беремо, лише якщо ще чекає входу
          e.g = signs(e, ctxOf(c)); e.show = 0; N.push(e); } } catch (e) { bad++; log('радар позицій', c, e.message); } await sleep(300); }
    S.list.push(...N); S.cnt.found += N.length; choose(N); S.hour = T; err = bad; ok = Date.now(); save(); log('радар позицій: нових', N.length, 'показано', N.filter(e => e.show).length, 'помилок', bad); }
  async function follow(c, L) { let from = Math.min(...L.map(e => e.last)) + M5; const end = Math.floor(Date.now() / M5) * M5; for (let k = 0; from < end && k < 4; k++) { const a = (await kl(c, '5m', `limit=1000&startTime=${from}`)).filter(x => x[0] < end); if (!a.length) return; for (const b of a) for (const e of L) step(e, b); from = a[a.length - 1][0] + M5; } }
  async function five() { const A = S.list.filter(act); for (const c of new Set(A.map(e => e.c))) { try { await follow(c, A.filter(e => e.c === c)); } catch (e) { log('радар позицій', c, e.message); } await sleep(150); }
    for (const e of A) if (!act(e)) drop(e); const now = Date.now(); S.list = S.list.filter(e => act(e) || (e.show && now - e.tEnd < (e.st === 'done' ? 400 * D : 3 * D))); if (A.length) save(); }
  (async () => { await sleep(+process.env.SIM_WAIT || 240e3);
    for (const c of LIST) { try { const T = Math.floor(Date.now() / H) * H; K[c] = (await kl(c, '1h', 'limit=1000')).filter(x => x[0] < T).slice(-120); } catch (e) { log('радар позицій', c, e.message); } await sleep(200); } // після перезапуску: свічки для картинок і джерело ціни
    for (;;) { try { await hourly(); } catch (e) { log('радар позицій', e.message); } if (Date.now() - tick >= M5 - 5e3) { tick = Date.now(); try { await five(); } catch (e) { log('радар позицій', e.message); } } await sleep(20e3); } })();
  return {
    decide(b) { const e = b && S.list.find(x => x.id === b.id && x.show); if (!e || !['take', 'skip', null].includes(b.d)) return { ok: false, code: 400, err: 'такої позиції немає' }; if (e.st !== 'wait') return { ok: false, code: 409, err: 'ціна вже дійшла до входу, відповідь не змінити' }; e.d = b.d; e.td = Date.now(); e.gd = signs(e, ctxOf(e.c)); save(); return { ok: true, d: e.d }; },
    chart: () => S.list.filter(e => e.show && e.d === 'take' && e.tIn).map(e => ({ id: e.id, c: e.c, side: e.side, tIn: e.tIn, st: e.st, p: e.p, sl: e.sl, tp: e.tp2, tEnd: e.tEnd, exitP: e.exitP, how: e.how, R: e.R })),
    get() { const V = S.list.filter(e => e.show), dn = V.filter(e => e.st === 'done'), g = k => sum(dn.filter(e => group(e) === k).map(e => e.R)), h = S.hid;
      return { t: Date.now(), ok, err, since: S.since, hour: S.hour, rules: R0, cnt: S.cnt, sum: { take: g('take'), skip: g('skip'), none: g('none'), hid: { n: h.n, win: h.win, R: +(h.gp - h.gl).toFixed(2), pf: h.gl > 0 ? +(h.gp / h.gl).toFixed(2) : null } },
        list: V.filter(e => act(e) || Date.now() - e.tEnd < 14 * D).map(e => { const a = act(e), W = WALLS.coins[e.c]; return { ...e, gr: e.tIn ? group(e) : null, now: a ? signs(e, ctxOf(e.c)) : null, px: e.px || (W && W.mid) || null, k: a ? K[e.c] || null : null }; }) }; } };
}
