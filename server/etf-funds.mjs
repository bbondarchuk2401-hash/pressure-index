// Потоки спотових ETF по фондах — з 29.12.2026 прямо з Farside Investors (першоджерело, з якого брав і DefiLlama).
// Чому змінено: DefiLlama перевів /etfs/* на платний план (etfs.llama.fi → 404 з 29.12.2026 ≈ 08:00 Київ). Заодно виправлено дні:
// старий запис etf-funds.json брав день із aum_as_of, а потік там уже був наступного торгового дня (зсув на 1 день у більшості фондів, крім Grayscale).
// Раз на годину: коротка таблиця (≈ 12 останніх днів) по кожній монеті; раз на добу й при порожній історії — сторінка «all data», якщо коротка на неї посилається.
// Якщо Farside не відповідає або відмовляє — лишаються останні дані й текст помилки, обходів немає.
export const ETF_SRC = [
  ['bitcoin', 'https://farside.co.uk/btc/'], ['ethereum', 'https://farside.co.uk/eth/'],
  ['solana', 'https://farside.co.uk/sol/'], ['hyperliquid', 'https://farside.co.uk/hyp/'],
];
const ISS = { IBIT: 'BlackRock', FBTC: 'Fidelity', BITB: 'Bitwise', ARKB: 'Ark / 21Shares', TBIT: 'Ark / 21Shares', BTCO: 'Invesco', EZBC: 'Franklin', BRRR: 'Valkyrie', HODL: 'VanEck', BTCW: 'WisdomTree', MSBT: 'Morgan Stanley', GBTC: 'Grayscale', BTC: 'Grayscale Mini',
  ETHA: 'BlackRock', ETHB: 'BlackRock (стейкінг)', FETH: 'Fidelity', ETHW: 'Bitwise', TETH: '21Shares', ETHV: 'VanEck', QETH: 'Invesco', EZET: 'Franklin', MSSE: 'Morgan Stanley', ETHE: 'Grayscale', ETH: 'Grayscale Mini',
  BSOL: 'Bitwise', VSOL: 'VanEck', FSOL: 'Fidelity', TSOL: '21Shares', SOEZ: 'Franklin', MSOL: 'Morgan Stanley', GSOL: 'Grayscale', BHYP: 'Bitwise', THYP: '21Shares', HYPG: 'Grayscale' };
const MON = { Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06', Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12' };
const txt = h => h.replace(/<[^>]*>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').replace(/&#8211;|&ndash;|&#8212;|&minus;|[–—−]/g, '-').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const num = s => { const neg = /^\(.*\)$/.test(s), x = s.replace(/[(),\s*$]/g, ''); if (!/^-?\d+(\.\d+)?$/.test(x)) return null; return neg ? -x : +x; }; // «-» = фонд ще не звітував

// HTML → { tick:[…], fee:{T:'0.25%'}, days:{ 'YYYY-MM-DD': { t: сума $, f:{T: $|null} } }, bad: к-сть рядків, де сума по фондах ≠ Total, all: адреса «all data» }
export function parseFarside(html) {
  const rows = [...html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map(r => [...r[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(c => txt(c[1])));
  let tick = null; const fee = {}, days = {}; let bad = 0;
  for (const c of rows) {
    const m = /^(\d{1,2}) ([A-Z][a-z]{2}) (\d{4})$/.exec(c[0] || '');
    if (!m) {
      const mid = c.slice(1, -1); if (mid.length && mid.every(x => /^[A-Z]{3,5}$/.test(x)) && !Object.keys(days).length) tick = c;
      else if (tick && /^fee$/i.test(c[0] || '') && c.length === tick.length) for (let i = 1; i < c.length - 1; i++) fee[tick[i]] = c[i];
      continue;
    }
    if (!tick || !MON[m[2]] || c.length !== tick.length) { bad++; continue; }
    const f = {}; let s = 0, n = 0; for (let i = 1; i < c.length - 1; i++) { const v = num(c[i]); f[tick[i]] = v == null ? null : Math.round(v * 1e6); if (v != null) { s += v; n++; } }
    if (!n) continue; // свято або день без звітів
    const tot = num(c[c.length - 1]); if (tot == null || Math.abs(tot - s) > .06 * n + .06) { bad++; continue; } // округлення до 0,1 у кожному фонді
    days[`${m[3]}-${MON[m[2]]}-${m[1].padStart(2, '0')}`] = { t: Math.round(tot * 1e6), f };
  }
  const a = /href="([^"]*all-data\/?)"/i.exec(html);
  return { tick: tick ? tick.slice(1, -1) : [], fee, days, bad, all: a ? a[1] : null };
}

export function startEtfFunds({ F, log, readJ, writeJ, sleep, getText }) {
  const D = readJ(F('etf-farside.json'), { t: 0, a: {} }); // { t, a: { bitcoin: { t, tick, fee, days, all, allT, err } } }
  const get = getText || (async url => { const r = await fetch(url, { headers: { 'User-Agent': 'pressure-index/1.0', Accept: 'text/html' }, signal: AbortSignal.timeout(30e3) }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); });
  async function one(id, url) {
    const A = D.a[id] || (D.a[id] = { t: 0, tick: [], fee: {}, days: {}, all: null, allT: 0, err: null });
    try {
      const p = parseFarside(await get(url)); if (!Object.keys(p.days).length) throw new Error('таблиці не знайдено');
      if (p.all && Date.now() - A.allT > 864e5) { // повна історія
        try { await sleep(3e3); const q = parseFarside(await get(new URL(p.all, url).href)); if (Object.keys(q.days).length < 30) throw new Error('замало рядків'); Object.assign(A.days, q.days); A.allT = Date.now(); if (q.bad) log('ETF', id, 'історія: відкинуто рядків', q.bad); } catch (e) { log('ETF', id, 'повна історія:', e.message); }
      }
      Object.assign(A.days, p.days); A.tick = p.tick; A.fee = p.fee; A.bad = p.bad; A.t = D.t = Date.now(); A.err = null;
    } catch (e) { A.err = e.message; log('ETF', id, e.message); }
  }
  async function run() { for (const [id, url] of ETF_SRC) { await one(id, url); await sleep(3e3); } writeJ(F('etf-farside.json'), D); }
  (async () => { await sleep(20e3); for (;;) { await run(); await sleep(60 * 60e3); } })();
  // повні дні за зростанням + окремо неповний останній (є фонд, що звітував попереднього дня, а сьогодні ще «-»)
  function split(id) {
    const A = D.a[id]; if (!A) return null; const ks = Object.keys(A.days).sort(); let part = null; const l = ks[ks.length - 1], pr = ks[ks.length - 2];
    if (l && pr) { const f = A.days[l].f, g = A.days[pr].f, miss = Object.keys(g).filter(k => g[k] != null && f[k] == null).length; if (miss) { const n = Object.values(f).filter(v => v != null).length; part = { d: l, v: A.days[l].t, n, of: n + miss }; ks.pop(); } }
    return { A, ks, part };
  }
  const sum = (A, ds) => { const m = {}; for (const d of ds) for (const [t, v] of Object.entries(A.days[d].f)) if (v != null) { m[t] = m[t] || { t, i: ISS[t] || '', v: 0 }; m[t].v += v; } return Object.values(m).sort((a, b) => b.v - a.v); };
  return {
    // для вкладки «Фонди»
    page() {
      const a = {}; for (const [id] of ETF_SRC) { const s = split(id); if (!s || !s.ks.length) continue; const { A, ks, part } = s, last = ks[ks.length - 1], w = Object.fromEntries(sum(A, ks.slice(-5)).map(x => [x.t, x.v])), all = Object.fromEntries(sum(A, ks).map(x => [x.t, x.v]));
        a[id] = { t: A.t, err: A.err, part, last, full: ks.length > 60, s: ks.map(d => [d, A.days[d].t]), f: A.tick.map(t => ({ t, i: ISS[t] || '', fee: A.fee[t] || null, l: A.days[last].f[t] ?? null, w: w[t] ?? null, all: all[t] ?? null })) }; }
      return { ok: Object.keys(a).length > 0, t: D.t, now: Date.now(), src: 'Farside Investors', err: Object.fromEntries(Object.entries(D.a).filter(([, x]) => x.err).map(([k, x]) => [k, x.err])), a };
    },
    // для «хто тягне тиждень» на вкладці «Монета»
    get(asset) {
      const s = split(asset); if (!s) return { t: D.t, asset, nDays: 0, from: null, week: { days: [], funds: [] }, prevWeek: { days: [], funds: [] }, daily: [] };
      const { A, ks } = s, l5 = ks.slice(-5), p5 = ks.slice(-10, -5);
      return { t: A.t, asset, nDays: ks.length, from: ks[0] || null, week: { days: l5, funds: sum(A, l5) }, prevWeek: { days: p5, funds: sum(A, p5) }, daily: ks.slice(-20).map(d => ({ d, f: A.days[d].f })) };
    },
  };
}
