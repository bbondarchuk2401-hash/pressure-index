// Окремий процес (fork із worker): архів для перевірки входу на відкаті на даних, яких пошук не бачив (23.12.2026, Богдан: «шукай»).
// Джерело — статичний data.binance.vision (ваги API не витрачає). Черга: 1) 30 монет, 01.2023 – 17.12.2025; 2) ще ≈70 монет, 17.12.2025 – 22.12.2026.
// ka-МОНЕТА.jsonl: [t,o,h,l,c,обсяг $,купівлі $] 5m ф'ючерси; ma-МОНЕТА.jsonl: [t, OI у монетах, топ позиції L/S, рахунки L/S] (дні впереміш — сортувати). Готово — *.done.
import fs from 'node:fs';import path from 'node:path';import { unzip1, parseMetrics } from './metrics-bf.mjs';
const DIR = process.argv[2], LIST = process.argv[3].split(','), F = f => path.join(DIR, f), sleep = ms => new Promise(r => setTimeout(r, ms));
const X = 'DOGE,1000PEPE,1000SHIB,FIL,ARB,OP,INJ,SEI,TIA,ATOM,ETC,RENDER,FET,GALA,SAND,MANA,AXS,CRV,COMP,SNX,DYDX,IMX,JUP,WIF,1000BONK,1000FLOKI,ENA,PENDLE,STX,RUNE,ALGO,VET,THETA,EGLD,KAVA,ZIL,IOTA,NEO,DASH,XTZ,CHZ,GRT,ENJ,SUSHI,1INCH,YFI,ZRX,BAT,MASK,APE,GMT,JASMY,LPT,ENS,AR,TRB,BLUR,ORDI,1000SATS,PYTH,JTO,STRK,ETHFI,EIGEN,KAS,POL,S,TON,TRUMP,PENGU'.split(',');
const H = 'https://data.binance.vision/data/futures/um', D = 864e5, iso = t => new Date(t).toISOString();
async function zip(u) { for (let k = 0; k < 5; k++) { try { const r = await fetch(u, { signal: AbortSignal.timeout(60e3) }); if (r.status === 404) return null; if (!r.ok) throw new Error('HTTP ' + r.status); return unzip1(Buffer.from(await r.arrayBuffer())); } catch (e) { await sleep(3000 * (k + 1)); } } return undefined; }
async function pool(a, n, f) { const q = a.slice(); await Promise.all(Array.from({ length: n }, async () => { while (q.length) await f(q.shift()); })); }
const kl = s => s.split('\n').map(l => l.split(',')).filter(a => +a[0] > 1e12).map(a => { let t = +a[0]; if (t > 1e14) t = Math.floor(t / 1000); return JSON.stringify([t, +a[1], +a[2], +a[3], +a[4], Math.round(+a[7]), Math.round(+a[10])]); });
process.on('disconnect', () => process.exit(0));
async function klines(c, A, B, tag, K = 'ka', H = 'https://data.binance.vision/data/futures/um') { // свічки: місячні архіви, краї — добові
  if (fs.existsSync(F(`${K}-${c}.done`))) return; const s = c + 'USDT', f = F(`${K}-${c}.jsonl`); let miss = 0, bad = 0, first = null; try { fs.unlinkSync(f); } catch {}
  const units = []; for (let t = A; t <= B;) { const d = new Date(t), m1 = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1); if (d.getUTCDate() === 1 && m1 - D <= B) { units.push(['monthly', iso(t).slice(0, 7)]); t = m1; } else { units.push(['daily', iso(t).slice(0, 10)]); t += D; } }
  for (const [p, d] of units) { const z = await zip(`${H}/${p}/klines/${s}/5m/${s}-5m-${d}.zip`); if (z == null) { z === undefined ? bad++ : miss++; continue; } const r = kl(z); if (r.length) { first ??= JSON.parse(r[0])[0]; fs.appendFileSync(f, r.join('\n') + '\n'); } }
  if (!bad) fs.writeFileSync(F(`${K}-${c}.done`), JSON.stringify({ tag, first, miss, t: Date.now() })); console.log('архів свічки', tag, c, first && iso(first).slice(0, 10), 'немає', miss, 'помилок', bad);
}
async function metrics(c, B, K = 'ka', M = 'ma') { // відкритий інтерес і лонг/шорт: лише добові файли
  if (fs.existsSync(F(`${M}-${c}.done`)) || !fs.existsSync(F(`${K}-${c}.done`))) return; const s = c + 'USDT', f = F(`${M}-${c}.jsonl`), { first } = JSON.parse(fs.readFileSync(F(`${K}-${c}.done`), 'utf8')); let miss = 0, bad = 0; try { fs.unlinkSync(f); } catch {}
  const days = []; if (first) for (let t = first - first % D; t <= B; t += D) days.push(iso(t).slice(0, 10));
  await pool(days, 48, async d => { const z = await zip(`${H}/daily/metrics/${s}/${s}-metrics-${d}.zip`); if (z == null) { z === undefined ? bad++ : miss++; return; } let r = []; try { r = parseMetrics(z); } catch { bad++; return; } if (r.length) fs.appendFileSync(f, r.map(x => JSON.stringify([x[0], x[1], x[4], x[5]])).join('\n') + '\n'); });
  if (bad < 5) fs.writeFileSync(F(`${M}-${c}.done`), JSON.stringify({ miss, bad, t: Date.now() })); console.log('архів OI', c, 'днів', days.length, 'немає', miss, 'помилок', bad);
}
await sleep(20e3);
const Y0 = Date.UTC(2023, 0, 1), Y1 = Date.UTC(2025, 11, 17), Z1 = Date.UTC(2026, 11, 22), ck = f => f.catch(e => console.log('архів', e.message));
if (!fs.existsSync(F('ka-ALL.done'))) {
  await pool(LIST, 3, c => ck(klines(c, Y0, Y1, 'роки'))); await pool(X, 3, c => ck(klines(c, Y1, Z1, 'монети')));
  for (const c of LIST) await ck(metrics(c, Y1)); for (const c of X) await ck(metrics(c, Z1)); fs.writeFileSync(F('ka-ALL.done'), String(Date.now()));
}
if (!fs.existsSync(F('kb-ALL.done'))) { await pool(X, 3, c => ck(klines(c, Y0, Y1, 'доказ', 'kb'))); for (const c of X) await ck(metrics(c, Y1, 'kb', 'mb')); fs.writeFileSync(F('kb-ALL.done'), String(Date.now())); }
if (!fs.existsSync(F('kc-ALL.done'))) { await pool(LIST.concat(X), 4, c => ck(klines(c.replace(/^1000/, ''), Date.UTC(2018, 0, 1), Date.UTC(2022, 11, 31), 'спот', 'kc', 'https://data.binance.vision/data/spot'))); fs.writeFileSync(F('kc-ALL.done'), String(Date.now())); }
if (!fs.existsSync(F('kd-ALL.done'))) { const V0 = Date.UTC(2020, 8, 1), V1 = Date.UTC(2022, 11, 31); await pool(LIST.concat(X), 4, c => ck(klines(c, V0, V1, 'OI 2020–22', 'kd'))); for (const c of LIST.concat(X)) await ck(metrics(c, V1, 'kd', 'md')); fs.writeFileSync(F('kd-ALL.done'), String(Date.now())); }
// 6) для моделі «усе разом»: спот 1h (sh-), фандинг (fu-), премія Coinbase (cb-), DVOL (dv-)
const W0 = Date.UTC(2021, 10, 1), W1 = Date.UTC(2026, 11, 22), months = []; for (let t = W0; t <= W1;) { const d = new Date(t); months.push(iso(t).slice(0, 7)); t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1); }
const json = async u => { for (let k = 0; k < 6; k++) { try { const r = await fetch(u, { signal: AbortSignal.timeout(30e3), headers: { 'User-Agent': 'pressure-index/1.0' } }); if (r.ok) return await r.json(); if (r.status === 404) return null; } catch {} await sleep(2500 * (k + 1)); } return null; };
await pool(LIST.concat(X), 5, c => ck((async () => { if (fs.existsSync(F(`sh-${c}.done`))) return; const s = c.replace(/^1000/, '') + 'USDT', o = []; let bad = 0;
  for (const m of months) { const last = m === '2026-12', L = last ? Array.from({ length: 22 }, (_, i) => `2026-12-${String(i + 1).padStart(2, '0')}`) : [m]; for (const d of L) { const z = await zip(`https://data.binance.vision/data/spot/${last ? 'daily' : 'monthly'}/klines/${s}/1h/${s}-1h-${d}.zip`); if (z === undefined) bad++; else if (z) o.push(...kl(z)); } }
  if (o.length) fs.writeFileSync(F(`sh-${c}.jsonl`), o.join('\n') + '\n'); if (!bad) fs.writeFileSync(F(`sh-${c}.done`), '1'); console.log('архів спот 1h', c, o.length, bad); })()));
await pool(LIST.concat(X), 2, c => ck((async () => { if (fs.existsSync(F(`fu-${c}.done`))) return; const o = []; let t = W0; for (;;) { const a = await json(`https://fapi.binance.com/fapi/v1/fundingRate?symbol=${c}USDT&startTime=${t}&limit=1000`); if (!a) return; for (const x of a) o.push(JSON.stringify([x.fundingTime, +x.fundingRate])); if (a.length < 1000) break; t = a[a.length - 1].fundingTime + 1; await sleep(700); }
  if (o.length) fs.writeFileSync(F(`fu-${c}.jsonl`), o.join('\n') + '\n'); fs.writeFileSync(F(`fu-${c}.done`), '1'); await sleep(700); })()));
for (const c of ['BTC', 'ETH', 'SOL']) await ck((async () => { if (fs.existsSync(F(`cb-${c}.done`))) return; const o = []; for (let t = W0; t < W1 + D; t += 300 * 36e5) { const a = await json(`https://api.exchange.coinbase.com/products/${c}-USD/candles?granularity=3600&start=${iso(t)}&end=${iso(t + 299 * 36e5)}`); for (const x of (a || []).sort((p, q) => p[0] - q[0])) o.push(JSON.stringify([x[0] * 1000, x[4], Math.round(x[5] * x[4])])); await sleep(250); } fs.writeFileSync(F(`cb-${c}.jsonl`), o.join('\n') + '\n'); fs.writeFileSync(F(`cb-${c}.done`), '1'); console.log('архів coinbase', c, o.length); })());
for (const c of ['BTC', 'ETH']) await ck((async () => { if (fs.existsSync(F(`dv-${c}.done`))) return; const o = []; for (let t = W0; t < W1 + D; t += 900 * 36e5) { const a = await json(`https://www.deribit.com/api/v2/public/get_volatility_index_data?currency=${c}&resolution=3600&start_timestamp=${t}&end_timestamp=${t + 900 * 36e5 - 1}`); for (const x of ((a || {}).result || {}).data || []) o.push(JSON.stringify([x[0], x[4]])); await sleep(250); } fs.writeFileSync(F(`dv-${c}.jsonl`), o.join('\n') + '\n'); fs.writeFileSync(F(`dv-${c}.done`), '1'); console.log('архів dvol', c, o.length); })());
fs.writeFileSync(F('sh-ALL.done'), String(Date.now()));
// 7) усі інші контракти USDT, у т.ч. зняті з торгів (доказ нейтрального портфеля): zk- = [t,o,h,l,c,обсяг $,купівлі $] 1h; zf- = [t, фандинг]; zm- = [доба, середнє лонг/шорт рахунків, OI наприкінці]
if (!fs.existsSync(F('zk-ALL.done'))) {
  const seen = new Set(LIST.concat(X).map(c => c + 'USDT')), all = []; let mk = '', ok = true;
  for (;;) { let x = null; for (let k = 0; k < 5 && !x; k++) { try { const r = await fetch(`https://s3-ap-northeast-1.amazonaws.com/data.binance.vision?delimiter=/&prefix=data/futures/um/monthly/klines/&marker=${encodeURIComponent(mk)}`, { signal: AbortSignal.timeout(30e3) }); if (r.ok) x = await r.text(); } catch {} if (!x) await sleep(3000); } if (!x) { ok = false; break; } const p = [...x.matchAll(/<Prefix>data\/futures\/um\/monthly\/klines\/([^/<]+)\/<\/Prefix>/g)].map(m => m[1]); all.push(...p); if (!/<IsTruncated>true/.test(x) || !p.length) break; mk = `data/futures/um/monthly/klines/${p[p.length - 1]}/`; }
  const ei = await json('https://fapi.binance.com/fapi/v1/exchangeInfo'), live = new Map(((ei || {}).symbols || []).map(s => [s.symbol, s]));
  const L = [...new Set(all)].filter(s => /^[A-Z0-9]+USDT$/.test(s) && !seen.has(s) && !(live.get(s) && live.get(s).underlyingType && live.get(s).underlyingType !== 'COIN')), isLive = s => live.get(s) && live.get(s).status === 'TRADING'; L.sort((a, b) => (isLive(a) ? 1 : 0) - (isLive(b) ? 1 : 0));
  fs.writeFileSync(F('zk-LIST.jsonl'), L.map(s => JSON.stringify([s, isLive(s) ? 1 : 0])).join('\n') + '\n'); fs.writeFileSync(F('zk-LIST.done'), '1'); console.log('архів: інших контрактів', L.length, 'знятих', L.filter(s => !isLive(s)).length, ok);
  for (const s of L) await ck((async () => {
    if (fs.existsSync(F(`zm-${s}.done`))) return; let bad = 0; const parts = await Promise.all(months.slice(1).map(async m => { if (m === '2026-12') { const a = await Promise.all(Array.from({ length: 22 }, (_, i) => zip(`${H}/daily/klines/${s}/1h/${s}-1h-2026-12-${String(i + 1).padStart(2, '0')}.zip`))); return a.flatMap(z => z ? kl(z) : (z === undefined && bad++, [])); } const z = await zip(`${H}/monthly/klines/${s}/1h/${s}-1h-${m}.zip`); if (z === undefined) bad++; return z ? kl(z) : []; })), k = parts.flat();
    if (k.length < 24 * 45) { if (!bad) { fs.writeFileSync(F(`zm-${s}.done`), '0'); } return; }
    const fz = (await Promise.all(months.slice(1).map(async m => { const z = await zip(`${H}/monthly/fundingRate/${s}/${s}-fundingRate-${m}.zip`); if (z === undefined) bad++; return z ? z.split('\n').map(l => l.split(',')).filter(a => +a[0] > 1e12).map(a => JSON.stringify([+a[0], +a[a.length - 1]])) : []; }))).flat();
    const t0 = JSON.parse(k[0])[0], t1 = JSON.parse(k[k.length - 1])[0], days = [], o = []; for (let t = t0 - t0 % D; t <= t1; t += D) days.push(t);
    await pool(days, 48, async t => { const z = await zip(`${H}/daily/metrics/${s}/${s}-metrics-${iso(t).slice(0, 10)}.zip`); if (z == null) { if (z === undefined) bad++; return; } try { const r = parseMetrics(z).filter(x => x[5] > 0); if (r.length) o.push([t, +(r.reduce((a, x) => a + x[5], 0) / r.length).toFixed(5), r[r.length - 1][1]]); } catch { bad++; } });
    o.sort((a, b) => a[0] - b[0]); fs.writeFileSync(F(`zk-${s}.jsonl`), k.join('\n') + '\n'); fs.writeFileSync(F(`zf-${s}.jsonl`), fz.join('\n') + '\n'); fs.writeFileSync(F(`zm-${s}.jsonl`), o.map(x => JSON.stringify(x)).join('\n') + '\n');
    if (bad < 5) for (const p of ['zk', 'zf', 'zm']) fs.writeFileSync(F(`${p}-${s}.done`), '1'); console.log('архів інші', s, k.length, fz.length, o.length, 'помилок', bad);
  })());
  fs.writeFileSync(F('zk-ALL.done'), String(Date.now()));
}
// 8) ті самі контракти: лонг/шорт рахунків щогодини (:55) — точна перевірка «Натовпу»: zh- = [початок години, лонг/шорт]
if (!fs.existsSync(F('zh-ALL.done'))) {
  for (const s of fs.readFileSync(F('zk-LIST.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l)[0])) await ck((async () => {
    if (fs.existsSync(F(`zh-${s}.done`)) || !fs.existsSync(F(`zm-${s}.jsonl`))) return; let bad = 0; const days = fs.readFileSync(F(`zm-${s}.jsonl`), 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)[0]), o = [];
    await pool(days, 48, async t => { const z = await zip(`${H}/daily/metrics/${s}/${s}-metrics-${iso(t).slice(0, 10)}.zip`); if (z == null) { if (z === undefined) bad++; return; } try { const m = new Map(); for (const x of parseMetrics(z)) if (x[5] > 0) m.set(x[0] - x[0] % 36e5, x[5]); for (const [h, v] of m) o.push([h, +(+v).toFixed(4)]); } catch { bad++; } });
    o.sort((a, b) => a[0] - b[0]); fs.writeFileSync(F(`zh-${s}.jsonl`), o.map(x => JSON.stringify(x)).join('\n') + '\n'); if (bad < 5) fs.writeFileSync(F(`zh-${s}.done`), '1'); })());
  fs.writeFileSync(F('zh-ALL.done'), String(Date.now()));
}
console.log('архів: готово');
