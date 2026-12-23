// «ВЕЧІР США» — 23.12.2026 (Богдан: «зосередь увагу на сесіях»). Лише спостереження. Проєкт: claude/backtest-2026-12-23-sessions.md
//  ЛОНГ раз на добу, на закритті США (16:00 Нью-Йорк = 23:00 Київ взимку):
//  1) сесія США (09:30–16:00 НЙ) закрилась угору, і рух ≥ медіани |рухів| США за попередню 21 добу; 2) тренд монети вгору: з трьох змін за 7/14/28 діб додатних більше;
//  3) сьогоднішня Європа (08:00 Лондон → 09:30 НЙ) широка: діапазон > 1,25 медіани 20 попередніх Європ;
//  4) ліміт на 50 % відкату від максимуму до мінімуму останніх 4 год, діє 3 год; стоп −5 %, ціль +15 %, вихід за 12 год; комісія 0,1 %.
//  Історія: 30 монет 2023–2026 — 1 119 угод, PF 1,33; ДОКАЗ: спот 2018–2022 — 2 400, PF 1,31 (усі 5 років > 1); 70 інших монет 2023–2025 — 1 546, PF 1,27; їх останній рік — 782, PF 0,98.
//  РІШЕННЯ (записано до старту): після 100 закритих по 30 монетах списку PF ≥ 1,2 → готуємо до торгівлі; < 1,0 → прибрати; інакше до 200.
import { onBar, FL_X } from './flush.mjs';
export const EV_RULES = { look: 21, wide: 1.25, dep: 0.5, ttl: 36, stop: 5, target: 15, hold: 144, fee: 0.1, need: 100, R: 4.725 };
const M5 = 300e3, M15 = 900e3, HR = 3600e3, DAY = 864e5;
const off = (tz, t) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(t).map(x => [x.type, +x.value])); return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - Math.floor(t / 6e4) * 6e4; };
export function sess(d) { const n = d + 12 * HR, L = off('Europe/London', n), N = off('America/New_York', n); return { E: d + 8 * HR - L, U: d + 9.5 * HR - N, C: d + 16 * HR - N }; } // d — 00:00 UTC
const med = a => { a = a.slice().sort((x, y) => x - y); const n = a.length; return n ? (a[(n - 1) >> 1] + a[n >> 1]) / 2 : NaN; };
export function signal(B15, B5, d, R = EV_RULES) { // B15 — закриті 15m [t,o,h,l,c] ≥ 29 діб до закриття США; B5 — останні 48 закритих 5m
  const ix = new Map(B15.map((b, i) => [b[0], i])), at = t => ix.get(t), cl = t => { const i = at(t - M15); return i == null ? null : B15[i][4]; }, mv = [], rg = [];
  for (let k = R.look; k >= 0; k--) { const s = sess(d - k * DAY), u = at(s.U), c = cl(s.C), e = at(s.E); if (u == null || c == null || e == null) return null; mv.push(c / B15[u][1] - 1);
    let h = -Infinity, l = Infinity; for (let i = e; i < u; i++) { h = Math.max(h, B15[i][2]); l = Math.min(l, B15[i][3]); } rg.push(h / l - 1); }
  const C = sess(d).C, now = cl(C), tr = [7, 14, 28].map(q => cl(C - q * DAY)); if (now == null || tr.some(x => x == null) || B5.length < 48) return null;
  const m = mv.pop(), ty = med(mv.map(Math.abs)), r = rg.pop(), rt = med(rg.slice(-20)), t = tr.reduce((a, x) => a + Math.sign(now - x), 0);
  let L = Infinity, k = 0; const b = B5.slice(-48); b.forEach((x, i) => { if (x[3] < L) { L = x[3]; k = i; } }); const h = Math.max(...b.slice(k).map(x => x[2]));
  return { ok: m >= ty && t > 0 && r / rt > R.wide, us: m * 100, typ: ty * 100, eu: r / rt, trend: t, lim: h - (h - L) * R.dep };
}
export function startEvening({ LIST, F, log, J, readJ, writeJ, sleep, pushAll, PAGE }) {
  const S = readJ(F('evening.json'), { since: Date.now(), rules: EV_RULES, list: [], day: null }), own = new Set(LIST), ALL = LIST.concat(FL_X.filter(c => !own.has(c))); let busy = false, last = 0;
  const k = async (c, tf, q) => (await J(`https://fapi.binance.com/fapi/v1/klines?symbol=${c}USDT&interval=${tf}&${q}`) || []).map(x => [x[0], +x[1], +x[2], +x[3], +x[4]]), rd = x => +(+x).toPrecision(6), fp = x => String(rd(x)).replace('.', ',');
  async function daily() { const now = Date.now(); for (const d of [Math.floor(now / DAY) * DAY, Math.floor(now / DAY) * DAY - DAY]) { const C = sess(d).C; if (now < C + 20e3 || now > C + 3 * HR || S.day === d) continue; let n = 0, err = 0; const nw = [];
      for (const c of ALL) { try { const a = await k(c, '15m', `endTime=${C - 1}&limit=1500`), b = await k(c, '15m', `endTime=${C - 1500 * M15 - 1}&limit=1500`), f = await k(c, '5m', `endTime=${C - 1}&limit=48`), s = signal(b.concat(a), f, d);
          if (s && s.ok) { const e = { id: `EV-${c}-${d}`, kind: 'EV', c, side: 'L', own: own.has(c), tS: C - M5, till: C + EV_RULES.ttl * M5, lim: s.lim, us: +s.us.toFixed(2), eu: +s.eu.toFixed(2), st: 'wait', at: C - M5 }; S.list.push(e); nw.push(e); n++; } } catch (e) { err++; } await sleep(150); }
      S.day = d; log('вечір США:', n, 'сигналів, помилок', err); const o = nw.filter(e => e.own); if (o.length && pushAll) Promise.resolve(pushAll({ title: `ТЕСТ · Вечір США: ${o.length} лонг${o.length === 1 ? '' : 'ів'}`, body: o.slice(0, 5).map(e => `${e.c} ліміт ${fp(e.lim)}`).join(' · ') + `\nСтоп 5 %, вихід за 12 год. Спостереження, не вхід.`, url: (PAGE || '') + '#an', tag: 'ev-' + d })).catch(er => log('EV push', er.message)); writeJ(F('evening.json'), S); } }
  async function tick() { if (busy) return; busy = true; try { await daily(); for (const e of S.list.filter(e => e.st === 'wait' || e.st === 'open')) { try { const now = Date.now(), B = (await k(e.c, '5m', `startTime=${e.at + M5}&limit=200`)).filter(b => b[0] + M5 <= now); for (const b of B) { onBar([e], b, EV_RULES); e.at = b[0]; if (e.st === 'done' || e.st === 'skip') { log('вечір США:', e.c, e.st, e.how, e.R ?? ''); break; } } } catch (er) { log('вечір США', e.c, er.message); } await sleep(80); }
      last = Date.now(); S.list = S.list.filter(e => last - e.tS < 400 * DAY); writeJ(F('evening.json'), S); } finally { busy = false; } }
  const loop = () => setTimeout(() => tick().finally(loop), M5 - (Date.now() % M5) + 25e3); setTimeout(() => tick().finally(loop), 150e3);
  const sum = (key, name, f) => { const D = S.list.filter(e => e.st === 'done' && f(e)), gp = D.reduce((a, e) => a + Math.max(0, e.R), 0), gl = -D.reduce((a, e) => a + Math.min(0, e.R), 0), n = s => S.list.filter(e => e.st === s && f(e)).length;
    return { k: key, name, n: D.length, open: n('open'), wait: n('wait'), win: D.length ? +(D.filter(e => e.R > 0).length / D.length).toFixed(3) : null, sumR: +(gp - gl).toFixed(2), pf: gl > 0 ? +(gp / gl).toFixed(2) : null, usd: +((gp - gl) * EV_RULES.R).toFixed(2) }; };
  const out = e => ({ ...e, ...Object.fromEntries(['lim', 'p', 'sl', 'tp', 'exitP'].filter(q => e[q] != null).map(q => [q, rd(e[q])])) });
  return { get() { const n = Date.now(), d = Math.floor(n / DAY) * DAY, c = sess(d).C; return { since: S.since, rules: EV_RULES, last, coins: ALL.length, next: n < c ? c : sess(d + DAY).C, summary: [sum('own', 'Твої 30', e => e.own), sum('oth', 'Інші 70', e => !e.own)], list: S.list.filter(e => e.st !== 'skip').slice(-80).reverse().map(out), skipped: S.list.filter(e => e.st === 'skip').length }; } };
}
