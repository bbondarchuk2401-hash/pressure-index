// Єдине місце, де програма торкається твого місця.
//
// ПРАВИЛО 1. Місце рахується лише в телефоні: не надсилається, не зберігається й нікому не показується.
//   – координати живуть тільки всередині whereAmI() і зникають, щойно вона відповіла;
//   – назовні виходить лише «між якими станціями» і «котра година там за розкладом»;
//   – цей файл нічого не пише в памʼять телефону й нічого не відкриває в мережі;
//   – сервер до того ж забороняє сторінці будь-які запити (connect-src 'none').
//
// ПРАВИЛО 2. Сигнал можуть глушити або підміняти. Якщо точка далеко від колії,
//   програма не вірить їй і просить натиснути станцію. Сумнів завжди означає «не вірю».

import { TRACK, STOPS } from './route.js';

export const LIMIT = {
  shots: 3,          // скільки разів питаємо телефон
  pause: 2500,       // мс між запитами
  accuracy: 5000,    // м: точніше за це або не віримо
  age: 90e3,         // мс: старішій точці не віримо
  offTrack: 5,       // км від колії
  speed: 200,        // км/год: швидший «стрибок» – не потяг
  back: 5,           // км назад між двома натисканнями
  early: 25,         // хв: поїзд не їде раніше розкладу
  late: 600,         // хв: більшу затримку показує не GPS, а табло
};

const rad = Math.PI / 180;
const flat = lat => [111.32 * Math.cos(lat * rad), 110.57];
export function dist(a, b) {
  const [kx, ky] = flat((a[0] + b[0]) / 2);
  return Math.hypot((a[1] - b[1]) * kx, (a[0] - b[0]) * ky);
}
// Найближче місце на колії: off – км до неї, km – км від Бердичева.
export function onTrack(p) {
  let best = { off: Infinity, km: 0 }, run = 0;
  const [kx, ky] = flat(p[0]);
  for (let i = 1; i < TRACK.length; i++) {
    const a = TRACK[i - 1], b = TRACK[i];
    const ax = (a[1] - p[1]) * kx, ay = (a[0] - p[0]) * ky;
    const dx = (b[1] - a[1]) * kx, dy = (b[0] - a[0]) * ky, len = Math.hypot(dx, dy);
    const t = len ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (len * len))) : 0;
    const off = Math.hypot(ax + t * dx, ay + t * dy);
    if (off < best.off) best = { off, km: run + t * len };
    run += len;
  }
  return best;
}
const AT = STOPS.map(s => onTrack([s.lat, s.lon]).km);

// Котра година за розкладом у цьому місці: [a, d]. На станції це проміжок, бо поїзд там стоїть.
export function plan(km) {
  for (let i = 0; i < STOPS.length; i++) {
    const s = STOPS[i];
    if (Math.abs(km - AT[i]) <= s.r) return { a: s.a, d: s.d, stop: i, next: i };
    if (i && km < AT[i]) {
      const p = STOPS[i - 1], from = AT[i - 1] + p.r, to = AT[i] - s.r;
      const t = p.d + (s.a - p.d) * Math.max(0, Math.min(1, (km - from) / (to - from)));
      return { a: t, d: t, stop: null, next: i };
    }
  }
  return { a: STOPS.at(-1).a, d: STOPS.at(-1).d, stop: STOPS.length - 1, next: STOPS.length - 1 };
}

// Суддя. fixes: [{lat, lon, acc, t}], now – мс, clock – хвилини за Польщею.
// prev – {km, t} минулого натискання. Відповідь не містить координат.
export function judge(fixes, now, clock, prev = null) {
  const no = why => ({ ok: false, why });
  if (fixes.length < LIMIT.shots) return no('none');
  for (const f of fixes) {
    if (![f.lat, f.lon, f.acc, f.t].every(Number.isFinite)) return no('none');
    if (Math.abs(now - f.t) > LIMIT.age) return no('old');
    if (f.acc > LIMIT.accuracy) return no('weak');
  }
  for (let i = 1; i < fixes.length; i++) {
    const a = fixes[i - 1], b = fixes[i];
    const km = dist([a.lat, a.lon], [b.lat, b.lon]) - (a.acc + b.acc) / 1000;
    const h = Math.max(1000, b.t - a.t) / 36e5;
    if (km > 0 && km / h > LIMIT.speed) return no('jump');
  }
  const on = fixes.map(f => onTrack([f.lat, f.lon]));
  if (on.some(x => x.off > LIMIT.offTrack)) return no('off');
  const last = on.at(-1), km = last.km;
  const move = prev && { km: km - prev.km, h: Math.max(1000, now - prev.t) / 36e5 };
  const here = { km, t: now };
  if (move && (move.km < -LIMIT.back || (move.km > LIMIT.back && move.km / move.h > LIMIT.speed))) return { ...no('jump'), here };
  const p = plan(km);
  if (p.a - clock > LIMIT.early) return { ...no('early'), here };
  if (clock - p.d > LIMIT.late) return { ...no('late'), here };
  const tol = (p.next <= 1 ? 15 : 9) + Math.round(fixes.at(-1).acc / 1000 / 1.2);
  return { ok: true, here, stop: p.stop, next: p.next, a: p.a, d: p.d, tol: p.stop === null ? tol : 0 };
}

const ask = geo => new Promise((ok, fail) => geo.getCurrentPosition(
  p => ok({ lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, t: p.timestamp }),
  fail, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 }));

let prev = null; // відстань по колії з минулого натискання; зникає разом зі сторінкою
export async function whereAmI(clock, geo = navigator.geolocation, sleep = ms => new Promise(r => setTimeout(r, ms))) {
  if (!geo) return { ok: false, why: 'none' };
  const fixes = [];
  try {
    for (let i = 0; i < LIMIT.shots; i++) {
      if (i) await sleep(LIMIT.pause);
      fixes.push(await ask(geo));
    }
  } catch (e) { return { ok: false, why: e && e.code === 1 ? 'denied' : 'none' }; }
  const { here, ...answer } = judge(fixes, Date.now(), clock(), prev);
  if (here) prev = here;
  return answer;
}
