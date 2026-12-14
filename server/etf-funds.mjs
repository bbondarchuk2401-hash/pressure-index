// Потоки ETF по фондах (14.12.2026, Богдан: «хто тягне тиждень — система сама може записувати кожен день і рахувати»).
// DefiLlama /snapshot дає потік кожного фонду лише за останній день (поле flows, день = aum_as_of), історії по фондах немає.
// Тому сервер раз на 30 хв знімає snapshot і складає власну історію: день → фонд → потік. «Хто тягне тиждень» = сума за останні
// 5 записаних торгових днів по кожному фонду. Історія накопичується з дня запуску (минулого не відновити).
export function startEtfFunds({ F, log, readJ, writeJ, J, sleep }) {
  const D = readJ(F('etf-funds.json'), { days: {} }); // { days: { 'YYYY-MM-DD': { TICKER: { a: asset, f: flows } } } }
  async function run() {
    try {
      const sn = await J('https://etfs.llama.fi/snapshot', 30000);
      let n = 0;
      for (const x of sn || []) {
        if (x.flows == null || !x.aum_as_of || !x.ticker) continue;
        const d = String(x.aum_as_of).slice(0, 10), day = D.days[d] || (D.days[d] = {});
        day[x.ticker] = { a: x.asset, f: +x.flows, i: x.issuer || '' }; n++;
      }
      const keys = Object.keys(D.days).sort(); while (keys.length > 120) delete D.days[keys.shift()];
      D.t = Date.now(); writeJ(F('etf-funds.json'), D);
      if (n) log('ETF по фондах: записано', n, 'фондів');
    } catch (e) { log('ETF по фондах', e.message); }
  }
  (async () => { await sleep(20e3); for (;;) { await run(); await sleep(30 * 60e3); } })();
  return {
    get(asset) {
      const days = Object.keys(D.days).sort().filter(d => Object.values(D.days[d]).some(x => x.a === asset && x.f)); // дні, де всі фонди 0, — ще не заповнені DefiLlama
      const last5 = days.slice(-5), prev5 = days.slice(-10, -5), sum = ds => { const m = {}; for (const d of ds) for (const [t, x] of Object.entries(D.days[d])) if (x.a === asset) { m[t] = m[t] || { t, i: x.i, v: 0 }; m[t].v += x.f; } return Object.values(m).sort((a, b) => b.v - a.v); };
      return { t: D.t, asset, nDays: days.length, from: days[0] || null, week: { days: last5, funds: sum(last5) }, prevWeek: { days: prev5, funds: sum(prev5) }, daily: days.slice(-20).map(d => ({ d, f: Object.fromEntries(Object.entries(D.days[d]).filter(([, x]) => x.a === asset).map(([t, x]) => [t, x.f])) })) };
    },
  };
}
