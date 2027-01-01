// Полиці окремо спот / ф'ючерси з оцінкою, тривалість перекосу, журнал торкань, повтор дня (26.12.2026, Богдан: «Роби все»).
// Правила записані ДО першого результату: claude/plan-2026-12-26-shelves-range-replay.md. Опис ринку, не сигнал.
import { createRequire } from 'node:module';
import readline from 'node:readline';
import { has, openPlain } from './pack.mjs'; // старші доби стиснуті
const require = createRequire(import.meta.url);
export const G = 0.0005, WINB = 3, WIDE = 0.08; // сітка 0,05 % (логарифмічна, спільна для всіх бірж), полиця = 3 кошики, ±8 %
export const SH_RULES = { x: 0.007, hz: 8, hi: 60, minAge: 10, again: 4, top: 5, review: '2027-01-16', need: 200 };
const kOf = p => Math.floor(Math.log(p) / G);
const med = a => { if (!a.length) return 0; const s = a.slice().sort((x, y) => x - y); return s[s.length >> 1]; };
// рівні [ціна, к-сть] → Map(кошик → [сума $, найбільша заявка $, її ціна])
// беремо лише ВЕЛИКІ заявки: від 1/6 середнього з 10 найбільших рівнів цього боку біржі в межах ±8 % — інакше першою стає гуща дрібних заявок біля ціни (26.12, перший живий знімок: 937 BTC, найбільша 43)
export function big(L, lo, hi, side) { const T = []; for (const [p, q] of L) { if (p < lo || p > hi) { if (side) break; continue; } const u = p * q; if (T.length < 10) { T.push(u); if (T.length === 10) T.sort((a, b) => a - b); } else if (u > T[0]) { T[0] = u; for (let i = 0; i < 9 && T[i] > T[i + 1]; i++) { const z = T[i]; T[i] = T[i + 1]; T[i + 1] = z; } } } return T.length ? T.reduce((a, x) => a + x, 0) / T.length / 6 : Infinity; }
export function bins(L, mid, side) { const M = new Map(), lo = mid * (1 - WIDE), hi = mid * (1 + WIDE), thr = big(L, lo, hi, side); for (const [p, q] of L) { if (side === 'b' ? p < lo : p > hi) break; const u = p * q; if (!(u >= thr)) continue; const k = kOf(p), x = M.get(k); if (!x) M.set(k, [u, u, p]); else { x[0] += u; if (u > x[1]) { x[1] = u; x[2] = p; } } } return M; }
const win = (M, k) => { let s = 0, m = 0, p = 0; for (let j = k; j < k + WINB; j++) { const x = M.get(j); if (x) { s += x[0]; if (x[1] > m) { m = x[1]; p = x[2]; } } } return [s, m, p]; };
// venues: [{ k, b: Map, a: Map, lo, hi }] → полиці: { s, p, u, m, v, n, r }
export function shelves(venues, mid, max = 8) {
  const out = [];
  for (const side of ['b', 'a']) {
    const T = new Map();
    for (const v of venues) { const M = v[side]; for (const [k, x] of M) { const y = T.get(k); if (!y) T.set(k, x.slice()); else { y[0] += x[0]; if (x[1] > y[1]) { y[1] = x[1]; y[2] = x[2]; } } } }
    const W = [...T.keys()].map(k => [k, ...win(T, k)]), base = med(W.map(w => w[1])) || 1, used = new Set(), L = [];
    for (const [k, s, m, p] of W.sort((a, b) => b[1] - a[1])) {
      if (L.length >= max) break; let ov = false; for (let j = k; j < k + WINB; j++) if (used.has(j)) ov = true; if (ov || !p || m < 0.15 * s || (side === 'b' ? p >= mid : p <= mid)) continue;
      for (let j = k; j < k + WINB; j++) used.add(j);
      let n = 0, c = 0; venues.forEach(v => { if (side === 'b' ? p < v.lo : p > v.hi) return; n++; if (win(v[side], k)[0] > 0) c++; });
      L.push({ s: side, p, u: Math.round(s), m: Math.round(m), v: c, n, r: +(s / base).toFixed(1) });
    }
    out.push(...L);
  }
  return out;
}
// ---------- далекі полиці для 4 год, 8 год, 12 год і дня (01.01.2027, Богдан: «щоб було все так само, як на TradeFuck») ----------
// Як у TradeFuck: великі заявки на всю глибину стакана, а не лише ±8 %. Рахуємо ОКРЕМО від ближніх полиць, щоб не зачепити журнал торкань (його правила записано 26.12).
// Велика — від 1/6 середнього з 10 найбільших рівнів біржі в межах ±35 %; сусідні в 0,3 % складаємо; з кожної смуги відстані (до 5, 15, 35 % і далі) — до per найбільших на бік, не менших за 20 % найбільшої в межах 35 %.
export const FAR = { dn: 0.6, up: 1, g: 0.001, win: 3, zone: 0.35, bands: [0.05, 0.15, 0.35], per: 3, floor: 0.2 };
// venues: [{ k, b: [[ціна, $]…], a: …, lo, hi }], рівні в будь-якому порядку
export function farShelves(venues, mid) {
  const out = [], K = p => Math.floor(Math.log(p) / FAR.g);
  for (const side of ['b', 'a']) {
    const T = new Map(), ok = p => side === 'b' ? p < mid && p >= mid * (1 - FAR.dn) : p > mid && p <= mid * (1 + FAR.up), near = p => Math.abs(p / mid - 1) <= FAR.zone;
    for (const v of venues) {
      const L = v[side].filter(x => ok(x[0])), top = L.filter(x => near(x[0])).map(x => x[1]).sort((x, y) => y - x).slice(0, 10), thr = top.length ? top.reduce((a, x) => a + x, 0) / top.length / 6 : 0;
      for (const [p, u] of L) { if (u < thr) continue; const k = K(p); let y = T.get(k); if (!y) T.set(k, y = { u: 0, m: 0, p: 0, v: {} }); y.u += u; y.v[v.k] = (y.v[v.k] || 0) + u; if (u > y.m) { y.m = u; y.p = p; } }
    }
    const W = [...T.keys()].map(k => { const o = { k, u: 0, m: 0, p: 0, v: {} }; for (let j = k; j < k + FAR.win; j++) { const x = T.get(j); if (!x) continue; o.u += x.u; for (const n in x.v) o.v[n] = (o.v[n] || 0) + x.v[n]; if (x.m > o.m) { o.m = x.m; o.p = x.p; } } return o; });
    if (!W.length) continue;
    const base = med(W.map(w => w.u)) || 1, used = new Set(), cnt = [0, 0, 0, 0], S = W.sort((x, y) => y.u - x.u), fl = FAR.floor * (S.find(w => near(w.p)) || S[0]).u;
    for (const w of S) {
      if (w.u < fl) break; const d = Math.abs(w.p / mid - 1), z = FAR.bands.filter(x => d > x).length; if (cnt[z] >= FAR.per) continue;
      let ov = false; for (let j = w.k; j < w.k + FAR.win; j++) if (used.has(j)) ov = true; if (ov) continue; for (let j = w.k; j < w.k + FAR.win; j++) used.add(j);
      cnt[z]++; const ks = Object.entries(w.v).sort((x, y) => y[1] - x[1]);
      out.push({ s: side, p: w.p, u: Math.round(w.u), m: Math.round(w.m), v: ks.length, n: Math.max(ks.length, venues.filter(v => side === 'b' ? w.p >= v.lo : w.p <= v.hi).length), r: +(w.u / base).toFixed(1), vk: ks.filter(x => x[1] >= 0.1 * w.u).map(x => x[0]) });
    }
  }
  return out;
}
export function score(w, ageH) { const a = 35 * Math.min(1, Math.log(1 + ageH) / Math.log(13)), v = w.n >= 2 ? 25 * Math.max(0, w.v - 1) / (w.n - 1) : 8, r = 20 * Math.min(1, Math.max(0, (w.r - 1) / 4)), b = 20 * Math.min(1, (w.b || 0) / 2); return Math.round(a + v + r + b); }
// пам'ять полиць одного ринку монети: S — список; HL — [[хвилина, хай, лоу]…] нові від минулого разу; f — ціна ф'ючерсу / ціна цього ринку
export function track(S, cur, HL, f, now) {
  for (const o of S) { const P = o.p * f, up = o.s === 'b' ? 1 : -1;
    for (const [mi, hi, lo] of HL) { if (mi * 6e4 < o.seen0) continue; const near = up > 0 ? lo : hi, far = up > 0 ? hi : lo;
      if (up * (near - P) < -0.0025 * P) { o.t0 = mi * 6e4; o.b = 0; o.tc = 0; continue; }
      if (o.tc && up * (far - P) >= 0.003 * P && o.tc !== mi) { o.b++; o.tc = 0; }
      if (up * (near - P) <= 0.0005 * P) o.tc = mi; } }
  const taken = new Set(), next = [];
  for (const w of cur) { let best = null; for (const o of S) if (o.s === w.s && !taken.has(o) && Math.abs(o.p / w.p - 1) <= 0.0015 && (!best || Math.abs(o.p / w.p - 1) < Math.abs(best.p / w.p - 1))) best = o;
    if (best) { taken.add(best); next.push({ ...best, ...w, t1: now, seen0: now }); } else next.push({ ...w, t0: now, t1: now, seen0: now, b: 0, tc: 0 }); }
  for (const o of S) if (!taken.has(o) && now - o.t1 <= 12 * 6e4) next.push({ ...o, seen0: now, off: 1 });
  for (const w of next) { if (w.t1 === now) delete w.off; w.sc = score(w, (now - w.t0) / 36e5); }
  return next;
}
// торкання: відповідь по хвилинах після t; повертає 'h' (відбій) | 'x' (пробили) | null
export function answer(e, HL) { const up = e.s === 'b' ? 1 : -1, W = e.P * (1 + up * SH_RULES.x), X = e.P * (1 - up * SH_RULES.x); for (const [mi, hi, lo] of HL) { if (mi <= e.mi) continue; if (up > 0 ? lo <= X : hi >= X) return 'x'; if (up > 0 ? hi >= W : lo <= W) return 'h'; } return null; }

export function startShelf({ LIST, F, log, readJ, writeJ, fs, WALLS }) {
  const WS = require('./vendor/ws.cjs');
  const S = readJ(F('shelf-state3.json'), { mem: {}, skew: {}, last: {}, touch: [], done: {}, hit: {}, since: Date.now() }); if (!S.far) S.far = {};
  const CUR = {}, UP = Date.now(); let LB = null, LBt = 0;
  const live = () => { if (Date.now() - LBt > 20e3) { LB = readJ(F('livebook.json'), null); LBt = Date.now(); } return LB; };
  // Bybit: 1 000 рівнів — лише через потік: підписка → знімок → відписка
  let bw = null, bready = null; const wait = new Map();
  function bopen() { return bready || (bready = new Promise((res, rej) => { bw = new WS('wss://stream.bybit.com/v5/public/linear'); const T = setTimeout(() => { try { bw.terminate(); } catch {} rej(new Error('Bybit: таймаут')); }, 10e3);
    bw.on('open', () => { clearTimeout(T); res(); }); bw.on('error', e => { clearTimeout(T); rej(e); }); bw.on('close', () => { bready = null; for (const w of wait.values()) w.rej(new Error('Bybit: закрито')); wait.clear(); });
    bw.on('message', b => { const s = b.toString(); if (!s.includes('"snapshot"')) return; const j = JSON.parse(s), w = wait.get(j.topic); if (w) { wait.delete(j.topic); w.res({ b: j.data.b.map(x => [+x[0], +x[1]]), a: j.data.a.map(x => [+x[0], +x[1]]) }); } }); })).catch(e => { bready = null; throw e; }); }
  async function bybit(c) { await bopen(); const t = `orderbook.1000.${c}USDT`; try { return await new Promise((res, rej) => { const T = setTimeout(() => { wait.delete(t); rej(new Error('Bybit: нема знімка')); }, 8e3); wait.set(t, { res: x => { clearTimeout(T); res(x); }, rej: e => { clearTimeout(T); rej(e); } }); bw.send(JSON.stringify({ op: 'subscribe', args: [t] })); }); } finally { try { bw.send(JSON.stringify({ op: 'unsubscribe', args: [t] })); } catch {} } }
  setInterval(() => { try { if (bw && bw.readyState === 1) bw.send('{"op":"ping"}'); } catch {} }, 20e3);

  const mkV = (k, o) => { const m = (o.b[0][0] + o.a[0][0]) / 2; return { k, m, b: bins(o.b, m, 'b'), a: bins(o.a, m, 'a'), lo: Math.max(m * (1 - WIDE), o.b[o.b.length - 1][0]), hi: Math.min(m * (1 + WIDE), o.a[o.a.length - 1][0]) }; };
  async function scan(c, ok) { // ok — стакани поточного скану стін; deep — повний стакан OKX свопу
    const now = Date.now(), L = live(), X = L && L.coins && L.coins[c], fresh = X && now - X.t < 3 * 6e4;
    const RM = r => new Map(r.map(([k, u, m, p]) => [k, [u, m, p]])), Y = L && L.spot && L.spot[c], fs1 = Y && now - Y.t < 3 * 6e4;
    // 27.12.2026: BTC і ETH — живий спот-стакан Binance (REST бачить лише ≈ ±2,5 % / ±7 %); поки книга не зібрана (full), межі — як у REST
    const sp = ok.filter(o => /Spot/.test(o.k)).map(o => { const v = mkV(o.k, o); return fs1 && o.k === 'Binance Spot' ? { k: o.k, m: Y.mid, b: RM(Y.b), a: RM(Y.a), lo: Y.full ? Y.mid * (1 - WIDE) : v.lo, hi: Y.full ? Y.mid * (1 + WIDE) : v.hi } : v; }), pp = [];
    if (fresh) { pp.push({ k: 'Binance Perp', m: X.mid, b: RM(X.b), a: RM(X.a), lo: X.mid * (1 - WIDE), hi: X.mid * (1 + WIDE) }); } else { const o = ok.find(o => o.k === 'Binance Perp'); if (o) pp.push(mkV(o.k, o)); }
    { const o = ok.find(o => o.k === 'OKX Perp'); if (o) pp.push(mkV(o.k, o.deep || o)); }
    { let o = null; try { o = await bybit(c); } catch (e) { o = ok.find(o => o.k === 'Bybit Perp'); } if (o) pp.push(mkV('Bybit Perp', o)); }
    const HA = (L && L.hl && L.hl[c]) || [], from = S.last[c] || 0, HL = HA.filter(x => x[0] > from && x[0] < Math.floor(now / 6e4)); if (HL.length) S.last[c] = HL[HL.length - 1][0];
    if (from && HA.length && HA[0][0] > from + 3) { const n = S.touch.length; S.touch = S.touch.filter(e => e.c !== c); S.lost = (S.lost || 0) + n - S.touch.length; } // розрив у хвилинах (перезапуск) — торкання без відповіді викидаємо
    const pm = pp.length ? pp[0].m : null, sm = sp.length ? sp[0].m : null, R = { t: now, mid: pm || sm, sm, spot: null, perp: null };
    const skip = !fresh && now - UP < 6 * 6e4; // після перезапуску живий стакан збирається ≈ 1–2 хв: ф'ючерси пропускаємо, щоб не втратити вік далеких полиць
    for (const [nm, V, m] of [['spot', sp, sm], ['perp', skip ? [] : pp, pm]]) {
      if (!V.length) continue; const key = c + '|' + nm, f = pm && m ? pm / m : 1, old = S.mem[key] || [];
      // торкання — за полицями, що були ДО цих хвилин; рахуємо до track(), бо пробій обнуляє вік
      for (const sd of ['b', 'a']) for (const w of old.filter(w => w.s === sd && !w.off).sort((x, y) => y.u - x.u).slice(0, SH_RULES.top)) { if (now - w.t0 < SH_RULES.minAge * 6e4) continue; const P = w.p * f, h = HL.find(([mi, hi, lo]) => sd === 'b' ? lo <= P * 1.0005 : hi >= P * 0.9995); if (!h) continue; const near = Object.values(S.hit).some(z => z.k === key + sd && Math.abs(z.p / w.p - 1) < 0.002 && now - z.t < SH_RULES.again * 36e5); if (near) continue; S.hit[key + sd + w.p] = { k: key + sd, p: w.p, t: now }; S.touch.push({ t: now, mi: h[0], c, mk: nm, s: sd, P, sc: w.sc, v: w.v, n: w.n, u: w.u, b: w.b, h: +((now - w.t0) / 36e5).toFixed(1) }); }
      const N = track(old, shelves(V, m), HL, f, now); S.mem[key] = N;
      R[nm] = { ven: V.map(v => [v.k, +((1 - v.lo / v.m) * 100).toFixed(1), +((v.hi / v.m - 1) * 100).toFixed(1)]), list: N.filter(w => !w.off).sort((x, y) => y.u - x.u).map(w => ({ s: w.s, p: +w.p.toPrecision(7), u: w.u, m: w.m, v: w.v, n: w.n, r: w.r, b: w.b, age: Math.round((now - w.t0) / 6e4), sc: w.sc })) };
    }
    try { R.far = wide(c, ok, X, fresh, Y, fs1, skip, pm, sm, HL, now); } catch (e) { log('далекі полиці', c, e.message); }
    for (const e of S.touch.filter(e => e.c === c)) { const a = answer(e, HA) || (now - e.t > SH_RULES.hz * 36e5 ? 'n' : null); if (!a) continue; S.touch.splice(S.touch.indexOf(e), 1); const g = (e.sc >= SH_RULES.hi ? 'hi' : 'lo'), z = S.done[g] || (S.done[g] = { h: 0, x: 0, n: 0 }); z[a]++; const z2 = S.done[g + e.mk] || (S.done[g + e.mk] = { h: 0, x: 0, n: 0 }); z2[a]++; try { fs.appendFileSync(F('shelf-touch.jsonl'), JSON.stringify({ ...e, a, ta: now }) + '\n'); } catch {} }
    R.skew = skew(c, now); CUR[c] = R;
    try { const z = r => r ? ['a', 'b'].flatMap(s => r.list.filter(w => w.s === s).slice(0, 4)).map(w => [w.s, w.p, w.u, w.m, w.sc]) : null; fs.appendFileSync(F(`shelf-${new Date(now).toISOString().slice(0, 10)}.jsonl`), JSON.stringify([now, c, +R.mid.toPrecision(7), z(R.spot), z(R.perp)]) + '\n'); } catch (e) { log('полиці', e.message); }
  }
  // далекі полиці монети: спот — повні стакани Binance (5 000 рівнів; BTC, ETH — живий), OKX, Coinbase; ф'ючерси — живий Binance, OKX (5 000), Bybit (близько)
  function wide(c, ok, X, fresh, Y, fs1, skip, pm, sm, HL, now) {
    const R = {}, usd = L => L.map(([p, q]) => [p, p * q]), nb = k => k.replace(/ (Spot|Perp)$/, '');
    const raw = (k, o) => { const d = o.deep || o, m = (d.b[0][0] + d.a[0][0]) / 2; return { k: nb(k), m, b: usd(d.b), a: usd(d.a), lo: d.b[d.b.length - 1][0], hi: d.a[d.a.length - 1][0] }; };
    // живий стакан: до ±8 % — готові кошики (ціна найбільшої заявки, сума), далі — окремі великі рівні
    const liv = (x, r) => { const g = (B, L) => [...B.map(([, u, , p]) => [p, u]), ...usd(L || [])]; return { k: 'Binance', m: x.mid, b: g(x.b, x.fb), a: g(x.a, x.fa), lo: x.mid * (1 - FAR.dn), hi: x.mid * (1 + FAR.up), lv: x.f0 || now, rl: r ? r.lo : null, rh: r ? r.hi : null }; };
    const sp = ok.filter(o => /Spot/.test(o.k)).map(o => { const r = raw(o.k, o); return fs1 && o.k === 'Binance Spot' ? liv(Y, r) : r; }), pp = [];
    { const o = ok.find(o => o.k === 'Binance Perp'); if (fresh) pp.push(liv(X, o ? raw(o.k, o) : null)); else if (o) pp.push(raw(o.k, o)); } for (const k of ['OKX Perp', 'Bybit Perp']) { const o = ok.find(o => o.k === k); if (o) pp.push(raw(k, o)); }
    for (const [nm, V, m] of [['spot', sp, sm], ['perp', skip ? [] : pp, pm]]) {
      if (!V.length || !m) continue; const key = c + '|' + nm, N = track(S.far[key] || [], farShelves(V, m), HL, pm && m ? pm / m : 1, now); S.far[key] = N;
      // глибина: [біржа, вниз %, вгору %, звідки збираємо далекі рівні живого стакана (мс) | null]
      R[nm] = { ven: V.map(v => [v.k, +Math.min(100, (1 - (v.rl || v.lo) / v.m) * 100).toFixed(1), +Math.min(999, ((v.rh || v.hi) / v.m - 1) * 100).toFixed(1), v.lv || null]), list: N.filter(w => !w.off).sort((x, y) => y.u - x.u).map(w => ({ s: w.s, p: +w.p.toPrecision(7), u: w.u, m: w.m, v: w.v, n: w.n, r: w.r, b: w.b, age: Math.round((now - w.t0) / 6e4), sc: w.sc, vk: w.vk })) };
    }
    return R;
  }
  function skew(c, now) {
    const W = WALLS.coins[c]; let b = 0, a = 0; for (const v of (W && W.vb) || []) if (/Spot/.test(v[0]) && v[7] != null) { b += v[7]; a += v[8]; }
    const sh = b + a > 0 ? b / (b + a) : null, FL = readJ(F('flow1h.json'), null), pf = FL && FL.coins && FL.coins[c]; let pb = 0, ps = 0; for (const v of ['bp', 'op', 'yp']) if (pf && pf[v]) { pb += pf[v][0]; ps += pf[v][1]; }
    const psh = pb + ps > 0 ? pb / (pb + ps) : null; let o = S.skew[c]; if (o && now - o.t > 40 * 6e4) o = null;
    let d = sh == null ? 0 : sh >= .65 ? 1 : sh <= .35 ? -1 : o && o.d === 1 && sh >= .62 ? 1 : o && o.d === -1 && sh <= .38 ? -1 : 0;
    S.skew[c] = o && o.d === d ? { ...o, t: now } : { d, t0: now, t: now, st: !o ? 1 : 0 };
    const q = S.skew[c]; return { sh: sh == null ? null : +sh.toFixed(3), d, min: Math.round((now - q.t0) / 6e4), least: q.st || 0, psh: psh == null ? null : +psh.toFixed(3) };
  }
  setInterval(() => { const now = Date.now(); for (const k in S.hit) if (now - S.hit[k].t > SH_RULES.again * 36e5) delete S.hit[k]; writeJ(F('shelf-state3.json'), S); }, 60e3);
  setTimeout(() => { try { for (const f of fs.readdirSync(F('.').replace(/\/\.$/, ''))) { const m = f.match(/^shelf-(\d{4}-\d\d-\d\d)\.jsonl$/); if (m && Date.now() - Date.parse(m[1]) > 180 * 864e5) fs.unlinkSync(F(f)); } } catch {} }, 90e3);

  // повтор дня: [t, ціна, спот [[бік, ціна, $, найбільша $, оцінка|null]…], ф'ючерси […]]
  const RC = new Map(); let rq = Promise.resolve();
  const merge = L => ['a', 'b'].flatMap(s => { const A = L.filter(w => w[0] === s).sort((x, y) => y[2] - x[2]), o = []; for (const w of A) { const z = o.find(q => Math.abs(q[1] / w[1] - 1) <= 0.0015); if (z) z[2] += w[2]; else o.push([s, w[1], w[2], w[2], null]); } return o.sort((x, y) => y[2] - x[2]).slice(0, 4); });
  async function dayRows(d, c) {
    const today = d === new Date().toISOString().slice(0, 10), key = d + c, h = RC.get(key); if (h && (!today || Date.now() - h.t < 5 * 6e4)) return h.v;
    const rd = async (f, tag, fn) => { const o = []; if (!has(F(f))) return o; const rl = readline.createInterface({ input: openPlain(F(f)), crlfDelay: Infinity }); for await (const l of rl) if (l.includes(tag)) { try { o.push(fn(JSON.parse(l))); } catch {} } return o; };
    const N = await rd(`shelf-${d}.jsonl`, `,"${c}",`, x => [x[0], x[2], x[3] || [], x[4] || []]), t0 = N.length ? N[0][0] : Infinity;
    let O = []; if (!N.length || t0 % 864e5 > 15 * 6e4) O = (await rd(`hist-${d}.jsonl`, `"c":"${c}"`, x => x.t < t0 ? [x.t, x.mid, merge((x.sw || []).map(w => [w[0], w[1], w[2]])), merge((x.lw || []).length ? x.lw.map(w => [w[0], w[1], w[2]]) : (x.pw || []).map(w => [w[0], w[1], w[2]]))] : null)).filter(Boolean);
    const v = [...O, ...N]; RC.set(key, { t: Date.now(), v }); while (RC.size > 6) RC.delete(RC.keys().next().value); return v;
  }
  async function replay(c, from, to) { if (!LIST.includes(c) || !(to > from) || to - from > 50 * 36e5) return null; const ds = []; for (let t = Math.floor(from / 864e5) * 864e5; t < to; t += 864e5) ds.push(new Date(t).toISOString().slice(0, 10)); const p = rq.then(async () => { const o = []; for (const d of ds) o.push(...await dayRows(d, c)); return o.filter(x => x[0] >= from && x[0] <= to); }); rq = p.catch(() => {}); return p; }
  const stats = () => ({ since: S.since, open: S.touch.length, done: S.done, rules: SH_RULES });
  return { scan, replay, get: c => c ? (CUR[c] ? { ...CUR[c], j: stats() } : null) : { t: Date.now(), coins: Object.fromEntries(Object.entries(CUR).map(([k, v]) => [k, v.skew])), j: stats() } };
}
