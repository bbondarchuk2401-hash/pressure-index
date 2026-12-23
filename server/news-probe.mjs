// Тимчасово (23.12.2026): які джерела новин і макроданих доступні із сервера. Результат — /news-probe. Після вибору джерел — прибрати.
import zlib from 'node:zlib';
export async function probe(writeJ, F) {
  const d = new Date().toISOString().slice(0, 10), UA = { 'User-Agent': 'Mozilla/5.0 (compatible; pressure-index/1.0)', Accept: '*/*' }, out = {};
  const N = x => `https://api.nasdaq.com/api/calendar/economicevents?date=${x}`, q = encodeURIComponent('Fed keeps rates unchanged, Bitcoin slips below $58,000 as ETF outflows continue');
  const U = { n0: N(d), n1: N('2023-06-13'), n2: N('2024-09-18'), n3: N('2025-01-10'), n4: N('2026-12-30'), n5: N('2026-12-10'), n6: N('2026-12-09'), n7: N('2026-12-04'), ffn: 'https://nfs.faireconomy.media/ff_calendar_nextweek.json',
    es: 'https://query1.finance.yahoo.com/v8/finance/chart/ES=F?interval=5m&range=1d', dx: 'https://query1.finance.yahoo.com/v8/finance/chart/DX-Y.NYB?interval=5m&range=1d', tr: `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=uk&dt=t&q=${q}`, mm: `https://api.mymemory.translated.net/get?langpair=en|uk&q=${q}`,
    ct: 'https://cointelegraph.com/rss', ut: 'https://u.today/rss', tb: 'https://www.theblock.co/rss.xml', bl: 'https://www.binance.com/bapi/composite/v1/public/cms/article/list/query?type=1&pageNo=1&pageSize=10&catalogId=48', bd: 'https://www.binance.com/bapi/composite/v1/public/cms/article/list/query?type=1&pageNo=1&pageSize=10&catalogId=161', bn: 'https://www.binance.com/bapi/composite/v1/public/cms/article/list/query?type=1&pageNo=1&pageSize=10&catalogId=49' };
  for (const [k, u] of Object.entries(U)) { const t = Date.now(); try { const r = await fetch(u, { headers: UA, signal: AbortSignal.timeout(15e3) }), s = await r.text(); let cut = s.slice(0, 700);
      if (k === 'ff') cut = JSON.stringify(JSON.parse(s).filter(x => x.country === 'USD').slice(-22)); if (/^n\d/.test(k)) cut = (JSON.parse(s).data.rows || []).filter(x => x.country === 'United States').map(x => [x.gmt, x.eventName, x.actual, x.consensus, x.previous].join('|')).join('; ');
      if (/^b[ldn]$/.test(k)) cut = JSON.stringify(JSON.parse(s).data.catalogs[0].articles.map(x => [x.title, x.releaseDate])); if (/^(ct|ut|tb)$/.test(k)) cut = (s.match(/<title>[\s\S]*?<\/title>/g) || []).slice(0, 32).join(' ');
      const it = -1; if (it > 0) cut = s.slice(it, it + 900); out[k] = { st: r.status, ms: Date.now() - t, len: s.length, items: (s.match(/<item[ >]/g) || []).length, cut }; } catch (e) { out[k] = { err: e.message + ' ' + (e.cause?.code || '') }; } }
  writeJ(F('news-probe.json'), { t: Date.now(), out });
}
