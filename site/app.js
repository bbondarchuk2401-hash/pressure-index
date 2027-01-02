import { STOPS, TRAINS, PAST, ARR, GAP } from './route.js';
import { whereAmI } from './gps.js';
import { decide } from './decide.js';

const $ = i => document.getElementById(i);
const hm = m => { m = ((Math.round(m) % 1440) + 1440) % 1440; return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };
const du = m => { m = Math.round(m); const h = Math.floor(m / 60), x = m % 60; return (h ? h + ' год' : '') + (h && x ? ' ' : '') + (x || !h ? x + ' хв' : ''); };

// Хвилини за Польщею від півночі дня прибуття; вечір напередодні – відʼємні.
const fmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Warsaw', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const clock = () => { const [h, m] = fmt.format(new Date()).split(':').map(Number), x = h * 60 + m; return x >= 1080 ? x - 1440 : x; };
const rolling = () => { const c = clock(); return c >= -180 && c <= 1080; };

const TAP = [
  { i: 0, x: 'щойно рушили',   at: STOPS[0].d, tol: 15, demo: 0 },
  { i: 1, x: 'щойно рушили',   at: STOPS[1].d, tol: 9,  demo: 60 },
  { i: 2, x: 'щойно приїхали', at: STOPS[2].a, tol: 9,  demo: 60 },
  { i: 3, x: 'щойно рушили',   at: STOPS[3].d, tol: 4,  demo: 40 },
];
const NO = {
  off:    ['Не вірю цій точці', 'Вона далеко від колії 023К. Сигнал могли підмінити, або ти ще не в поїзді.'],
  jump:   ['Не вірю цій точці', 'Вона стрибає так, як поїзд не їздить. Схоже, сигнал підмінюють.'],
  early:  ['Не вірю цій точці', 'За розкладом 023К ще не міг сюди доїхати. Схоже, сигнал підмінюють.'],
  late:   ['Не вірю цій точці', 'О цій годині 023К тут уже не їде.'],
  old:    ['Не вірю цій точці', 'Телефон віддав старе місце, а не теперішнє.'],
  weak:   ['Сигнал заслабкий', 'Телефон не знає місця навіть приблизно. Сигнал могли заглушити.'],
  none:   ['Сигналу немає', 'Його могли заглушити.'],
  denied: ['Місце вимкнено', 'Дозволь цій сторінці доступ до місця в налаштуваннях телефону.'],
};

// Стан. Місця тут немає: лише затримка у хвилинах і слова «між якими станціями».
let step = 1, late = null, no = null, busy = false, A = TRAINS[0].t;
try { const a = +localStorage.getItem('planb-train'); if (TRAINS.some(t => t.t === a)) A = a; } catch {}
try { const s = JSON.parse(sessionStorage.getItem('planb-late')); if (s && Date.now() - s.t < 6 * 36e5) late = { lo: s.lo, hi: s.hi, t: s.t, d: null, by: 'hand' }; } catch {}
const keep = () => { try { late ? sessionStorage.setItem('planb-late', JSON.stringify({ lo: late.lo, hi: late.hi, t: late.t })) : sessionStorage.removeItem('planb-late'); } catch {} };

const held = t => PAST.map(m => ARR + m + GAP <= t);
const dots = t => { const r = held(t); return `<div class="dots" role="img" aria-label="Встиг би ${r.filter(Boolean).length} з 8">${r.map(o => `<i class="${o ? '' : 'x'}"></i>`).join('')}</div>`; };
const line = (time, txt, small, o = {}) => `<div class="t ${o.off ? 'off' : ''}"><b>${time}</b><span>${txt}</span>${o.dots ? dots(o.dots) : ''}<small>${small}</small></div>`;
const row = (t, txt, o = {}) => line(hm(t.t), txt, `${t.n}, ${t.x}`, o);
const mine = () => TRAINS.find(t => t.t === A);

$('mine').innerHTML = TRAINS.map(t => `<option value="${t.t}">${hm(t.t)}</option>`).join('');
$('place').innerHTML = TAP.map((p, k) => `<button type="button" data-p="${k}">${STOPS[p.i].n}<small>${p.x}</small></button>`).join('');
$('pick').innerHTML = [[0, 'немає'], [30, '+30 хв'], [60, '+1 год'], [120, '+2 год'], [180, '+3 год'], [300, '+5 год']].map(([m, s]) => `<button type="button" data-m="${m}">${s}</button>`).join('');
$('all').innerHTML = TRAINS.map(t => `<div class="r"><b>${hm(t.t)}</b><span>${t.n}, ${t.x}</span><em>${held(t.t).filter(Boolean).length} з 8</em></div>`).join('');

function draw() {
  let c = 'ok', say = '', why = '', card = '', note = '', pl = false;
  const now = late?.demo ?? (rolling() ? clock() : 420), ua = !late || late.ua;
  const both = m => ua ? `${hm(m)} (${hm(m + 60)} за Києвом)` : hm(m);
  if (step === 0) {
    say = 'Обміняй 08:34 на 12:32';
    why = 'Обидва поїзди прямі. Пізніший майже завжди дочекався б тебе, а у Варшаві будеш на 4 години пізніше.';
    card = row(TRAINS[0], '3 рази з 8', { dots: TRAINS[0].t }) + row(TRAINS[4], '7 разів із 8', { dots: TRAINS[4].t });
    note = 'Кружки – останні вісім рейсів цього поїзда, 25.12–01.01.';
  } else if (busy) {
    say = 'Шукаю сигнал'; why = 'Питаю телефон тричі, щоб перевірити, чи точка справжня. Це до хвилини.';
  } else if (no) {
    c = 'edge'; say = NO[no][0]; why = NO[no][1] + ' Натисни станцію.';
  } else if (!late) {
    say = 'Чи встигаєш?'; why = 'Натисни кнопку. Скажу, чи встигнеш на ' + hm(A) + ' і що робити, якщо ні.';
  } else if (late.end) {
    const ok = now + 5 <= A, n = TRAINS.find(t => t.t >= now + 5);
    c = ok ? 'ok' : 'go'; pl = !ok;
    say = ok ? `Ти встиг. Іди на ${hm(A)}` : 'Іди до каси';
    why = ok ? `До відправлення ${du(A - now)}.` + (A === 514 ? ' За розкладом перон 2, колія 2, але звір із табло.' : ' Перон дивись на табло.') : 'Візьми обидва квитки, УЗ і PKP, і попроси посадити на наступний поїзд.';
    card = ok ? row(mine(), 'твій поїзд') : n ? row(n, 'наступний') : '';
  } else {
    const r = decide({ lo: late.lo, hi: late.hi, now, A, d: late.d });
    const arr = line(r.from === r.to ? hm(r.to) : `${hm(r.from)}–${hm(r.to)}`, 'ти в Хелмі', '023К, за Польщею');
    const swap = r.safe ? `Міняй на ${hm(r.safe.t)}` : 'Сьогодні вже не встигнути';
    c = r.state;
    if (r.state === 'ok') {
      say = `Встигаєш на ${hm(A)}`;
      why = `Запас ${r.from === r.to ? '' : 'щонайменше '}${du(r.spare)}.` + (late.past ? ' Кордон позаду.' : ' Кордон ще попереду, після нього перевір ще раз.');
      card = arr + row(mine(), 'твій поїзд');
    } else if (r.state === 'edge' && r.leave !== null) {
      const L = ua ? `${hm(r.leave + 60)} за Києвом` : hm(r.leave);
      if (now <= r.leave) { say = `Рушить до ${ua ? hm(r.leave + 60) : hm(r.leave)}\u00a0– встигаєш`; why = `Поїзд стоїть, і за місцем не видно, скільки ще. Якщо о ${L} він стоятиме, міняй квиток${r.safe ? ' на ' + hm(r.safe.t) : ''}. Це можна зробити до ${both(A)}.` + (ua && late.est ? ' Час приблизний: попереду ще кордон.' : ''); }
      else { c = 'act'; say = swap; why = `Поїзд мав рушити до ${L}. Якщо він уже їде, натисни «Де я?» ще раз. Міняти можна до ${both(A)}, лишилося ${du(A - now)}.`; }
      card = row(mine(), 'твій поїзд') + (r.safe ? row(r.safe, 'запасний') : '');
    } else if (r.state === 'edge') {
      say = 'На межі';
      why = `За місцем не можу сказати точніше. Перевір ще раз на наступній станції. Міняти квиток можна до ${both(A)}.`;
      card = arr + row(mine(), 'твій поїзд') + (r.safe ? row(r.safe, 'запасний') : '');
    } else if (r.state === 'act') {
      say = swap; why = `Зроби це до ${both(A)}, лишилося ${du(A - now)}.`;
      card = row(mine(), 'піде без тебе', { off: 1 }) + arr + (r.safe ? row(r.safe, 'запас ' + du(r.safe.t - r.to)) : '');
    } else {
      pl = true; say = 'У Хелмі одразу до каси';
      why = 'Обмін уже закрито. Візьми обидва квитки, УЗ і PKP, і попроси посадити на наступний поїзд.';
      card = arr + (r.next ? row(r.next, 'наступний') : '');
    }
  }
  if (step === 1 && !busy && !no && late) {
    if (late.demo != null) note = `Це приклад: зараз ніби ${hm(late.demo)} у Польщі. У дорозі час підставиться сам.`;
    else note = (late.saw ? `Бачу: ${late.saw}. Якщо це не так, натисни станцію. ` : '') + (late.tap !== undefined && late.lo > 240 ? 'Рахую, ніби ти зараз у цьому поїзді. За розкладом він тут уночі, тому затримка така велика.' : `Пораховано о ${new Date(late.t).toLocaleTimeString('uk', { hour: '2-digit', minute: '2-digit' })} за часом телефону.`);
  }
  $('sign').className = c; $('say').textContent = say; $('why').textContent = why; $('note').textContent = note;
  $('card').innerHTML = card; $('card').hidden = !card;
  $('pl').hidden = !pl; $('plt').textContent = `Mój pociąg z Kijowa się spóźnił i nie zdążyłem na pociąg o ${hm(A).replace(/^0/, '')} do Warszawy. Czy mogę pojechać następnym z tym biletem?`;
  $('ask').hidden = step !== 1; document.querySelector('.sel').hidden = step !== 1;
  $('gps').textContent = busy ? 'Рахую…' : late || no ? 'Порахувати ще раз' : 'Де я? Порахуй'; $('gps').setAttribute('aria-busy', busy); $('gps').disabled = busy;
  $('fine').hidden = !late || busy || !!no || !!late.end || late.d != null;
  if (late) $('out').textContent = late.hi === 0 ? 'без затримки' : late.lo === late.hi ? '+' + du(late.hi) : late.lo ? `+${du(late.lo)} … ${du(late.hi)}` : `до ${du(late.hi)}`;
  $('mine').value = A;
  document.querySelectorAll('nav button').forEach(b => b.setAttribute('aria-pressed', +b.dataset.s === step));
  document.querySelectorAll('#place button').forEach(b => b.setAttribute('aria-pressed', !no && !busy && late?.tap === +b.dataset.p));
  document.querySelectorAll('#pick button').forEach(b => b.setAttribute('aria-pressed', !no && !busy && late?.pick === +b.dataset.m));
}
const cap = x => Math.min(900, Math.max(0, Math.round(x)));
const set = x => { no = null; late = { t: Date.now(), d: null, ...x }; keep(); draw(); };

$('gps').addEventListener('click', async () => {
  if (busy) return;
  busy = true; no = null; draw();
  const g = await whereAmI(clock);
  busy = false;
  if (!g.ok) { no = g.why; late = null; keep(); return draw(); }
  const now = clock(), s = g.stop === null ? null : STOPS[g.stop], n = STOPS[g.next], p = STOPS[g.next - 1];
  if (s?.end) return set({ lo: cap(now - s.a), hi: cap(now - s.a), end: true, saw: 'Хелм' });
  set(s ? { lo: cap(now - s.d), hi: cap(now - s.a), d: s.d, saw: s.n, ua: !s.pl, past: !!s.pl, est: !!s.est }
        : { lo: cap(now - g.a - g.tol), hi: cap(now - g.a + g.tol), saw: `між ${p.v} і ${n.v}`, ua: !p.pl, past: !!p.pl });
});
$('place').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  const k = +b.dataset.p, p = TAP[k], real = rolling() && clock() >= p.at - 30 && clock() - p.at <= 600;
  const d = real ? clock() - p.at : p.demo, pl = !!STOPS[p.i].pl;
  set({ lo: cap(d - p.tol), hi: cap(d + p.tol), tap: k, ua: !pl, past: pl, demo: real ? undefined : p.at + d });
});
$('pick').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { const m = +b.dataset.m; set({ lo: m, hi: m, pick: m, ua: true, demo: rolling() && clock() < A + 300 ? undefined : 420 }); } });
const nudge = k => { if (late) { late.lo = cap(late.lo + k); late.hi = cap(late.hi + k); late.pick = undefined; keep(); draw(); } };
$('less').addEventListener('click', () => nudge(-10)); $('more').addEventListener('click', () => nudge(10));
$('mine').addEventListener('change', e => { A = +e.target.value; try { localStorage.setItem('planb-train', A); } catch {} draw(); });
document.querySelector('nav').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { step = +b.dataset.s; draw(); } });
document.fonts?.load('600 20px Onest', 'ż').catch(() => {}); // щоб після старту не було жодного запиту
draw(); setInterval(() => { if (!busy) draw(); }, 30000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && !busy) draw(); });
navigator.serviceWorker?.register('sw.js').catch(() => {});
