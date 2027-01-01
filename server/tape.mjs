// Запуск «стрічки угод і живого стакану» окремим процесом (tape-proc.mjs), щоб він не гальмував стіни й аналіз у worker.
// Якщо процес упав — перезапуск через 10 с. Стан читається з tape-stat.json (видно в /status → tape).
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export function startTape({ F, log, fs }) {
  const file = fileURLToPath(new URL('./tape-proc.mjs', import.meta.url));
  let child = null, starts = 0;
  const run = () => {
    starts++;
    child = fork(file, [], { env: process.env, stdio: 'inherit' });
    child.on('exit', code => { log('стрічка угод: процес завершився', code, '— перезапуск за 10 с'); child = null; setTimeout(run, 10e3); });
  };
  run();
  process.once('exit', () => { try { child && child.kill('SIGTERM'); } catch {} });
  return {
    status() {
      try {
        const s = JSON.parse(fs.readFileSync(F('tape-stat.json'), 'utf8'));
        return { starts, at: s.at, perMin: s.perMin, reconnect: s.reconnect, cpuPct: s.cpuPct, rssMB: s.rssMB, books: s.books, gaps: s.gaps, lag: s.lag, why: s.why, hot: s.hot, sec: s.sec, capit: s.capit, cbRaw: s.cbRaw, cbCoins: s.cbCoins, err: (s.err || []).slice(0, 8) };
      } catch { return { starts, note: 'ще немає tape-stat.json (перший запис через 1 хв після старту)' }; }
    },
  };
}
