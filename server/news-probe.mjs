// Одноразово (23.12.2026): історія звітів США з Nasdaq, 01.2023 → сьогодні+1, для виміру реакції крипти. macro-hist.jsonl: [дата запиту, рядки[час, назва, факт, прогноз, попереднє]]
import fs from 'node:fs';
export async function probe(writeJ, F) {
  const H = F('macro-hist.jsonl'), have = new Set((fs.existsSync(H) ? fs.readFileSync(H, 'utf8') : '').split('\n').filter(Boolean).map(l => JSON.parse(l)[0])), days = [];
  for (let t = Date.UTC(2023, 0, 3); t <= Date.now() + 2 * 864e5; t += 864e5) { const d = new Date(t).toISOString().slice(0, 10); if (!have.has(d)) days.push(d); }
  days.reverse(); let bad = 0;
  await Promise.all([0, 1, 2].map(async () => { while (days.length) { const d = days.shift(); try { const r = await fetch(`https://api.nasdaq.com/api/calendar/economicevents?date=${d}`, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; pressure-index/1.0)', Accept: 'application/json' }, signal: AbortSignal.timeout(25e3) }), j = await r.json();
      fs.appendFileSync(H, JSON.stringify([d, ((j.data || {}).rows || []).filter(x => x.country === 'United States').map(x => [x.gmt, x.eventName, x.actual, x.consensus, x.previous])]) + '\n'); } catch (e) { bad++; } await new Promise(r => setTimeout(r, 250)); } }));
  writeJ(F('news-probe.json'), { t: Date.now(), done: 1, bad });
}
