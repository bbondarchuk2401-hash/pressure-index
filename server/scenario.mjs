// Журнал сценаріїв коридору (14.12.2026, Богдан: «журнал сценаріїв перемісти для прорахунку на сервер»).
// Ідея з розбору Liquidar (Mr. Trader Pro, 14.12): коридор між найближчими сильними стінами; шорт при закритті нижче опори,
// якщо спот у мінусі і біди ±1% ≤ 35%; лонг при закритті вище стелі, якщо спот у плюсі і індекс ≥ 55. У коридорі — поза ринком.
// Записуємо ВСІ пробої коридору з позначкою «умови виконані / ні» — так видно, чи їхні фільтри щось додають.
// Правила (зафіксовані до запуску, 14.12.2026 ≈ 17:45 Київ):
//  - коридор (уточнено 14.12 ≈ 17:55, до першої угоди): опора = найсильніша стіна бідів на 0,5–3% нижче ціни, стеля = найсильніша стіна
//    асків на 0,5–3% вище (стіни сервера, від ×5 і стоїть ≥ 10 хв). Перша версія брала найближчі стіни від ×3 — коридор BTC вийшов 0,3%;
//    беремо коридор з ПОПЕРЕДНЬОГО прогону, щоб стіни після пробою не підмінили рівень;
//  - тригер: перша закрита 15m свічка Binance Perp після того прогону з закриттям за рівнем; вхід = це закриття;
//  - стоп: назад за рівень на 0,5% (шорт: рівень × 1,005), але не ближче 1% від входу; > 3% — угоди немає (записується як «стоп > 3%»);
//  - ціль: перша сильна стіна (×5) за рівнем, до якої від входу не ближче, ніж до стопу; якщо такої немає — дзеркальна ширина коридору;
//    якщо й вона ближча за стоп — угоди немає («ціль < стопу»). (Уточнено 14.12 ≈ 18:05, до першої угоди: найближча стіна часто впритул.)
//  - вихід: стоп / ціль / 6 год (за закриттям); у свічці, де досягнуто і стоп, і ціль, — стоп; комісія 0,1% ціни входу за угоду;
//  - одна відкрита угода на монету й напрям; той самий рівень повторно — не раніше ніж через 2 год.
// Індекс тиску рахується тут як на сторінці, але без ліквідацій (на сервері немає їхнього потоку): стакан 30, дельта спот 12,5,
// дельта перп 12,5 (обидві за 1 год з 1m-свічок Binance, taker buy), фандинг 20 (Binance), OI 15 (Bybit, 24 год).
const W = { book: 30, dS: 12.5, dP: 12.5, fund: 20, oi: 15 };
const clip = x => Math.max(-1, Math.min(1, x));
const H = 3600e3, Q = 15 * 60e3;

export function startScenarios({ LIST, F, log, readJ, writeJ, J, WALLS, sleep }) {
  const S = readJ(F('scenarios.json'), { corr: {}, open: [], closed: [], lastLvl: {}, started: Date.now() });
  if (S.v !== 2) { S.corr = {}; S.v = 2; S.started = Date.now(); } // v2 = коридор 0,5–3%, стіни ×5, ціль ≥ стоп
  const save = () => writeJ(F('scenarios.json'), S);
  let FUND = {}, fundT = 0;

  async function ctx(c) {
    const kl = async (host, path) => { const k = await J(`https://${host}${path}?symbol=${c}USDT&interval=1m&limit=61`); const x = k.slice(0, -1); let v = 0, b = 0; for (const r of x) { v += +r[5]; b += +r[9]; } return v ? { d: 2 * b - v, sh: b / v } : null; };
    const [dS, dP, oi, tk] = await Promise.all([
      kl('api.binance.com', '/api/v3/klines').catch(() => null),
      kl('fapi.binance.com', '/fapi/v1/klines').catch(() => null),
      J(`https://api.bybit.com/v5/market/open-interest?category=linear&symbol=${c}USDT&intervalTime=1h&limit=25`).then(j => j.result && j.result.list).catch(() => null),
      J(`https://api.bybit.com/v5/market/tickers?category=linear&symbol=${c}USDT`).then(j => j.result && j.result.list && j.result.list[0]).catch(() => null),
    ]);
    const w = WALLS.coins[c] || {}, sh1 = w.sh1;
    const s = {};
    if (sh1 != null) s.book = clip((2 * sh1 - 1) * 5);
    if (dS) s.dS = clip((2 * dS.sh - 1) * 9);
    if (dP) s.dP = clip((2 * dP.sh - 1) * 9);
    if (FUND[c] != null) s.fund = clip(-FUND[c] / 0.0175);
    if (Array.isArray(oi) && oi.length > 1 && tk) { const oiD = (oi[0].openInterest / oi[oi.length - 1].openInterest - 1) * 100, pch = +tk.price24hPcnt * 100; s.oi = oiD > 0 ? Math.sign(pch) * Math.min(1, oiD / 8) : 0; }
    let sum = 0; for (const k in W) if (s[k] != null) sum += 0.5 * W[k] * s[k];
    const idx = Math.max(0, Math.min(100, 50 + sum));
    const sdir = !dS ? null : Math.abs(dS.sh - 0.5) < 0.02 ? 0 : Math.sign(dS.sh - 0.5);
    return { sh1, idx: +idx.toFixed(1), dS: dS ? +dS.sh.toFixed(4) : null, dP: dP ? +dP.sh.toFixed(4) : null, sdir, fund: FUND[c] ?? null };
  }

  function corridor(c) {
    const w = WALLS.coins[c]; if (!w || !w.walls) return null;
    const px = w.mid, str = w.walls.filter(x => x.r >= 5 && x.age >= 10), d = x => Math.abs(x.p / px - 1);
    const inB = x => d(x) >= 0.005 && d(x) <= 0.03;
    const Sb = str.filter(x => x.s === 'b' && x.p < px && inB(x)).sort((a, b) => b.u - a.u)[0], Ra = str.filter(x => x.s === 'a' && x.p > px && inB(x)).sort((a, b) => b.u - a.u)[0];
    if (!Sb && !Ra) return null;
    const Sx = Sb ? str.filter(x => x.s === 'b' && x.p < Sb.p).map(x => x.p).sort((a, b) => b - a) : [], Rx = Ra ? str.filter(x => x.s === 'a' && x.p > Ra.p).map(x => x.p).sort((a, b) => a - b) : [];
    return { t: w.t || Date.now(), px, S: Sb ? { p: Sb.p, u: Sb.u, r: Sb.r } : null, R: Ra ? { p: Ra.p, u: Ra.u, r: Ra.r } : null, Sx, Rx };
  }

  function track(tr, kl) {
    for (const k of kl) {
      const t = +k[0], o = +k[1], h = +k[2], l = +k[3], cl = +k[4];
      if (t < tr.t) continue; // свічка входу: вхід на її закритті, наступні — з t ≥ tr.t
      const L = tr.side === 'long';
      const hitS = L ? l <= tr.stop : h >= tr.stop, hitT = L ? h >= tr.tp : l <= tr.tp;
      let ex = null, why = null;
      if (hitS) { ex = tr.stop; why = 'стоп'; } else if (hitT) { ex = tr.tp; why = 'ціль'; } else if (t + Q >= tr.t + 6 * H) { ex = cl; why = 'час 6 год'; }
      if (ex != null) { const risk = Math.abs(tr.entry - tr.stop0); tr.exit = ex; tr.why = why; tr.tc = t + Q; tr.R = +(((L ? ex - tr.entry : tr.entry - ex) - 0.001 * tr.entry) / risk).toFixed(3); return true; }
    }
    return false;
  }

  async function run() {
    try { const pi = await J('https://fapi.binance.com/fapi/v1/premiumIndex'); FUND = {}; for (const x of pi) if (x.symbol.endsWith('USDT')) FUND[x.symbol.slice(0, -4)] = +x.lastFundingRate * 100; fundT = Date.now(); } catch (e) { log('сценарії: фандинг', e.message); }
    const now = Date.now();
    for (const c of LIST) {
      try {
        const prev = S.corr[c];
        const needK = prev || S.open.some(x => x.c === c);
        let kl = null;
        if (needK) { kl = await J(`https://fapi.binance.com/fapi/v1/klines?symbol=${c}USDT&interval=15m&limit=40`); kl = kl.filter(k => +k[0] + Q <= now); }
        // 1) відкриті угоди
        for (const tr of S.open.filter(x => x.c === c)) if (kl && track(tr, kl)) { S.open = S.open.filter(x => x !== tr); S.closed.push(tr); log('сценарій закрито', c, tr.side, tr.why, tr.R + 'R'); }
        // 2) пробій коридору з попереднього прогону
        if (prev && kl) {
          for (const k of kl) {
            const t = +k[0] + Q, cl = +k[4]; if (t <= prev.t) continue;
            let side = null, lvl = null, nxt = null;
            if (prev.S && cl < prev.S.p) { side = 'short'; lvl = prev.S; }
            else if (prev.R && cl > prev.R.p) { side = 'long'; lvl = prev.R; }
            if (!side) continue;
            const key = c + side + lvl.p;
            if (S.open.some(x => x.c === c && x.side === side) || (S.lastLvl[key] && t - S.lastLvl[key] < 2 * H)) break;
            S.lastLvl[key] = t;
            const L = side === 'long', x = await ctx(c);
            const met = L ? x.sdir > 0 && x.idx >= 55 : x.sdir < 0 && x.sh1 != null && x.sh1 <= 0.35;
            let stop = L ? Math.min(lvl.p * 0.995, cl * 0.99) : Math.max(lvl.p * 1.005, cl * 1.01);
            { const sd = Math.abs(cl - stop), xs = (L ? prev.Rx : prev.Sx) || [], far = xs.find(p => (L ? p - cl : cl - p) >= sd), mir = prev.S && prev.R ? (L ? prev.R.p + (prev.R.p - prev.S.p) : prev.S.p - (prev.R.p - prev.S.p)) : null; nxt = far ?? mir; }
            const dist = Math.abs(stop - cl) / cl;
            const rec = { id: c + '-' + t, c, side, t, lvl: lvl.p, lvlU: lvl.u, lvlR: lvl.r, entry: cl, stop, stop0: stop, tp: nxt, met, ctx: x, corr: { S: prev.S && prev.S.p, R: prev.R && prev.R.p } };
            const tgtD = nxt == null ? 0 : (L ? nxt - cl : cl - nxt), stpD = Math.abs(cl - stop);
            if (dist > 0.03 || nxt == null || tgtD <= 0 || tgtD < stpD) { rec.why = dist > 0.03 ? 'стоп > 3%' : nxt == null || tgtD <= 0 ? 'нема цілі' : 'ціль < стопу'; rec.skip = 1; rec.tc = t; S.closed.push(rec); log('сценарій без угоди', c, side, rec.why); }
            else { S.open.push(rec); log('сценарій', c, side, 'від', lvl.p, met ? 'умови ✓' : 'умови ✗'); if (track(rec, kl.filter(k => +k[0] >= t))) { S.open = S.open.filter(y => y !== rec); S.closed.push(rec); } }
            break;
          }
        }
        const cr = corridor(c); if (cr) S.corr[c] = cr;
      } catch (e) { log('сценарії', c, e.message); }
      await sleep(1500);
    }
    if (S.closed.length > 3000) S.closed = S.closed.slice(-3000);
    for (const k in S.lastLvl) if (now - S.lastLvl[k] > 24 * H) delete S.lastLvl[k];
    S.t = Date.now(); save();
  }

  function stats() {
    const g = arr => { const d = arr.filter(x => !x.skip && x.R != null), w = d.filter(x => x.R > 0), gw = w.reduce((a, x) => a + x.R, 0), gl = -d.filter(x => x.R <= 0).reduce((a, x) => a + x.R, 0); return { n: d.length, wins: w.length, R: +(gw - gl).toFixed(2), pf: gl ? +(gw / gl).toFixed(2) : (gw ? null : 0) }; };
    const c = S.closed;
    return { met: g(c.filter(x => x.met)), notmet: g(c.filter(x => !x.met)), metShort: g(c.filter(x => x.met && x.side === 'short')), metLong: g(c.filter(x => x.met && x.side === 'long')), all: g(c), skipped: c.filter(x => x.skip).length };
  }

  (async () => { await sleep(150e3); for (;;) { const t0 = Date.now(); await run(); await sleep(Math.max(60e3, 5 * 60e3 - (Date.now() - t0))); } })();
  return { get: () => ({ t: S.t, started: S.started, stats: stats(), open: S.open, closed: S.closed.slice(-60).reverse(), corr: S.corr }) };
}
