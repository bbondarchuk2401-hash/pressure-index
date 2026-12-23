// Рік OI, лонг/шорт і фандингу для перебору входів (23.12.2026, Богдан: «Пробуй»). Один раз, далі пропускає готові монети.
// Джерело: статичний архів data.binance.vision (daily/metrics, 5m) — ваги API не витрачає; фандинг — fapi fundingRate (2 запити на монету).
// mx-МОНЕТА.jsonl: [t, OI у монетах, OI $, топ-трейдери рахунки L/S, топ-трейдери позиції L/S, усі рахунки L/S, taker купівлі/продажі]; fr-МОНЕТА.jsonl: [t, ставка].
import zlib from 'node:zlib';
export function unzip1(buf) { // перший файл архіву (через центральний каталог)
  let e = buf.length - 22; while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--; if (e < 0) throw new Error('не zip');
  const cd = buf.readUInt32LE(e + 16), m = buf.readUInt16LE(cd + 10), cs = buf.readUInt32LE(cd + 20), lo = buf.readUInt32LE(cd + 42), st = lo + 30 + buf.readUInt16LE(lo + 26) + buf.readUInt16LE(lo + 28), d = buf.subarray(st, st + cs);
  return (m === 0 ? d : zlib.inflateRawSync(d)).toString('utf8');
}
export function parseMetrics(csv) {
  const L = csv.trim().split(/\r?\n/), H = L[0].split(','), I = ['create_time', 'sum_open_interest', 'sum_open_interest_value', 'count_toptrader_long_short_ratio', 'sum_toptrader_long_short_ratio', 'count_long_short_ratio', 'sum_taker_long_short_vol_ratio'].map(k => H.indexOf(k));
  if (I[0] < 0 || I[1] < 0) throw new Error('інші колонки: ' + L[0].slice(0, 80));
  return L.slice(1).map(l => { const a = l.replace(/"/g, '').split(','); return [Math.round(Date.parse(a[I[0]].replace(' ', 'T') + 'Z') / 3e5) * 3e5, ...I.slice(1).map(i => (i < 0 || a[i] === '' || !isFinite(+a[i]) ? null : +a[i]))]; }).filter(r => r[0] > 0);
}
export function startMetricsBf({ LIST, F, log, J, sleep, fs }) {
  const A = Date.UTC(2025, 11, 17), B = Date.UTC(2026, 11, 22);
  (async () => {
    await sleep(150e3);
    for (const c of LIST) {
      if (fs.existsSync(F(`mx-${c}.done`))) continue;
      try {
        const days = []; for (let t = A; t <= B; t += 864e5) days.push(new Date(t).toISOString().slice(0, 10));
        const m = new Map(); let miss = 0, err = '';
        const one = async d => { for (let k = 0; k < 4; k++) { try { const r = await fetch(`https://data.binance.vision/data/futures/um/daily/metrics/${c}USDT/${c}USDT-metrics-${d}.zip`, { signal: AbortSignal.timeout(30e3) }); if (r.status === 404) { miss++; return; } if (!r.ok) throw new Error('HTTP ' + r.status); for (const x of parseMetrics(unzip1(Buffer.from(await r.arrayBuffer())))) m.set(x[0], x); return; } catch (e) { err = e.message; await sleep(2000 * (k + 1)); } } miss++; };
        const q = days.slice(); await Promise.all([1, 2, 3].map(async () => { while (q.length) await one(q.shift()); }));
        const fr = new Map(); for (let t = A, k = 0; k < 6; k++) { const a = await J(`https://fapi.binance.com/fapi/v1/fundingRate?symbol=${c}USDT&startTime=${t}&limit=1000`); for (const x of a || []) fr.set(+x.fundingTime, +x.fundingRate); if (!a || a.length < 1000) break; t = +a[a.length - 1].fundingTime + 1; await sleep(1500); }
        const s = x => [...x].sort((a, b) => a[0] - b[0]);
        fs.writeFileSync(F(`mx-${c}.jsonl`), s(m.values()).map(x => JSON.stringify(x)).join('\n') + '\n'); fs.writeFileSync(F(`fr-${c}.jsonl`), s(fr.entries()).map(x => JSON.stringify(x)).join('\n') + '\n');
        if (m.size > 1000) fs.writeFileSync(F(`mx-${c}.done`), String(m.size)); log('рік OI:', c, m.size, 'рядків, днів без файлу', miss, 'фандинг', fr.size, err);
      } catch (e) { log('рік OI', c, e.message); }
      await sleep(1000);
    }
    log('рік OI: готово');
  })();
}
