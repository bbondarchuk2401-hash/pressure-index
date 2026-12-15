// Збір «що відбувається перед рухом» (15.12.2026, Богдан: «муви не формуються за секунду — треба знайти, чому, коли і як»).
// Раз на 5 хв по кожній монеті: свічки 5m спот і ф'ючерсів Binance з обсягом агресивних купівель (taker buy),
// відкритий інтерес ф'ючерсів. Файл на день UTC: flow-YYYY-MM-DD.jsonl, рядок = одна монета, одна закрита 5m-свічка:
// { t, c, s:[o,h,l,c,обсяг $,купівлі $] | null, p:[…] | null, oi:$ | null }.
// При першому старті — дозавантаження з 12.12 (свічки 5m 1000 шт., OI 5m за наявні ~41 год) у flow-bf.jsonl.
export function startFlow({ LIST, F, log, J, sleep, fs }) {
  const last = {}; // c -> час останньої записаної свічки
  const k5 = a => [+a[1], +a[2], +a[3], +a[4], Math.round(+a[7]), Math.round(+a[10])];
  const day = t => new Date(t).toISOString().slice(0, 10);
  const spotK = (c, n) => J(`https://api.binance.com/api/v3/klines?symbol=${c}USDT&interval=5m&limit=${n}`).catch(() => null);
  const perpK = (c, n) => J(`https://fapi.binance.com/fapi/v1/klines?symbol=${c}USDT&interval=5m&limit=${n}`).catch(() => null);

  async function backfill() {
    if (fs.existsSync(F('flow-bf.jsonl'))) return;
    const out = [];
    for (const c of LIST) {
      try {
        const [s, p, oi] = await Promise.all([spotK(c, 1000), perpK(c, 1000),
          J(`https://fapi.binance.com/futures/data/openInterestHist?symbol=${c}USDT&period=5m&limit=500`).catch(() => null)]);
        const S = new Map((s || []).map(a => [a[0], k5(a)])), P = new Map((p || []).map(a => [a[0], k5(a)]));
        const O = new Map((oi || []).map(x => [x.timestamp, Math.round(+x.sumOpenInterestValue)]));
        const ts = [...new Set([...S.keys(), ...P.keys()])].sort((a, b) => a - b).slice(0, -1); // остання ще не закрита
        for (const t of ts) out.push(JSON.stringify({ t, c, s: S.get(t) || null, p: P.get(t) || null, oi: O.get(t + 3e5) ?? O.get(t) ?? null }));
        if (ts.length) last[c] = ts[ts.length - 1];
      } catch (e) { log('flow bf', c, e.message); }
      await sleep(1500);
    }
    fs.writeFileSync(F('flow-bf.jsonl'), out.join('\n') + '\n');
    log('потік: дозавантажено', out.length, 'рядків');
  }

  async function tick() {
    for (const c of LIST) {
      try {
        const [s, p, oi] = await Promise.all([spotK(c, 4), perpK(c, 4), J(`https://fapi.binance.com/fapi/v1/openInterest?symbol=${c}USDT`).catch(() => null)]);
        const S = new Map((s || []).map(a => [a[0], k5(a)])), P = new Map((p || []).map(a => [a[0], k5(a)]));
        const ts = [...new Set([...S.keys(), ...P.keys()])].sort((a, b) => a - b).slice(0, -1);
        const ref = (p && p.length && +p[p.length - 1][4]) || 0, oiV = oi && ref ? Math.round(+oi.openInterest * ref) : null;
        const lines = [];
        for (const t of ts) if (!(last[c] >= t)) { lines.push(JSON.stringify({ t, c, s: S.get(t) || null, p: P.get(t) || null, oi: t === ts[ts.length - 1] ? oiV : null })); last[c] = t; }
        if (lines.length) fs.appendFileSync(F(`flow-${day(ts[ts.length - 1])}.jsonl`), lines.join('\n') + '\n');
      } catch (e) { log('flow', c, e.message); }
      await sleep(600);
    }
  }

  (async () => {
    await sleep(45e3);
    try { await backfill(); } catch (e) { log('flow bf', e.message); }
    for (;;) {
      const t0 = Date.now();
      await tick();
      try { for (const f of fs.readdirSync(F('.').replace(/\/\.$/, ''))) { const m = f.match(/^flow-(\d{4}-\d\d-\d\d)\.jsonl$/); if (m && Date.now() - Date.parse(m[1]) > 60 * 864e5) fs.unlinkSync(F(f)); } } catch {}
      await sleep(Math.max(30e3, 5 * 60e3 - (Date.now() - t0)));
    }
  })();
}
