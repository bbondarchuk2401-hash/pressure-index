// Півроку історії для бектесту «розворот після руху» (15.12.2026, рішення Богдана).
// Один раз: по кожній монеті 5m свічки Binance спот і ф'ючерсів за 180 днів з обсягом агресивних купівель (taker buy),
// і OI ф'ючерсів 5m за доступні Binance 30 днів. Файл на монету: bf6-МОНЕТА.jsonl, рядок = свічка:
// [t, so,sh,sl,sc,sv$,sb$ | null…, po,ph,pl,pc,pv$,pb$ | null…, oi$ | null]. Готова монета — bf6-МОНЕТА.done.
// Повільно (≈1 запит/с, після 429/418 — пауза з J()), щоб не зачепити ліміти Binance. Можна перезапускати: готові пропускає.
export function startBackfill({ LIST, F, log, J, sleep, fs }) {
  const DAYS = 180, STEP = 1000 * 5 * 60e3;
  async function series(url) {
    const end = Date.now(), m = new Map();
    for (let t = end - DAYS * 864e5; t < end; t += STEP) {
      let a = null;
      for (let k = 0; k < 8 && !a; k++) { try { a = await J(`${url}&startTime=${t}&limit=1000`); } catch (e) { if (/нема|HTTP 400/.test(e.message)) return m; await sleep(30e3); } }
      for (const x of a || []) m.set(x[0], [+x[1], +x[2], +x[3], +x[4], Math.round(+x[7]), Math.round(+x[10])]);
      await sleep(1100);
    }
    return m;
  }
  async function oiSeries(c) {
    const m = new Map(), end = Date.now();
    for (let t = end - 29.5 * 864e5; t < end; t += 500 * 5 * 60e3) {
      try { const a = await J(`https://fapi.binance.com/futures/data/openInterestHist?symbol=${c}USDT&period=5m&startTime=${t}&limit=500`); for (const x of a || []) m.set(+x.timestamp, Math.round(+x.sumOpenInterestValue)); } catch {}
      await sleep(1100);
    }
    return m;
  }
  (async () => {
    await sleep(120e3);
    for (const c of LIST) {
      if (fs.existsSync(F(`bf6-${c}.done`))) continue;
      try {
        const S = await series(`https://api.binance.com/api/v3/klines?symbol=${c}USDT&interval=5m`);
        const P = await series(`https://fapi.binance.com/fapi/v1/klines?symbol=${c}USDT&interval=5m`);
        const O = await oiSeries(c);
        const ts = [...new Set([...S.keys(), ...P.keys()])].sort((a, b) => a - b).slice(0, -1);
        fs.writeFileSync(F(`bf6-${c}.jsonl`), ts.map(t => JSON.stringify([t, ...(S.get(t) || [null, null, null, null, null, null]), ...(P.get(t) || [null, null, null, null, null, null]), O.get(t + 3e5) ?? O.get(t) ?? null])).join('\n') + '\n');
        fs.writeFileSync(F(`bf6-${c}.done`), String(ts.length));
        log('півроку історії:', c, ts.length, 'свічок (спот', S.size, ', перп', P.size, ', OI', O.size, ')');
      } catch (e) { log('півроку історії', c, e.message); }
    }
    log('півроку історії: готово');
    // 22.12.2026: ще пів року старішої історії (18.12.2025 – 18.06.2026) — для перевірки ідей на даних, яких пошук не бачив («щільна зона» на них провалилась: PF 0,69).
    const A0 = Date.UTC(2025, 11, 18), A1 = Date.UTC(2026, 5, 18, 16);
    const old = async url => { const m = new Map(); for (let t = A0; t < A1; t += STEP) { let a = null; for (let k = 0; k < 8 && !a; k++) { try { a = await J(`${url}&startTime=${t}&endTime=${Math.min(A1, t + STEP) - 1}&limit=1000`); } catch (e) { if (/нема|HTTP 400/.test(e.message)) return m; await sleep(30e3); } } for (const x of a || []) m.set(x[0], [+x[1], +x[2], +x[3], +x[4], Math.round(+x[7]), Math.round(+x[10])]); await sleep(1100); } return m; };
    for (const c of LIST) {
      if (fs.existsSync(F(`bf7-${c}.done`))) continue;
      try {
        const S = await old(`https://api.binance.com/api/v3/klines?symbol=${c}USDT&interval=5m`), P = await old(`https://fapi.binance.com/fapi/v1/klines?symbol=${c}USDT&interval=5m`);
        const ts = [...new Set([...S.keys(), ...P.keys()])].sort((a, b) => a - b), Z = [null, null, null, null, null, null];
        fs.writeFileSync(F(`bf7-${c}.jsonl`), ts.map(t => JSON.stringify([t, ...(S.get(t) || Z), ...(P.get(t) || Z), null])).join('\n') + '\n');
        fs.writeFileSync(F(`bf7-${c}.done`), String(ts.length)); log('старіша історія:', c, ts.length);
      } catch (e) { log('старіша історія', c, e.message); }
    }
    log('старіша історія: готово');
  })();
}
