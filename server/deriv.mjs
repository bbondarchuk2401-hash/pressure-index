// Фандинг, OI і лонг/шорт у історію (17.12.2026, перевірка «великого збору»: раніше читалось лише наживо, для бектесту не лишалось).
// Файл на день UTC: deriv-YYYY-MM-DD.jsonl, рядки-масиви:
//   щохвилини (3 загальні запити на всі монети):
//     [t, 'm', монета, фандинг Binance, mark Binance, index Binance, фандинг Bybit, OI Bybit $, OI OKX $]
//   раз на 5 хв (біржі самі оновлюють ці дані раз на 5 хв; 4 запити на монету, ≈1 запит/с):
//     [t, 'r', монета, частка лонг-рахунків Binance, частка лонг-позицій топ-трейдерів Binance, частка покупців Bybit, фандинг OKX]
// Частки — 0…1. null — біржа не віддала / монети там немає. OI Binance 5m уже пишеться у flow-*.jsonl. Зберігаємо 60 днів.
export function startDeriv({ LIST, F, log, J, sleep, fs, onMin }) {
  const st = { m: 0, r: 0, err: {}, lastM: 0, lastR: 0 };
  const day = t => new Date(t).toISOString().slice(0, 10);
  const n = x => (x == null || x === '' || !isFinite(+x) ? null : +x);
  const bad = (k, e) => { st.err[k] = (e && e.message || String(e)).slice(0, 80) + ' @' + new Date().toISOString().slice(11, 16); };
  const write = rows => { if (!rows.length) return; try { fs.appendFileSync(F(`deriv-${day(rows[0][0])}.jsonl`), rows.map(r => JSON.stringify(r)).join('\n') + '\n'); } catch (e) { bad('запис', e); } };

  async function minute() {
    const t = Math.floor(Date.now() / 60e3) * 60e3;
    const [b, y, o] = await Promise.all([
      J('https://fapi.binance.com/fapi/v1/premiumIndex').catch(e => (bad('Binance фандинг', e), null)),
      J('https://api.bybit.com/v5/market/tickers?category=linear').catch(e => (bad('Bybit тікери', e), null)),
      J('https://www.okx.com/api/v5/public/open-interest?instType=SWAP').catch(e => (bad('OKX OI', e), null)),
    ]);
    const B = new Map((b || []).map(x => [x.symbol, x])), Y = new Map(((y && y.result && y.result.list) || []).map(x => [x.symbol, x])), O = new Map(((o && o.data) || []).map(x => [x.instId, x]));
    const rows = [];
    for (const c of LIST) {
      const bx = B.get(c + 'USDT'), yx = Y.get(c + 'USDT'), ox = O.get(c + '-USDT-SWAP');
      if (!bx && !yx && !ox) continue;
      rows.push([t, 'm', c, bx ? n(bx.lastFundingRate) : null, bx ? n(bx.markPrice) : null, bx ? n(bx.indexPrice) : null,
        yx ? n(yx.fundingRate) : null, yx ? (n(yx.openInterestValue) != null ? Math.round(+yx.openInterestValue) : null) : null,
        ox ? (n(ox.oiUsd) != null ? Math.round(+ox.oiUsd) : null) : null]);
    }
    write(rows); try { onMin && onMin(rows); } catch (e) { bad('onMin', e); } st.m += rows.length; st.lastM = Date.now();
  }

  async function five() {
    const t = Math.floor(Date.now() / 300e3) * 300e3, rows = [];
    for (const c of LIST) {
      const s = c + 'USDT';
      const g = async (k, u, f) => { try { return f(await J(u)); } catch (e) { bad(k, e); return null; } };
      const acc = await g('Binance лонг/шорт', `https://fapi.binance.com/futures/data/globalLongShortAccountRatio?symbol=${s}&period=5m&limit=1`, a => (a && a[0] ? n(a[0].longAccount) : null)); await sleep(800);
      const top = await g('Binance топ-трейдери', `https://fapi.binance.com/futures/data/topLongShortPositionRatio?symbol=${s}&period=5m&limit=1`, a => (a && a[0] ? n(a[0].longAccount) : null)); await sleep(800);
      const yb = await g('Bybit лонг/шорт', `https://api.bybit.com/v5/market/account-ratio?category=linear&symbol=${s}&period=5min&limit=1`, j => (j && j.result && j.result.list && j.result.list[0] ? n(j.result.list[0].buyRatio) : null)); await sleep(300);
      const of = await g('OKX фандинг', `https://www.okx.com/api/v5/public/funding-rate?instId=${c}-USDT-SWAP`, j => (j && j.data && j.data[0] ? n(j.data[0].fundingRate) : null)); await sleep(300);
      rows.push([t, 'r', c, acc, top, yb, of]);
    }
    write(rows); st.r += rows.length; st.lastR = Date.now();
  }

  (async () => { await sleep(60e3); for (;;) { const t0 = Date.now(); try { await minute(); } catch (e) { bad('хвилина', e); } await sleep(Math.max(5e3, 60e3 - (Date.now() - t0))); } })();
  (async () => {
    await sleep(75e3);
    for (;;) {
      const t0 = Date.now();
      try { await five(); } catch (e) { bad('5 хв', e); }
      try { for (const f of fs.readdirSync(F('.').replace(/\/\.$/, ''))) { const m = f.match(/^deriv-(\d{4}-\d\d-\d\d)\.jsonl$/); if (m && Date.now() - Date.parse(m[1]) > 180 * 864e5) fs.unlinkSync(F(f)); } } catch {}
      await sleep(Math.max(10e3, 300e3 - (Date.now() - t0)));
    }
  })();
  return { status: () => ({ rowsMin: st.m, rows5: st.r, lastM: st.lastM, lastR: st.lastR, err: st.err }) };
}
