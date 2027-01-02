// Що робити й до котрої. Усе в хвилинах за Польщею.
import { ARR, GAP, TRAINS } from './route.js';

// lo, hi – найменша й найбільша можлива затримка; now – котра година; A – твій поїзд із Хелма.
// leave – якщо поїзд стоїть на станції: до котрої він має рушити, щоб ти встиг.
export function decide({ lo, hi, now, A, d = null }) {
  const verdict = x => now >= A ? 'go' : ARR + x + GAP <= A ? 'ok' : 'act';
  const best = verdict(lo), worst = verdict(hi);
  const need = ARR + hi + GAP;
  const later = TRAINS.filter(t => t.t > A && t.t >= need);
  const safe = later.find(t => t.direct && t.t >= need + 50) || later.find(t => t.direct) || later[0] || null;
  const next = TRAINS.find(t => t.t >= Math.max(need, now + GAP)) || null;
  const state = best === worst ? best : 'edge';
  const leave = state === 'edge' && d !== null ? d + (A - GAP - ARR) : null;
  return { state, safe, next, from: ARR + lo, to: ARR + hi, spare: A - GAP - ARR - hi, leave };
}
