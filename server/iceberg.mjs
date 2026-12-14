// Айсберги / поповнення заявок на Binance Perp по всьому списку монет (14.12.2026).
// Два потоки на всі монети: угоди (aggTrade, шлях /market) і верхні 5 рівнів стакану кожні 100 мс (depth5@100ms, шлях /public).
// Сам детектор — iceberg-core.js (той самий код перевірявся в браузері на живих даних).
// Події: пам'ять 48 год (icebergs.json) + історія по днях ice-YYYY-MM-DD.jsonl (60 днів) для майбутнього бектесту.
// Поки що лише записуємо і показуємо на графіку; чинником картки в «Аналізі» не є — спершу бектест.
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const WebSocket = require('./vendor/ws.cjs');
const { createIcebergDetector } = require('./iceberg-core.js');

export function startIcebergs({ LIST, DIR, F, log, readJ, writeJ }) {
  const KEEP_H = 48, MERGE_MS = 60e3;
  const EV = readJ(F('icebergs.json'), {}); // c -> [події]
  const ST = { trades: 0, frames: 0, since: Date.now(), conn: {}, lastMsg: {}, reconnects: 0, events: 0, closed: {}, near: [] };
  const day = t => new Date(t).toISOString().slice(0, 10);
  const det = createIcebergDetector(e => {
    const L = EV[e.c] || (EV[e.c] = []);
    const last = L[L.length - 1];
    // той самий рівень знову захищають протягом хвилини — це одна подія, не нова
    if (last && last.s === e.s && last.p === e.p && e.t0 - last.t1 < MERGE_MS) {
      last.t1 = e.t1; last.q = +(last.q + e.q).toPrecision(6); last.usd += e.usd; last.cyc += e.cyc; last.hid = +(last.hid + e.hid).toPrecision(6);
      last.score = Math.max(last.score, e.score); last.n = (last.n || 1) + 1;
    } else { L.push({ ...e, n: 1 }); ST.events++; }
    try { fs.appendFileSync(F(`ice-${day(e.t1)}.jsonl`), JSON.stringify(e) + '\n'); } catch {}
    log('айсберг', e.c, e.s === 'buy' ? 'купівля' : 'продаж', e.p, '$' + e.usd, 'бал', e.score);
  }, { onClose: x => {
    // діагностика для підбору порогів: скільки епізодів і чим закінчились; «майже» = рівень встояв, ≥3 поповнення, але не пройшов інші фільтри
    ST.closed[x.why] = (ST.closed[x.why] || 0) + 1;
    if (!x.pass && x.why !== 'пробили' && x.cyc >= 3) { ST.near.push({ t: Date.now(), ...x }); if (ST.near.length > 200) ST.near.shift(); }
  } });
  const sym = c => c.toLowerCase() + 'usdt';
  function stream(name, path, suf, onData) {
    const url = `wss://fstream.binance.com/${path}/stream?streams=` + LIST.map(c => sym(c) + suf).join('/');
    let w = null, delay = 3000;
    const go = () => {
      w = new WebSocket(url, { handshakeTimeout: 15000 });
      w.on('open', () => { ST.conn[name] = Date.now(); delay = 3000; log('айсберги: потік', name, 'відкрито'); });
      w.on('message', m => { ST.lastMsg[name] = Date.now(); let j; try { j = JSON.parse(m); } catch { return; } if (j.data) onData(j.data); });
      w.on('error', e => log('айсберги: потік', name, 'помилка', e.message));
      w.on('close', () => { ST.conn[name] = 0; ST.reconnects++; setTimeout(go, delay); delay = Math.min(delay * 2, 60e3); });
    };
    go();
    // якщо 60 с тиша — перепідключаємось (Binance також рве з'єднання раз на 24 год)
    setInterval(() => { if (w && w.readyState === 1 && Date.now() - (ST.lastMsg[name] || 0) > 60e3) { log('айсберги: потік', name, 'мовчить — перепідключаю'); w.terminate(); } }, 15e3);
  }
  const coinOf = s => s.replace(/USDT$/, '');
  stream('угоди', 'market', '@aggTrade', d => { ST.trades++; det.trade(coinOf(d.s), +d.p, +d.q, d.T, d.m); });
  stream('стакан', 'public', '@depth5@100ms', d => { ST.frames++; det.frame(coinOf(d.s), d.b.map(x => [+x[0], +x[1]]), d.a.map(x => [+x[0], +x[1]]), d.T); });
  setInterval(() => { try { det.pump(); } catch (e) { log('айсберги: pump', e.message); } }, 100);
  // прибирання: пам'ять 48 год, файли історії 60 днів; запис на диск раз на хвилину
  setInterval(() => {
    const cut = Date.now() - KEEP_H * 3600e3;
    for (const c in EV) { EV[c] = EV[c].filter(e => e.t1 >= cut); if (!EV[c].length) delete EV[c]; }
    writeJ(F('icebergs.json'), EV);
    try { for (const f of fs.readdirSync(DIR)) { const m = f.match(/^ice-(\d{4}-\d\d-\d\d)\.jsonl$/); if (m && Date.now() - Date.parse(m[1]) > 60 * 864e5) fs.unlinkSync(F(f)); } } catch {}
  }, 60e3);
  return {
    get: c => ({ t: Date.now(), c, events: (EV[c] || []).slice(-200) }),
    summary: () => { const d = Date.now() - 24 * 3600e3; return Object.fromEntries(Object.entries(EV).map(([c, L]) => [c, L.filter(e => e.t1 >= d).length])); },
    status: () => ({ trades: ST.trades, frames: ST.frames, since: ST.since, conn: ST.conn, lastMsg: ST.lastMsg, reconnects: ST.reconnects, events: ST.events, closed: ST.closed, nearCount: ST.near.length }),
    near: () => ST.near.slice(-100),
  };
}
