// «Мій спот» (25.12.2026): приватний портфель власника. Список монет, кількість і вкладена сума приходять лише з пристрою з ключем
// (POST /spot) і лежать у /var/lib/pi/spot.json; у відкритому коді, /status, /walls і журналі їх немає. Читання — теж лише з ключем.
// Раз на 5 хв: ціна Bybit Spot, тренд 1D і 4h (ціна > EMA20 > EMA50 — вгору, навпаки — вниз, лише закриті свічки),
// найближчі полки покупців і продавців на споті (Binance, OKX, Bybit, Coinbase; ±5 %, ≥ ×3 звичайного рівня), вартість портфеля по днях за рік.
export function startSpot({ F, log, J, readJ, writeJ, sleep, bookWalls, nice, file = 'spot.json', delay = 20e3 }) {
  let S = readJ(F(file), { t: 0, items: [] }), D = {}, HIST = [], T = 0, busy = null, again = false;
  const K = {}, AGE = {}, MISS = {}; // свічки 1D (кеш 1 год); вік полиць; біржі без лістингу (кеш 1 доба)
  const num = a => a.map(x => [+x[0], +x[1]]), H = 36e5;
  const by = r => { if (!r.result || !r.result.b || !r.result.b.length) throw new Error('нема лістингу'); return { b: num(r.result.b), a: num(r.result.a) }; };
  const VEN = [
    ['Binance', async c => { const j = await J(`https://api.binance.com/api/v3/depth?symbol=${c}USDT&limit=1000`); return { b: num(j.bids), a: num(j.asks) }; }],
    ['OKX', async c => { const j = await J(`https://www.okx.com/api/v5/market/books?instId=${c}-USDT&sz=400`), d = j.data && j.data[0]; if (!d) throw new Error('нема лістингу'); return { b: num(d.bids), a: num(d.asks) }; }],
    ['Bybit', async c => by(await J(`https://api.bybit.com/v5/market/orderbook?category=spot&symbol=${c}USDT&limit=200`))],
    ['Coinbase', async c => { const j = await J(`https://api.exchange.coinbase.com/products/${c}-USD/book?level=2`); if (!j.bids) throw new Error('нема лістингу'); return { b: num(j.bids), a: num(j.asks) }; }],
  ];
  const kl = async (c, iv, n) => { const j = await J(`https://api.bybit.com/v5/market/kline?category=spot&symbol=${c}USDT&interval=${iv}&limit=${n}`), l = j.result && j.result.list; if (!l || !l.length) throw new Error('нема свічок'); return l.map(x => [+x[0], +x[4]]).reverse(); };
  const ema = (a, n) => { let e = a[0]; const k = 2 / (n + 1); for (const x of a) e += (x - e) * k; return e; };
  const trend = (k, ms) => { const a = k.filter(x => x[0] + ms <= Date.now()).map(x => x[1]); if (a.length < 60) return null; const p = a[a.length - 1], e2 = ema(a, 20), e5 = ema(a, 50); return p > e2 && e2 > e5 ? 1 : p < e2 && e2 < e5 ? -1 : 0; };
  async function walls(c) {
    const now = Date.now();
    const ok = (await Promise.all(VEN.map(async ([n, f]) => {
      const m = c + n; if (MISS[m] > now) return null;
      try { const o = await f(c); return o.b.length && o.a.length ? o : null; } catch (e) { if (/лістингу|HTTP 40[04]/.test(e.message)) MISS[m] = now + 24 * H; return null; }
    }))).filter(Boolean);
    if (!ok.length) return null;
    const mid = (ok[0].b[0][0] + ok[0].a[0][0]) / 2, bs = nice(mid * 0.002), { cur } = bookWalls(ok, mid, bs, mid * 0.95, mid * 1.05);
    const old = AGE[c] || {}, st = {};
    for (const w of cur) { const k = [0, -1, 1].map(d => w.s + bs + ':' + (w.n + d)).find(x => old[x]); st[w.s + bs + ':' + w.n] = k ? old[k] : now; }
    AGE[c] = st;
    const near = s => { const l = cur.filter(w => w.s === s).sort((x, y) => Math.abs(x.p - mid) - Math.abs(y.p - mid))[0]; return l ? [+l.p.toPrecision(6), Math.round(l.u), +l.r.toFixed(1), Math.round((now - st[s + bs + ':' + l.n]) / 6e4)] : null; };
    return { mid, b: near('b'), a: near('a') };
  }
  async function run() {
    const items = S.items;
    if (!items.length) { D = {}; HIST = []; T = Date.now(); return; }
    let px = {}; try { const j = await J('https://api.bybit.com/v5/market/tickers?category=spot'); for (const x of j.result.list) px[x.symbol] = [+x.lastPrice, +x.price24hPcnt * 100]; } catch (e) { log('мій спот: ціни', e.message); }
    const N = {};
    for (const { c } of items) {
      const o = { ...(D[c] || {}) }, q = px[c + 'USDT'];
      if (q) { o.p = q[0]; o.d = +q[1].toFixed(2); o.tp = Date.now(); }
      try { if (!K[c] || Date.now() - K[c].t > H) K[c] = { t: Date.now(), d: await kl(c, 'D', 366) }; o.t1 = trend(K[c].d, 24 * H); } catch {}
      try { o.t4 = trend(await kl(c, '240', 200), 4 * H); } catch {}
      try { const w = await walls(c); o.b = w && w.b; o.a = w && w.a; if (w && !q) { o.p = w.mid; o.tp = Date.now(); } } catch { o.b = o.a = null; }
      N[c] = o; await sleep(700);
    }
    // вартість по днях: сьогоднішні кількості × ціна закриття дня; лише дні, коли ціна є в усіх монет
    const M = new Map(); for (const { c, q } of items) for (const [t, p] of (K[c] ? K[c].d : [])) { const m = M.get(t) || [0, 0]; m[0] += q * p; m[1]++; M.set(t, m); }
    const day = 24 * H; D = N; T = Date.now();
    HIST = [...M].filter(([t, m]) => m[1] === items.length && t + day <= T).sort((x, y) => x[0] - y[0]).map(([t, m]) => [t, +m[0].toFixed(2)]);
  }
  const upd = () => { if (busy) { again = true; return busy; } busy = run().catch(e => log('мій спот', e.message)).finally(() => { busy = null; if (again) { again = false; upd(); } }); return busy; };
  const tm1 = setTimeout(upd, delay), tm2 = setInterval(upd, 5 * 6e4);
  return {
    stop() { clearTimeout(tm1); clearInterval(tm2); S = { t: 0, items: [] }; },
    get: () => ({ ok: true, t: T, saved: S.t, busy: !!busy, items: S.items.map(x => ({ ...x, ...(D[x.c] || {}) })), hist: HIST }),
    set(b) {
      if (!b || !Array.isArray(b.items) || b.items.length > 40) return false;
      const items = [], seen = new Set();
      for (const x of b.items) { const c = String(x && x.c || '').toUpperCase(), q = +x.q, u = +x.u; if (!/^[A-Z0-9]{1,12}$/.test(c) || seen.has(c) || !(q > 0 && q < 1e15) || !(u >= 0 && u < 1e9)) return false; seen.add(c); items.push({ c, q, u }); }
      S = { t: Date.now(), items }; writeJ(F(file), S); upd(); return true;
    },
  };
}
