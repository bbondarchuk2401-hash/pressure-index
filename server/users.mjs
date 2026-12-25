// «КАБІНЕТИ» — 25.12.2026 (Богдан: «щоб він міг підставляти свій спот, свій рахунок для ф'ючерсів… Мені не потрібно, щоб він за мною слідкував чи бачив малюнок»).
//  Власник створює людині кабінет і дає посилання з її ключем. У кожного свої: спот, ф'ючерсний рахунок (депозит і ризик), малюнки, сповіщення. Спільні лише ринок і тестові позиції систем.
//  Приватність: на сервері лише хеш ключа; власник бачить тільки ім'я й дату, суми інших людей — ні. Біржових ключів немає, угод програма не ставить.
//  Файли: users.json; acct-ID.json, spot-ID.json, draw-ID.json (ID = own для рахунку власника; спот і малюнки власника — як були: spot.json, drawings.json). У /hist їх немає.
import crypto from 'node:crypto'; import fs from 'node:fs';
export const MAX_USERS = 5; const hk = k => crypto.createHash('sha256').update(String(k)).digest('hex');
const same = (a, b) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && crypto.timingSafeEqual(x, y); };
export const isSys = x => !!(x && (x.sy || x.mg));
export function acctOk(b) { const dep = +(b && b.dep), risk = +(b && b.risk); return dep > 0 && dep < 1e9 && risk >= 0.05 && risk <= 5 ? { dep: +dep.toFixed(2), risk: +risk.toFixed(2) } : null; }
export function startUsers({ F, log, readJ, writeJ, ownerOk, sysDraws, makeSpot, dropSubs }) {
  let U = readJ(F('users.json'), []); const SP = {}, id = x => /^[a-z0-9]{8}$/.test(x);
  const spot = u => SP[u] || (SP[u] = makeSpot(`spot-${u}.json`, 30e3 + 40e3 * Object.keys(SP).length)); for (const x of U) spot(x.id);
  const who = req => { if (ownerOk(req)) return 'own'; const k = req.headers['x-key']; if (!k) return null; const h = hk(k), x = U.find(y => same(y.h, h)); return x ? x.id : null; };
  return { who, spot, name: u => (U.find(x => x.id === u) || {}).name || null, list: () => U.map(x => ({ id: x.id, name: x.name, t: x.t })),
    add(name) { name = String(name || '').replace(/[<>&"'`]/g, '').trim().slice(0, 24); if (!name || U.length >= MAX_USERS) return null; const key = crypto.randomBytes(24).toString('base64url'), x = { id: crypto.randomBytes(4).toString('hex'), name, h: hk(key), t: Date.now() }; U.push(x); writeJ(F('users.json'), U); spot(x.id); log('кабінет створено', x.id); return { id: x.id, name, key }; },
    del(u) { if (!id(String(u)) || !U.some(x => x.id === u)) return false; U = U.filter(x => x.id !== u); writeJ(F('users.json'), U); if (SP[u]) { SP[u].stop(); delete SP[u]; } for (const f of ['spot', 'draw', 'acct']) try { fs.unlinkSync(F(`${f}-${u}.json`)); } catch {} dropSubs(u); log('кабінет прибрано', u); return true; },
    acct: u => readJ(F(`acct-${u}.json`), u === 'own' ? { dep: 945, risk: 0.5 } : null),
    setAcct(u, b) { const a = acctOk(b); if (!a) return null; writeJ(F(`acct-${u}.json`), { ...a, t: Date.now() }); return a; },
    draw(u, c) { const s = sysDraws(c), D = u ? readJ(F(`draw-${u}.json`), {})[c] : null; return { t: Math.max(s.t, D ? D.t : 0), items: [...s.items.filter(x => !D || !(D.hid || []).includes(x.from)), ...(D ? D.items : [])] }; },
    setDraw(u, c, items, t) { const f = F(`draw-${u}.json`), A = readJ(f, {}), s = sysDraws(c).items, now = Date.now(), old = A[c]; if (old && old.t > t) return { ok: false, cur: this.draw(u, c) };
      const has = new Set(items.filter(isSys).map(x => x.from)), hid = s.filter(x => ((old && old.hid) || []).includes(x.from) || (!has.has(x.from) && now - x.tu * 1000 > 6e5)).map(x => x.from); // стерте гумкою не повертається; щойно намальоване сервером не ховаємо
      A[c] = { t, items: items.filter(x => !isSys(x)), hid }; writeJ(f, A); return { ok: true, t }; } };
}
