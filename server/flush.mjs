// «ВИКИД ПОЗИЦІЙ» (В1) — 23.12.2026. Лише спостереження, не торгуємо. Правило заморожено ДО доказу (проєкт: claude/plan-2026-12-23-oi-flush-frozen.md).
//  ЛОНГ: 1) 5m-свічка робить мінімум нижче за мінімум попередніх 24 год; 2) відкритий інтерес (монети) на відкритті цієї свічки ≤ −3 % до значення 30 хв раніше;
//  3) ліміт на 75 % розмаху свічки вниз від її максимуму, діє 3 год; 4) стоп −5 %, ціль +10 %, вихід за 24 год; комісія 0,1 %; не частіше сигналу на 2 год, одна угода на монету.
//  Історія 01.2023–12.2026: 30 монет (на них знайдено) 444 угоди, PF 1,79; ДОКАЗ на 70 інших: 2023–2025 1 009 угод PF 1,32 (1,52/1,48/0,85), останній рік 214, PF 1,18.
//  УВАГА 23.12 (вечір): незалежний 12.2021–12.2022, 65 монет — 913 угод, PF 0,83. Правило НЕ доведене: заробляє на відскоках після обвалів, у 2022 відскоків не було.
//  РІШЕННЯ (записано до старту): після 100 закритих PF ≥ 1,2 → готуємо до торгівлі; < 1,0 → прибрати; інакше до 200.
export const FL_RULES = { lb: 288, oiBars: 6, oiPct: 3, dep: 0.75, ttl: 36, stop: 5, target: 10, hold: 288, gap: 24, fee: 0.1, need: 100, R: 4.725 };
export const FL_X = 'DOGE,1000PEPE,1000SHIB,FIL,ARB,OP,INJ,SEI,TIA,ATOM,ETC,RENDER,FET,GALA,SAND,MANA,AXS,CRV,COMP,SNX,DYDX,IMX,JUP,WIF,1000BONK,1000FLOKI,ENA,PENDLE,STX,RUNE,ALGO,VET,THETA,EGLD,KAVA,ZIL,IOTA,NEO,DASH,XTZ,CHZ,GRT,ENJ,SUSHI,1INCH,YFI,ZRX,BAT,MASK,APE,GMT,JASMY,LPT,ENS,AR,TRB,BLUR,ORDI,1000SATS,PYTH,JTO,STRK,ETHFI,EIGEN,KAS,POL,S,TON,TRUMP,PENGU'.split(',');
const M5 = 300e3;
// Один закритий бар b=[t,o,h,l,c] для списку живих записів монети; повертає змінені. Порядок: спершу угода й ліміти, потім (окремо) новий сигнал.
export function onBar(live, b, R = FL_RULES) {
  const [t, o, h, l, c] = b, ch = []; let pos = live.find(e => e.st === 'open');
  const close = (e, x, how) => { const g = x / e.p - 1; Object.assign(e, { st: 'done', exitP: x, how, tEnd: t, pct: +(g * 100 - R.fee).toFixed(3), R: +((g * 100 - R.fee) / R.stop).toFixed(4) }); ch.push(e); };
  if (pos && t > pos.tIn) { if (l <= pos.sl) close(pos, Math.min(pos.sl, o), 'стоп'); else if (h >= pos.tp) close(pos, pos.tp, 'ціль'); else if (t >= pos.tIn + (R.hold - 1) * M5) close(pos, c, 'час (24 год)'); }
  const was = pos && t > pos.tIn; // вихід у цьому барі: новий ліміт того ж бару не виконуємо
  for (const e of live.filter(e => e.st === 'wait' && t > e.tS).sort((x, y) => x.tS - y.tS)) {
    if (live.some(x => x.st === 'open') || was && live.some(x => x.st === 'done' && x.tEnd >= e.tS + 1)) { e.st = 'skip'; e.how = 'уже є угода'; ch.push(e); continue; }
    if (t > e.tS + R.ttl * M5) { e.st = 'skip'; e.how = 'ліміт не дочекався'; ch.push(e); continue; }
    const mk = o <= e.lim; if (!mk && l > e.lim) continue;
    const p = mk ? o : e.lim; Object.assign(e, { st: 'open', p, tIn: t, sl: p * (1 - R.stop / 100), tp: p * (1 + R.target / 100) }); ch.push(e);
    if (l <= e.sl) close(e, e.sl, 'стоп'); else if (mk && h >= e.tp) close(e, e.tp, 'ціль');
  }
  return ch;
}
export const limOf = (b, R = FL_RULES) => b[2] - (b[2] - b[3]) * R.dep;
export function startFlush({ LIST, F, log, J, readJ, writeJ, sleep, pushAll, PAGE }) {
  const S = readJ(F('flush.json'), { since: Date.now(), rules: FL_RULES, list: [], at: {}, sig: {} }), own = new Set(LIST), ALL = LIST.concat(FL_X.filter(c => !own.has(c))), K = {}; let busy = false, ready = false, last = 0; const bad = {};
  const rd = x => +(+x).toPrecision(6), fp = x => String(rd(x)).replace('.', ','), hm = t => new Date(t).toLocaleString('uk-UA', { timeZone: 'Europe/Kyiv', hour: '2-digit', minute: '2-digit' });
  const oiAt = async (c, t) => { const a = await J(`https://fapi.binance.com/futures/data/openInterestHist?symbol=${c}USDT&period=5m&startTime=${t - 9 * M5}&endTime=${t + 1}&limit=12`); const m = (a || []).map(x => [+x.timestamp, +x.sumOpenInterest]).filter(x => x[1] > 0).sort((x, y) => x[0] - y[0]);
    const f = q => { const z = m.filter(x => x[0] <= q); return z.length ? z[z.length - 1] : null; }, x = f(t), y = f(t - FL_RULES.oiBars * M5); return x && y && t - x[0] < M5 && y[0] < x[0] ? (x[1] / y[1] - 1) * 100 : null; };
  function push(e) { const h = +new Date().toLocaleString('en-GB', { timeZone: 'Europe/Kyiv', hour: '2-digit', hour12: false }); if (!pushAll || !e.own || h < 8 || h >= 23 || Date.now() - e.tS > 20 * 60e3) return;
    Promise.resolve(pushAll({ title: `ТЕСТ · Викид позицій: ${e.c} ЛОНГ`, body: `OI за 30 хв −${fp(Math.abs(e.oi).toFixed(1))} %. Ліміт ${fp(e.lim)} до ${hm(e.till)} · стоп ${fp(e.lim * 0.95)} · ціль ${fp(e.lim * 1.1)}\nСпостереження, не вхід.`, url: (PAGE || '') + '#an', tag: 'fl-' + e.id })).catch(er => log('FL push', er.message)); }
  async function coin(c) {
    const from = S.at[c] || Date.now() - M5 * 2, miss = Math.ceil((Date.now() - from) / M5), need = K[c] ? Math.max(3, Math.ceil((Date.now() - K[c][K[c].length - 1][0]) / M5) + 1) : Math.min(1000, miss + 300);
    const a = await J(`https://fapi.binance.com/fapi/v1/klines?symbol=${c}USDT&interval=5m&limit=${Math.min(1000, need)}`), now = Date.now(), L = K[c] = K[c] || [];
    for (const x of a || []) if (x[0] + M5 <= now && (!L.length || x[0] > L[L.length - 1][0])) L.push([x[0], +x[1], +x[2], +x[3], +x[4]]);
    for (let i = 0; i < L.length; i++) { const b = L[i], t = b[0]; if (t <= from || i < FL_RULES.lb) continue;
      if (t > S.since) {
        const live = S.list.filter(e => e.c === c && (e.st === 'wait' || e.st === 'open' || e.tEnd === t)); for (const e of onBar(live, b)) log('викид:', c, e.st, e.how || '');
        let mn = Infinity; for (let k = i - FL_RULES.lb; k < i; k++) mn = Math.min(mn, L[k][3]);
        if (b[3] < mn && t - (S.sig[c] || 0) >= FL_RULES.gap * M5) { let oi = await oiAt(c, t); if (oi == null && now - t < 25 * 60e3) { S.at[c] = L[i - 1][0]; if ((bad[c] = (bad[c] || 0) + 1) <= 3) { return; } } bad[c] = 0;
          if (oi != null && oi <= -FL_RULES.oiPct) { S.sig[c] = t; if (!S.list.some(e => e.c === c && e.st === 'open')) { const e = { id: `FL-${c}-${t}`, kind: 'FL', c, side: 'L', own: own.has(c), tS: t, till: t + (FL_RULES.ttl + 1) * M5, lim: limOf(b), oi: +oi.toFixed(2), low: b[3], st: 'wait' }; S.list.push(e); log('викид: сигнал', c, e.oi, '%'); push(e); } }
        }
      }
      S.at[c] = t;
    }
    if (L.length > 700) L.splice(0, L.length - 400);
  }
  async function tick() { if (busy) return; busy = true;
    try { for (const c of ALL) { try { await coin(c); } catch (e) { log('викид', c, e.message); } await sleep(60); } ready = true; last = Date.now(); const cut = last - 400 * 864e5; S.list = S.list.filter(e => e.tS >= cut); writeJ(F('flush.json'), S); } finally { busy = false; } }
  const loop = () => setTimeout(() => tick().finally(loop), M5 - (Date.now() % M5) + 45e3); setTimeout(() => tick().finally(loop), 120e3);
  const sum = (k, name, f) => { const D = S.list.filter(e => e.st === 'done' && f(e)), gp = D.reduce((a, e) => a + Math.max(0, e.R), 0), gl = -D.reduce((a, e) => a + Math.min(0, e.R), 0), n = s => S.list.filter(e => e.st === s && f(e)).length;
    return { k, name, n: D.length, open: n('open'), wait: n('wait'), win: D.length ? +(D.filter(e => e.R > 0).length / D.length).toFixed(3) : null, sumR: +(gp - gl).toFixed(2), pf: gl > 0 ? +(gp / gl).toFixed(2) : null, usd: +((gp - gl) * FL_RULES.R).toFixed(2) }; };
  const out = e => ({ ...e, ...Object.fromEntries(['lim', 'low', 'p', 'sl', 'tp', 'exitP'].filter(k => e[k] != null).map(k => [k, rd(e[k])])) });
  return { get() { return { since: S.since, rules: FL_RULES, ready, last, coins: ALL.length, summary: [sum('all', 'Усі 100 монет', () => true), sum('own', '— твої 30', e => e.own), sum('oth', '— інші 70', e => !e.own)], list: S.list.filter(e => e.st !== 'skip').slice(-80).reverse().map(out), skipped: S.list.filter(e => e.st === 'skip').length }; } };
}
