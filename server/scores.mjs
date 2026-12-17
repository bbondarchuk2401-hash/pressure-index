// Журнал трьох бальних схем «Сетап · бали» (17.12.2026, Богдан: «роби краще від нас і від них в одне» → основна v2,
// а v1 «стара наша» і mtp «як у Liga P3 (реконструкція)» пишуться поруч, щоб на нових даних побачити, яка вгадує краще).
//
// ПРАВИЛА (записано ДО старту, 17.12.2026 ≈ 09:40 Київ; не змінювати до огляду):
//  • раз на годину (з 2-ї хвилини години) по кожній монеті списку — знімок: ціна Binance Perp (mid стін), бали v1 / mtp / v2,
//    складові, вето «А», спот-тиск, повний індекс;
//  • повний індекс на сервері — як на сторінці, але БЕЗ ліквідацій (вага 10 → 0) і з дельтою перпа зі свічок 1m за годину;
//  • через 4 год оцінка за свічками 5m Binance Perp: зміна ціни за 2 і 4 год; «тест 1%»: що ціна зачепила першою — +1% чи −1%
//    від ціни знімка (обидва в одній 5m-свічці → рахуємо проти, консервативно); жодного за 4 год → зміна за 4 год / 1%, у межах ±1;
//  • результат у напрямку балу: сигнал |S| ≥ 4 (перекіс) і окремо |S| ≥ 7 (дисбаланс), з вето «А» і без;
//  • це тест напрямку, не угоди: без комісій, без входу від полиці; сусідні години однієї монети залежні — довіряти лише великим вибіркам;
//  • огляд ≈ 31.12.2026: схема краща, якщо при ≥ 30 сигналах |S| ≥ 7 має вищий середній «тест 1%»; інакше — нічия, без підкручування порогів.
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { scoreCore } = require('./score-core.js');
const H = 36e5;

export function startScores({ LIST, F, log, J, sleep, WALLS }) {
  const pend = (() => { try { return JSON.parse(fs.readFileSync(F('scores-pending.json'), 'utf8')); } catch { return []; } })();
  const done = {}; for (const r of pend) done[r.c + '|' + r.t] = 1;
  const savePend = () => { try { fs.writeFileSync(F('scores-pending.json') + '.tmp', JSON.stringify(pend)); fs.renameSync(F('scores-pending.json') + '.tmp', F('scores-pending.json')); } catch (e) { log('scores', e.message); } };
  const clip = x => Math.max(-1, Math.min(1, x));
  const k1 = rows => { let v = 0, b = 0; for (const a of rows || []) { v += +a[5]; b += +a[9]; } return v > 0 ? { sh: b / v, d: 2 * b - v } : null; };

  async function fullIdx(c, sh1, cS) {
    const [pk, pi, oi, tk] = await Promise.all([
      J(`https://fapi.binance.com/fapi/v1/klines?symbol=${c}USDT&interval=1m&limit=60`).catch(() => null),
      J(`https://fapi.binance.com/fapi/v1/premiumIndex?symbol=${c}USDT`).catch(() => null),
      J(`https://api.bybit.com/v5/market/open-interest?category=linear&symbol=${c}USDT&intervalTime=1h&limit=25`).catch(() => null),
      J(`https://api.bybit.com/v5/market/tickers?category=linear&symbol=${c}USDT`).catch(() => null)]);
    const cP = k1(pk), s = {};
    if (sh1 != null) s.book = clip((2 * sh1 - 1) * 5);
    if (cS) s.dS = clip((2 * cS.sh - 1) * 9);
    if (cP) s.dP = clip((2 * cP.sh - 1) * 9);
    if (pi && pi.lastFundingRate != null) s.fund = clip(-(+pi.lastFundingRate * 100) / 0.0175);
    const L = oi && oi.result && oi.result.list, t0 = tk && tk.result && tk.result.list && tk.result.list[0];
    if (L && L.length >= 25 && t0) { const now = +L[0].openInterest, was = +L[24].openInterest, d = was ? now / was - 1 : 0; s.oi = d > 0 ? Math.sign(+t0.price24hPcnt) * Math.min(1, d / 0.08) : 0; }
    const W = { book: 30, dS: 12.5, dP: 12.5, fund: 20, oi: 15 };
    return 50 + Object.entries(W).reduce((a, [k, w]) => a + (s[k] != null ? 0.5 * w * s[k] : 0), 0);
  }

  async function snap(c, slot) {
    const X = WALLS.coins[c]; if (!X || !X.sw || Date.now() - X.t > 15 * 6e4) return;
    const sk = await J(`https://api.binance.com/api/v3/klines?symbol=${c}USDT&interval=1m&limit=60`).catch(() => null);
    const cS = k1(sk), idx = await fullIdx(c, X.sh1, cS);
    const R = scoreCore({ px: X.mid, shS: X.shS ?? null, cS, idx, sw: X.sw, pw: X.pw || null, nS: (X.vS || []).length, nP: (X.vP || []).length });
    const one = m => ({ S: m.S, p: m.p, A: m.A ? 1 : 0 });
    pend.push({ c, t: slot, ts: Date.now(), px: X.mid, spi: R.spi == null ? null : +R.spi.toFixed(1), idx: +idx.toFixed(1), v1: one(R.v1), mtp: one(R.mtp), v2: one(R.v2) });
    done[c + '|' + slot] = 1;
  }

  async function evalOne(r) {
    const k = await J(`https://fapi.binance.com/fapi/v1/klines?symbol=${r.c}USDT&interval=5m&startTime=${r.ts}&limit=49`);
    if (!k || k.length < 48) return false;
    const e = r.px, up = e * 1.01, dn = e * 0.99; let first = 0, c2 = null;
    for (let i = 0; i < 48; i++) { const h = +k[i][2], l = +k[i][3]; if (i === 23) c2 = +k[i][4];
      if (!first) { if (h >= up && l <= dn) first = 2; else if (h >= up) first = 1; else if (l <= dn) first = -1; } }
    const c4 = +k[47][4];
    Object.assign(r, { r2: +((c2 / e - 1) * 100).toFixed(3), r4: +((c4 / e - 1) * 100).toFixed(3), first });
    return true;
  }

  // результат «тесту 1%» у напрямку dir
  const t1 = (r, dir) => r.first === 2 ? -1 : r.first ? (r.first === dir ? 1 : -1) : clip(dir * r.r4);

  function stats(c) {
    const rows = [];
    try { for (const f of fs.readdirSync(F('.').replace(/\/\.$/, '')).filter(f => /^scores-\d{4}-\d\d\.jsonl$/.test(f)).sort())
      for (const l of fs.readFileSync(F(f), 'utf8').split('\n')) if (l) { const r = JSON.parse(l); if (!c || r.c === c) rows.push(r); } } catch {}
    const out = {};
    for (const sc of ['v1', 'mtp', 'v2']) {
      out[sc] = {};
      for (const [name, min, needA] of [['s4', 4, 0], ['s4A', 4, 1], ['s7', 7, 0], ['s7A', 7, 1]]) {
        const sel = rows.filter(r => Math.abs(r[sc].S) >= min && (!needA || r[sc].A));
        const v = sel.map(r => t1(r, Math.sign(r[sc].S))), w = v.filter(x => x > 0).length;
        out[sc][name] = { n: sel.length, win: sel.length ? +(w / sel.length * 100).toFixed(1) : null, avg: sel.length ? +(v.reduce((a, x) => a + x, 0) / sel.length).toFixed(3) : null,
          r4: sel.length ? +(sel.reduce((a, r) => a + Math.sign(r[sc].S) * r.r4, 0) / sel.length).toFixed(3) : null };
      }
    }
    return { since: rows.length ? rows[0].t : null, snaps: rows.length, pending: pend.filter(r => !c || r.c === c).length, stats: out,
      last: rows.slice(-48).map(r => ({ c: r.c, t: r.t, px: r.px, v1: r.v1.S, mtp: r.mtp.S, v2: r.v2.S, first: r.first, r4: r.r4 })) };
  }

  (async () => {
    await sleep(150e3); // дочекатися перших стін
    for (;;) {
      const now = Date.now(), slot = Math.floor(now / H) * H;
      if (now - slot >= 2 * 6e4) for (const c of LIST) {
        if (done[c + '|' + slot]) continue;
        try { await snap(c, slot); } catch (e) { log('scores snap', c, e.message); }
        await sleep(800);
      }
      // оцінка тих, кому вже 4 год 5 хв
      for (const r of pend.filter(r => Date.now() - r.ts >= 4 * H + 5 * 6e4).slice(0, 40)) {
        try { if (await evalOne(r)) { fs.appendFileSync(F(`scores-${new Date(r.t).toISOString().slice(0, 7)}.jsonl`), JSON.stringify(r) + '\n'); pend.splice(pend.indexOf(r), 1); } }
        catch (e) { log('scores eval', r.c, e.message); if (Date.now() - r.ts > 48 * H) pend.splice(pend.indexOf(r), 1); }
        await sleep(500);
      }
      savePend();
      for (const k of Object.keys(done)) if (+k.split('|')[1] < Date.now() - 6 * H) delete done[k];
      await sleep(60e3);
    }
  })();
  let cache = {};
  return { get: c => { const k = c || '*'; if (cache[k] && Date.now() - cache[k].t < 5 * 6e4) return cache[k].v; const v = stats(c); cache[k] = { t: Date.now(), v }; return v; }, pending: () => pend.length };
}
