// «ВЕЛИКІ ГАМАНЦІ» — 25.12.2026 (Богдан: «знайти цей ключик»; «Можна ставити на запис»). Лише запис і паперовий рахунок: без грошей, без сповіщень.
//  Hyperliquid — єдина велика біржа з публічними угодами гаманців. Раз на добу (UTC) обираємо склад ДО того, як він щось зробить, і далі пишемо, що він робить:
//   K — 30 найбільших рахунків (≥ 1 млн $); T — 30 найприбутковіших за місяць (рахунок ≥ 50 тис. $, у плюсі за весь час); L — 30 найзбитковіших за місяць (≥ 50 тис. $, у мінусі й за весь час) — контроль.
//   Скрізь оборот за місяць / рахунок < 300 (відсіює маркет-мейкерів). Склад нового дня діє лише вперед.
//  СИГНАЛ: гаманець серією угод в один бік (перерви ≤ 30 хв) набрав ≥ 100 тис. $ НОВОЇ позиції (відкрив, додав, розвернув). Вхід — ціна в мить, коли МИ це побачили. Закриття не сигнал (12.12: PF 0,56).
//  ПАПІР: у бік гаманця, 4 год, стоп 1,5 %, витрати 0,2 %; одна угода на монету й бік одночасно в кожній групі. Для довідки — хід за 1 і 24 год та хід BTC.
//  РІШЕННЯ (записано до старту): група M = K + T, 200 закритих і ≥ 30 діб: PF ≥ 1,3 і краще за L → готуємо далі; < 1,0 → прибрати; інакше до 400. План: claude/plan-2026-12-25-whale-recorder.md
//  Файли: whales.json — стан; whale-moves-РРРР-ММ.jsonl [t0, t1, гаманець, групи, монета, B|A, $ усього, $ нової позиції, сер. ціна, було, стало, угод] від 50 тис. $;
//   whale-pos-РРРР-ММ.jsonl — щогодини позиції груп [t, група, перевірено гаманців, {монета: [лонг $, шорт $, лонгів, шортів]}] від 100 тис. $; whale-set-РРРР-ММ.jsonl — склад на день [t, група, [[адреса, рахунок, PnL місяця, PnL весь час]]].
import fs from 'node:fs';
export const WH_RULES = { n: 30, big: 1e6, min: 5e4, turn: 300, gap: 30 * 6e4, open: 1e5, move: 5e4, late: 15 * 6e4, hold: 4 * 36e5, stop: 1.5, fee: 0.2, need: 200, days: 30, need2: 400, good: 1.3, bad: 1 };
const HL = 'https://api.hyperliquid.xyz/info', LB = 'https://stats-data.hyperliquid.xyz/Mainnet/leaderboard', H = 36e5, M1 = 6e4;
const okC = c => /^[A-Za-z0-9]+$/.test(c || ''); // без спота (@N, A/B) і чужих ринків (xyz:…)
export function row(txt) { let r; try { r = JSON.parse(txt); } catch (e) { throw new Error('рядок рейтингу: ' + e.message + ' «' + txt.slice(0, 160) + '…' + txt.slice(-60) + '»'); } const w = Object.fromEntries(r.windowPerformances.map(([k, v]) => [k, { pnl: +v.pnl, vlm: +v.vlm }])); return { a: r.ethAddress.toLowerCase(), av: +r.accountValue, m: w.month.pnl, all: w.allTime.pnl, v: w.month.vlm }; }
export function picker(R = WH_RULES) { const G = { K: [], T: [], L: [] }, key = { K: x => -x.av, T: x => -x.m, L: x => x.m }; let n = 0;
  const cut = g => { G[g].sort((x, y) => key[g](x) - key[g](y)); G[g].length = Math.min(G[g].length, R.n); }, put = (g, x) => { G[g].push(x); if (G[g].length > 300) cut(g); };
  return { add(x) { n++; if (!(x.av > 0) || !(x.v / x.av < R.turn)) return; if (x.av >= R.big) put('K', x); if (x.av >= R.min && x.m > 0 && x.all > 0) put('T', x); if (x.av >= R.min && x.m < 0 && x.all < 0) put('L', x); }, done() { for (const g in G) cut(g); return { n, G }; } }; }
export async function scanBoard(body, P) { // ≈ 48 тис. рядків: читаємо потоком, у пам'яті лише поточний шматок
  const D = new TextDecoder(), mark = '"ethAddress"'; let b = '', on = false, head = '';
  for await (const ch of body) { b += D.decode(ch, { stream: true }); if (head.length < 200) head = b.slice(0, 200); let i = on ? 0 : b.indexOf(mark); if (i < 0) { b = b.slice(-mark.length); continue; } on = true; let j; while ((j = b.indexOf(mark, i + 1)) > 0) { P.add(row('{' + b.slice(i, j).replace(/\s*,\s*\{\s*$/, ''))); i = j; } b = b.slice(i); }
  b += D.decode(); if (on) { const e = b.lastIndexOf(']'); P.add(row('{' + b.slice(0, e).trim())); } const q = P.done(); if (!q.n) throw new Error('рейтинг: немає рядків, початок «' + head + '»'); return q; }
const sg = v => (Math.abs(v) < 1e-9 ? 0 : Math.sign(v));
export function onFill(W, x, R = WH_RULES) { // угода гаманця → серія; повертає серію, якщо саме зараз набрано поріг нової позиції
  if (!okC(x.coin)) return null; const sz = +x.sz, px = +x.px, s0 = +x.startPosition, e = s0 + (x.side === 'B' ? sz : -sz), k = x.coin; let s = W.s[k];
  if (s && (s.sd !== x.side || x.time - s.t1 > R.gap)) { W.out.push(s); s = null; }
  if (!s) s = W.s[k] = { c: k, sd: x.side, t0: x.time, t1: x.time, s0, e, v: 0, q: 0, o: 0, n: 0, sig: 0 };
  s.v += px * sz; s.q += sz; s.n++; s.t1 = Math.max(s.t1, x.time); s.e = e;
  if (sg(e) !== 0 && sg(e) === (x.side === 'B' ? 1 : -1)) s.o += px * (sg(s0) === sg(e) ? Math.max(0, Math.abs(e) - Math.abs(s0)) : Math.abs(e));
  if (!s.sig && s.o >= R.open) { s.sig = 1; return { ...s, at: x.time }; } return null; }
export function settle(e, K, R = WH_RULES) { // K — свічки 1m [t,h,l,c] від першої повної хвилини після входу
  const L = e.side === 'L', g = L ? 1 : -1, sl = e.p * (1 - g * R.stop / 100), end = e.t + R.hold; let c = e.p, how = 'час', t = end;
  for (const [ts, h, l, cl] of K) { if (ts < e.t || ts + M1 > end) continue; if (ts + M1 <= e.t + H) e.r1 = +(g * (cl / e.p - 1) * 100).toFixed(3); if (how === 'час' && (L ? l <= sl : h >= sl)) { how = 'стоп'; t = ts + M1; c = sl; } if (how === 'час') c = cl; e.c4 = cl; }
  const mv = how === 'стоп' ? -R.stop : g * (c / e.p - 1) * 100; e.r4 = +(g * (e.c4 / e.p - 1) * 100).toFixed(3); return Object.assign(e, { st: 'done', how, tEnd: t, R: +((mv - R.fee) / R.stop).toFixed(3) }); }
export function digest(L, f) { const D = L.filter(e => e.st === 'done' && f(e)), s = (a, k) => a.reduce((x, e) => x + k(e), 0), w = D.filter(e => e.R > 0), z = -s(D.filter(e => e.R <= 0), e => e.R), a = D.filter(e => e.r24 != null && e.b24 != null), S = s(D, e => e.R);
  return { n: D.length, open: L.filter(e => e.st === 'open' && f(e)).length, win: D.length ? +(w.length / D.length).toFixed(3) : null, pf: z > 0 ? +(s(w, e => e.R) / z).toFixed(2) : null, sumR: +S.toFixed(2), usd: +(S * 4.725).toFixed(2), n24: a.length, r24: a.length ? +(s(a, e => e.r24) / a.length).toFixed(2) : null, over24: a.length ? +(s(a, e => e.r24 - (e.side === 'L' ? 1 : -1) * e.b24) / a.length).toFixed(2) : null }; }

export function startWhales({ F, log, readJ, writeJ, sleep, fetchFn = fetch, step = 2500 }) {
  const R = WH_RULES, S = readJ(F('whales.json'), { since: Date.now(), day: '', set: [], w: {}, list: [], pos: null, posH: 0 }); let err = null, wt = { m: 0, u: 0, peak: 0 }, pause = 0, pickErr = null, cyc = null, tryAt = 0, moves = 0;
  const ym = t => new Date(t).toISOString().slice(0, 7), add = (n, L) => { if (L.length) fs.appendFileSync(F(`whale-${n}-${ym(Date.now())}.jsonl`), L.map(x => JSON.stringify(x)).join('\n') + '\n'); };
  async function hl(q, w) { if (Date.now() < pause) await sleep(pause - Date.now()); const m = Math.floor(Date.now() / M1); if (wt.m !== m) Object.assign(wt, { m, u: 0 }); if (wt.u + w > 900) { await sleep(M1 - Date.now() % M1 + 300); Object.assign(wt, { m: Math.floor(Date.now() / M1), u: 0 }); } // ліміт біржі 1 200 на хвилину
    wt.u += w; const r = await fetchFn(HL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(q), signal: AbortSignal.timeout(20e3) }); if (r.status === 429) { pause = Date.now() + 12e4; throw new Error('ліміт Hyperliquid, пауза 2 хв'); } if (!r.ok) throw new Error('Hyperliquid HTTP ' + r.status);
    const j = await r.json(); if (Array.isArray(j)) wt.u += Math.floor(j.length / (q.type === 'candleSnapshot' ? 60 : 20)); wt.peak = Math.max(wt.peak, wt.u); return j; }
  async function pick() { const day = new Date().toISOString().slice(0, 10); if (S.day === day || Date.now() < tryAt) return; tryAt = Date.now() + 3 * M1; pickErr = 'читаю рейтинг'; try { await pick2(day); pickErr = null; } catch (e) { pickErr = new Date().toISOString().slice(11, 16) + ' UTC ' + e.message + (e.cause ? ' · ' + (e.cause.code || e.cause.message) : ''); throw e; } }
  async function pick2(day) {
    const r = await fetchFn(LB, { signal: AbortSignal.timeout(12e4) }); if (!r.ok) throw new Error('рейтинг HTTP ' + r.status); const { n, G } = await scanBoard(r.body, picker(R)); if (n < 5000 || G.K.length < R.n || G.T.length < R.n || G.L.length < R.n) throw new Error('рейтинг неповний: ' + n);
    const m = new Map(), now = Date.now(); for (const g of 'KTL') for (const x of G[g]) m.set(x.a, (m.get(x.a) || '') + g); for (const a in S.w) if (!m.has(a)) { S.w[a].out.push(...Object.values(S.w[a].s)); flush(a, true); delete S.w[a]; }
    S.set = [...m].map(([a, g]) => ({ a, g })); for (const x of S.set) if (S.w[x.a]) S.w[x.a].g = x.g; else S.w[x.a] = { g: x.g, t: now, ids: [], s: {}, out: [] }; S.day = day; S.rows = n;
    add('set', [...'KTL'].map(g => [now, g, G[g].map(x => [x.a, Math.round(x.av), Math.round(x.m), Math.round(x.all)])])); log('великі гаманці: склад на', day, S.set.length, 'з', n); }
  function flush(a, all) { const W = S.w[a], now = Date.now(); for (const k in W.s) if (now - W.s[k].t1 > R.gap + 3 * M1) { W.out.push(W.s[k]); delete W.s[k]; } const L = W.out.filter(s => s.v >= R.move).map(s => [s.t0, s.t1, a, W.g, s.c, s.sd, Math.round(s.v), Math.round(s.o), +(s.v / s.q).toPrecision(7), s.s0, +s.e.toPrecision(9), s.n]); add('moves', L); moves += L.length; W.out = []; }
  async function wallet(a) { const W = S.w[a], now = Date.now(), hits = W.hits || (W.hits = []); let st = W.t - 2 * M1, top = W.t;
    for (let p = 0; p < 4; p++) { const f = await hl({ type: 'userFillsByTime', user: a, startTime: st, endTime: now, aggregateByTime: true }, 20); if (!Array.isArray(f)) throw new Error('угоди: не список'); f.sort((x, y) => x.time - y.time); const seen = new Set(W.ids.map(x => x[0]));
      for (const x of f) { if (seen.has(x.tid) || x.time <= W.t - 2 * M1) continue; W.ids.push([x.tid, x.time]); const s = onFill(W, x, R); if (s) hits.push(s); } if (f.length) top = f[f.length - 1].time; if (f.length < 2000) { top = now; break; } st = top; }
    W.t = top; W.ids = W.ids.filter(x => x[1] >= W.t - 3 * M1); if (hits.length) { await signal(a, W, hits); W.hits = []; } flush(a); }
  async function signal(a, W, hits) { const md = await hl({ type: 'allMids' }, 2), now = Date.now(); for (const s of hits) { if (S.list.some(e => e.a === a && e.c === s.c && e.at === s.at)) continue; const p = +md[s.c]; if (!(p > 0)) continue; const side = s.sd === 'B' ? 'L' : 'S', late = now - s.at > R.late, busy = g => S.list.some(e => e.c === s.c && e.side === side && e.cnt[g] && now < (e.tEnd && e.tEnd < e.t + R.hold ? e.tEnd : e.t + R.hold)), KT = /[KT]/.test(W.g);
      S.list.push({ id: `WH-${now}-${a.slice(2, 8)}-${s.c}`, a, g: W.g, c: s.c, side, p, b: +md.BTC, t: now, at: s.at, wp: +(s.v / s.q).toPrecision(7), o: Math.round(s.o), was: sg(s.s0) === 0 ? 'відкрив' : sg(s.s0) === sg(s.e) ? 'додав' : 'розвернув', late: late ? 1 : 0, cnt: { M: !late && KT && !busy('M') ? 1 : 0, L: !late && /L/.test(W.g) && !busy('L') ? 1 : 0 }, st: 'open' }); log('великі гаманці:', W.g, s.c, side, Math.round(s.o / 1e3) + ' тис. $', late ? 'пізно' : ''); } }
  const kl = async (coin, a, b) => (await hl({ type: 'candleSnapshot', req: { coin, interval: '1m', startTime: a, endTime: b } }, 20) || []).map(x => [+x.t, +x.h, +x.l, +x.c]);
  async function check() { const now = Date.now(); for (const e of S.list) { try {
      if (e.st === 'open' && now >= e.t + R.hold + 90e3) { const K = await kl(e.c, e.t, e.t + R.hold); if (K.length) settle(e, K, R); else if (now > e.t + R.hold + 6 * H) e.st = 'без свічок'; }
      if (e.st === 'done' && e.r24 == null && !e.no24 && now >= e.t + 24 * H + 90e3) { const g = e.side === 'L' ? 1 : -1, z = e.t + 24 * H, x = await kl(e.c, z - 30 * M1, z), b = await kl('BTC', z - 30 * M1, z); if (x.length && b.length) { e.r24 = +(g * (x.at(-1)[3] / e.p - 1) * 100).toFixed(3); e.b24 = +((b.at(-1)[3] / e.b - 1) * 100).toFixed(3); } else if (now > z + 6 * H) e.no24 = 1; } } catch (x) { err = x.message; } }
    if (S.list.length > 6000) S.list = S.list.slice(-6000); }
  async function positions() { const h = Math.floor(Date.now() / H) * H; if (S.posH >= h || !S.set.length) return; const G = { K: [0, {}], T: [0, {}], L: [0, {}] }; let bad = 0;
    for (const { a, g } of S.set) { try { const j = await hl({ type: 'clearinghouseState', user: a }, 2); for (const q of g) { G[q][0]++; for (const { position: p } of j.assetPositions || []) { if (!okC(p.coin)) continue; const v = +p.positionValue, o = G[q][1][p.coin] || (G[q][1][p.coin] = [0, 0, 0, 0]); if (+p.szi > 0) { o[0] += v; o[2]++; } else { o[1] += v; o[3]++; } } } } catch (e) { if (++bad > 10) throw e; } await sleep(200); }
    const t = Date.now(), L = Object.entries(G).map(([q, [n, m]]) => [t, q, n, Object.fromEntries(Object.entries(m).filter(([, o]) => o[0] + o[1] >= R.open).map(([c, o]) => [c, [Math.round(o[0]), Math.round(o[1]), o[2], o[3]]]))]); add('pos', L); S.pos = L; S.posH = h; }
  async function loop() { for (;;) { const t0 = Date.now(); let ok = 0, bad = null;
      for (const f of [pick, positions]) try { await f(); } catch (e) { bad = e.message; log('великі гаманці', e.message); }
      for (const { a } of S.set) { try { await wallet(a); ok++; } catch (e) { bad = e.message; } await sleep(step); }
      try { await check(); } catch (e) { bad = e.message; } err = bad; writeJ(F('whales.json'), S); if (S.set.length) cyc = { t: Date.now(), sec: Math.round((Date.now() - t0) / 1000), ok, of: S.set.length }; await sleep(Math.max(5e3, 24e4 - (Date.now() - t0))); } }
  setTimeout(() => loop().catch(e => { err = e.message; log('великі гаманці: цикл зупинився', e.message); }), 18e4);
  return { get: () => { const L = S.list, f = { M: e => e.cnt.M, K: e => e.cnt.M && /K/.test(e.g), T: e => e.cnt.M && /T/.test(e.g), L: e => e.cnt.L }; return { since: S.since, now: Date.now(), rules: R, err, pickErr, cycle: cyc, weight: { peak: wt.peak, max: 1200 }, day: S.day, wallets: S.set.length, rows: S.rows, moves, sum: Object.fromEntries(Object.entries(f).map(([k, q]) => [k, digest(L, q)])), pos: S.pos, list: L.slice(-60).reverse() }; } };
}
