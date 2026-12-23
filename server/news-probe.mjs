// Тимчасово (23.12.2026): які джерела новин і макроданих доступні із сервера. Результат — /news-probe. Після вибору джерел — прибрати.
import zlib from 'node:zlib';
export async function probe(writeJ, F) {
  const d = new Date().toISOString().slice(0, 10), UA = { 'User-Agent': 'Mozilla/5.0 (compatible; pressure-index/1.0)', Accept: '*/*' }, out = {};
  const U = { ff: 'https://nfs.faireconomy.media/ff_calendar_thisweek.json', nasdaq: `https://api.nasdaq.com/api/calendar/economicevents?date=${d}`,
    fred: 'https://fred.stlouisfed.org/graph/fredgraph.csv?id=PCEPILFE&cosd=2026-06-01', fed: 'https://www.federalreserve.gov/feeds/press_all.xml', bea: 'https://apps.bea.gov/rss/rss.xml', bls: 'https://www.bls.gov/feed/bls_latest.rss',
    blsapi: 'https://api.bls.gov/publicAPI/v2/timeseries/data/CUSR0000SA0', coindesk: 'https://www.coindesk.com/arc/outboundfeeds/rss/', cointelegraph: 'https://cointelegraph.com/rss', decrypt: 'https://decrypt.co/feed', theblock: 'https://www.theblock.co/rss.xml',
    blockworks: 'https://blockworks.co/feed', dlnews: 'https://www.dlnews.com/arc/outboundfeeds/rss/', bitcoinmag: 'https://bitcoinmagazine.com/feed', cryptoslate: 'https://cryptoslate.com/feed/', newsbtc: 'https://www.newsbtc.com/feed/', utoday: 'https://u.today/rss',
    binance: 'https://www.binance.com/bapi/composite/v1/public/cms/article/list/query?type=1&pageNo=1&pageSize=10&catalogId=48', binanceDel: 'https://www.binance.com/bapi/composite/v1/public/cms/article/list/query?type=1&pageNo=1&pageSize=10&catalogId=161', okx: 'https://www.okx.com/api/v5/support/announcements',
    bybit: 'https://api.bybit.com/v5/announcements/index?locale=en-US&limit=5', gnews: 'https://news.google.com/rss/search?q=%22Chainlink%22+LINK+crypto+when:1d&hl=en-US&gl=US&ceid=US:en', cc: 'https://min-api.cryptocompare.com/data/v2/news/?lang=EN', cdata: 'https://data-api.coindesk.com/news/v1/article/list?lang=EN&limit=5',
    llama: 'https://api.llama.fi/emissions', llama2: 'https://defillama-datasets.llama.fi/emissions/ondo', sec: 'https://www.sec.gov/news/pressreleases.rss' };
  for (const [k, u] of Object.entries(U)) { const t = Date.now(); try { const r = await fetch(u, { headers: UA, signal: AbortSignal.timeout(15e3) }), s = await r.text(); let cut = s.slice(0, 700);
      if (k === 'ff') cut = JSON.stringify(JSON.parse(s).filter(x => x.country === 'USD').slice(-22)); if (k === 'nasdaq') cut = JSON.stringify((JSON.parse(s).data.rows || []).filter(x => /United/.test(x.country))).slice(0, 6000);
      const it = s.indexOf('<item'); if (it > 0) cut = s.slice(it, it + 900); out[k] = { st: r.status, ms: Date.now() - t, len: s.length, items: (s.match(/<item[ >]/g) || []).length, cut }; } catch (e) { out[k] = { err: e.message + ' ' + (e.cause?.code || '') }; } }
  writeJ(F('news-probe.json'), { t: Date.now(), out });
}
