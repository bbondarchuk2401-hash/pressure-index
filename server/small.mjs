// Тіньовий журнал «Проти дрібних» (22.12.2026, рішення Богдана «Ну спробуй»). Без сповіщень, без грошей, не чинник «Аналізу».
// Звідки: claude/study-2026-12-22-why-price-moves.md — монети, які 4 год купують угодами < 1 000 $, далі слабші за ринок
// (знак однаковий у 6 днів з 6; але обрано з 84 комбінацій, і на днях 16–17.12, яких ознака не бачила, менше за комісію).
// Те саме правило на 16–22.12 (36 кошиків): після комісії +1,8 б.п. на кошик, PF 1,11, 945 → 950,69 $ — майже нуль. Тому лише форвард.
//
// ПРАВИЛА (записано ДО старту; не змінювати до рішення):
//  • рішення кожні 4 год за UTC: 00, 04, 08, 12, 16, 20 (Київ узимку 02, 06, 10, 14, 18, 22);
//  • ознака монети = (купівлі − продажі угодами < 1 000 $) / увесь обсяг за попередні 240 хв, усі 6 джерел;
//  • лонг 6 монет із найменшою ознакою, шорт 6 із найбільшою, рівними частками; вхід і вихід — остання ціна Binance Perp;
//  • утримання рівно 4 год, без стопу; комісія 0,1 % на коло з кожної ноги; фандинг не враховано;
//  • кошика немає, якщо даних < 230 хв із 240, живих монет < 24 або запізнення > 10 хв (пишеться в skipped);
//    закритий із запізненням > 10 хв (сервер лежав) має late:1 і в підсумок не входить;
//  • РІШЕННЯ після 120 кошиків (≈ 20 діб): PF ≥ 1,3 і плюс після комісії → далі; PF < 1,0 → відкинути; інакше — до 240 кошиків,
//    там PF ≥ 1,3 або відкинути.
import fs from 'node:fs';
import readline from 'node:readline';
const M = 6e4, H4 = 144e5;
export const RULES = { winMin: 240, usd: 1000, n: 6, holdH: 4, fee: 0.001, minMinutes: 230, minCoins: 24, lateMin: 10, decideAt: 120 };
const R = RULES;
// чистий розрахунок (перевірено повтором 16–22.12 проти незалежного коду): X[c] = {net, vol}, P[c] = ціна
export function pick(X, P) {
  const a = Object.keys(X).filter(c => X[c].vol > 0 && P[c] > 0).map(c => [c, X[c].net / X[c].vol]).sort((x, y) => x[1] - y[1]);
  if (a.length < R.minCoins) return null;
  return { long: a.slice(0, R.n), short: a.slice(-R.n) };
}
export function result(o, P) {
  const g = (L, s) => L.reduce((q, [c]) => q + s * (P[c] / o.px[c] - 1), 0) / L.length;
  const gross = (g(o.long, 1) + g(o.short, -1)) / 2;
  return { gross, net: gross - R.fee };
}
export function summary(S) {
  const a = S.closed.filter(o => !o.late), w = a.filter(o => o.net > 0), l = a.filter(o => o.net <= 0), sum = b => b.reduce((q, o) => q + o.net, 0);
  let dep = 945, pk = 945, dd = 0; for (const o of a) { dep *= 1 + o.net; pk = Math.max(pk, dep); dd = Math.min(dd, dep - pk); }
  return { n: a.length, need: R.decideAt, win: a.length ? +(w.length / a.length).toFixed(3) : null, avgBp: a.length ? +(sum(a) / a.length * 1e4).toFixed(1) : null,
    pf: l.length && sum(l) < 0 ? +(sum(w) / -sum(l)).toFixed(2) : null, dep: +dep.toFixed(2), dd: +dd.toFixed(2), late: S.closed.length - a.length, skipped: S.skipped.length };
}
export function startSmall({ F, LIST, log, now = Date.now, timers = true }) {
  const file = F('small.json');
  let S; try { S = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { S = { v: 1, since: now(), rules: R, lastB: 0, open: null, closed: [], skipped: [] }; }
  const Q = new Map(), px = {}; // Q: хвилина -> { монета: [чисті дрібні $, обсяг $] }
  const add = (c, T, net, vol) => { const m = Math.floor(T / M); let q = Q.get(m); if (!q) Q.set(m, q = {}); const x = q[c] || (q[c] = [0, 0]); x[0] += net; x[1] += vol; };
  const set = new Set(LIST);
  function onTrade(c, v, T, p, usd, sell, bf) {
    if (!set.has(c)) return;
    add(c, T, usd < R.usd ? (sell ? -usd : usd) : 0, usd);
    if (v === 'bp' && !bf) px[c] = [p, now()];
  }
  const save = () => { try { S.summary = summary(S); fs.writeFileSync(file + '.tmp', JSON.stringify(S)); fs.renameSync(file + '.tmp', file); } catch (e) { log('small save', e.message); } };
  function prices() { const o = {}; for (const c of LIST) if (px[c] && now() - px[c][1] < 5 * M) o[c] = px[c][0]; return o; }
  function tick() {
    const t = now(), b = Math.floor(t / H4) * H4;
    if (S.lastB === b || t - b < 5e3) return;
    const P = prices(), late = t - b > R.lateMin * M;
    if (S.open) {
      const need = [...S.open.long, ...S.open.short].map(x => x[0]);
      if (!need.every(c => P[c] > 0)) { if (!late) return; if (Object.keys(P).length < R.minCoins) return; } // ціни ще не прийшли — чекаємо
      if (need.every(c => P[c] > 0)) {
        const o = S.open, r = result(o, P);
        Object.assign(o, { tc: t, gross: +r.gross.toFixed(6), net: +r.net.toFixed(6), out: Object.fromEntries(need.map(c => [c, P[c]])) });
        if (late || b - o.b !== H4) o.late = 1;
        S.closed.push(o); S.open = null; log('проти дрібних: закрито', (r.net * 1e4).toFixed(1), 'б.п.');
      } else { S.skipped.push({ b, why: 'немає ціни для закриття' }); S.open = null; }
    }
    const m1 = b / M, X = {}; let mins = 0;
    for (let m = m1 - R.winMin; m < m1; m++) { const q = Q.get(m); if (!q) continue; mins++; for (const c in q) { const x = X[c] || (X[c] = { net: 0, vol: 0 }); x.net += q[c][0]; x.vol += q[c][1]; } }
    const k = late || mins < R.minMinutes ? null : pick(X, P);
    if (k) {
      const f = L => L.map(([c, x]) => [c, +x.toFixed(5)]);
      S.open = { b, t, mins, long: f(k.long), short: f(k.short), px: Object.fromEntries([...k.long, ...k.short].map(([c]) => [c, P[c]])) };
      log('проти дрібних: лонг', k.long.map(x => x[0]).join(' '), '| шорт', k.short.map(x => x[0]).join(' '));
    } else S.skipped.push({ b, why: late ? 'запізнення' : mins < R.minMinutes ? `даних ${mins} хв із 240` : 'мало живих монет' });
    S.lastB = b; for (const m of Q.keys()) if (m < m1 - 5) Q.delete(m);
    save();
  }
  // після перезапуску — останні 4 год із власних файлів стрічки (потоково, щоб не тримати їх у пам'яті)
  async function seed() {
    const from = Math.floor(now() / H4) * H4 - (now() % H4 < R.lateMin * M ? H4 : 0), t1 = now(); let n = 0;
    for (const d of [...new Set([from, t1].map(t => new Date(t).toISOString().slice(0, 10)))]) {
      const f = F(`tape-${d}.jsonl`); if (!fs.existsSync(f)) continue;
      const rl = readline.createInterface({ input: fs.createReadStream(f), crlfDelay: Infinity });
      for await (const l of rl) {
        if (+l.slice(1, 14) < from) continue;
        let r; try { r = JSON.parse(l); } catch { continue; }
        if (!set.has(r[1])) continue;
        add(r[1], r[0], r[11][0] + r[11][1] - r[12][0] - r[12][1], r[7] + r[8]); n++;
      }
    }
    log('проти дрібних: зі стрічки', n, 'зрізів, хвилин', Q.size);
  }
  if (timers) { save(); seed().catch(e => log('small seed', e.message)).finally(() => setInterval(() => { try { tick(); } catch (e) { log('small', e.message); } }, 5e3)); }
  return { onTrade, tick, seed, add, S, stat: () => ({ n: S.closed.length, open: !!S.open, mins: Q.size, skipped: S.skipped.length }) };
}
