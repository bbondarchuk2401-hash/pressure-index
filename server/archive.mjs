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
// 5) ф'ючерси з OI 09.2020 – 12.2022: незалежний час для правил на відкритому інтересі (kd-/md-)
const V0 = Date.UTC(2020, 8, 1), V1 = Date.UTC(2022, 11, 31);
await pool(LIST.concat(X), 4, c => ck(klines(c, V0, V1, 'OI 2020–22', 'kd'))); for (const c of LIST.concat(X)) await ck(metrics(c, V1, 'kd', 'md'));
fs.writeFileSync(F('kd-ALL.done'), String(Date.now())); console.log('архів: готово');
