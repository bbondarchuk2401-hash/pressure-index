// Стиснення запису (30.12.2026, Богдан: «хай стискає і продовжує записувати»).
// Закриті доби tape, book, big, liq, wev, hist, shelf, sec, burst (≥ 4 діб) і deriv (≥ 10 діб) → ФАЙЛ.jsonl.gz, без втрат: після стиснення розпаковуємо
// й порівнюємо з оригіналом побайтно (cmp), і лише тоді оригінал прибираємо. По одному файлу, найнижчий пріоритет (nice 19), пауза між файлами.
// Зберігаємо KEEP_DAYS діб (до середини червня 2027). Якщо на диску < 2 ГБ — прибираємо найстаріше: події стін, далі стакан, далі угоди.
// Назовні нічого не змінилось: /hist показує ті самі імена .jsonl, /hist?f=… віддає gzip.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFile } from 'node:child_process';
export const KEEP_DAYS = 180, FREE_MIN = 2e9;
export const PACK_AGE = { tape: 4, book: 4, big: 4, liq: 4, wev: 4, hist: 4, shelf: 4, sec: 4, burst: 4, deriv: 10 }; // deriv за 7 діб читає idx2 при старті
const RX = /^(tape|book|big|liq|wev|hist|shelf|deriv|sec|burst)-(\d{4}-\d\d-\d\d)\.jsonl(\.gz)?$/, DAY = 864e5;
const SH = 'set -e; nice -n 19 gzip -6 -c "$1" > "$1.gz.tmp"; nice -n 19 gzip -dc "$1.gz.tmp" | cmp -s - "$1"; mv "$1.gz.tmp" "$1.gz"';
export const age = (d, now = Date.now()) => (now - Date.parse(d)) / DAY;

// файл доби, навіть якщо його вже стиснуто: є чи ні, потік рядків, потік gzip для /hist
export const has = p => fs.existsSync(p) || fs.existsSync(p + '.gz');
export function openPlain(p) { if (fs.existsSync(p)) return fs.createReadStream(p); const a = fs.createReadStream(p + '.gz'), z = zlib.createGunzip(); a.on('error', e => z.destroy(e)); return a.pipe(z); }
export function openGzip(p) { return fs.existsSync(p) ? fs.createReadStream(p).pipe(zlib.createGzip({ level: 6 })) : fs.createReadStream(p + '.gz'); }
export function listDays(DIR, rx) { // [{f: ім'я без .gz, size: на диску, gz: 1}]
  const o = new Map(); for (const n of fs.readdirSync(DIR)) { const gz = n.endsWith('.jsonl.gz'), f = gz ? n.slice(0, -3) : n; if (!rx.test(f) || (gz && o.has(f) && !o.get(f).gz)) continue; try { o.set(f, { f, size: fs.statSync(path.join(DIR, n)).size, ...(gz ? { gz: 1 } : {}) }); } catch {} }
  return [...o.values()];
}

export function sweep(DIR, now = Date.now(), log = () => {}, free = null) { // що старше KEEP_DAYS — геть; і запобіжник диска
  const L = fs.readdirSync(DIR).map(n => [n, n.match(RX)]).filter(x => x[1]); let del = 0;
  for (const [n, m] of L) if (age(m[2], now) > KEEP_DAYS) { try { fs.unlinkSync(path.join(DIR, n)); del++; } catch {} }
  if (free == null) try { const s = fs.statfsSync(DIR); free = s.bavail * s.bsize; } catch { free = Infinity; }
  if (free < FREE_MIN) for (const k of ['wev', 'book', 'tape']) { const w = L.filter(([n, m]) => m[1] === k && age(m[2], now) > 7 && fs.existsSync(path.join(DIR, n))).sort((a, b) => a[1][2] < b[1][2] ? -1 : 1); if (w.length) { try { fs.unlinkSync(path.join(DIR, w[0][0])); del++; log('диск: вільно', (free / 1e9).toFixed(1), 'ГБ — прибрано', w[0][0]); } catch {} break; } }
  return del;
}

export function startPack({ DIR, log, sleep, firstMs = 5 * 6e4, everyMs = 36e5, pauseMs = 15e3 }) {
  const S = { at: null, done: 0, before: 0, after: 0, err: null, busy: null };
  const one = p => new Promise((ok, bad) => execFile('sh', ['-c', SH, 'sh', p], { timeout: 30 * 6e4 }, e => e ? bad(e) : ok()));
  async function run() {
    for (const n of fs.readdirSync(DIR)) if (/\.jsonl\.gz\.tmp$/.test(n)) try { fs.unlinkSync(path.join(DIR, n)); } catch {} // обірване перезапуском
    sweep(DIR, Date.now(), log);
    const Q = fs.readdirSync(DIR).map(n => [n, n.match(RX)]).filter(([, m]) => m && !m[3] && age(m[2]) >= PACK_AGE[m[1]]).sort((a, b) => a[1][2] < b[1][2] ? -1 : 1);
    for (const [n] of Q) {
      const p = path.join(DIR, n); S.busy = n;
      try {
        const a = fs.statSync(p); await one(p); const b = fs.statSync(p);
        if (b.size !== a.size || b.mtimeMs !== a.mtimeMs) { fs.unlinkSync(p + '.gz'); throw new Error(n + ': файл змінився під час стиснення'); }
        const z = fs.statSync(p + '.gz').size; fs.unlinkSync(p); S.done++; S.before += a.size; S.after += z;
      } catch (e) { S.err = [Date.now(), n, String(e.message).slice(0, 160)]; log('стиснення', n, e.message); try { fs.unlinkSync(p + '.gz.tmp'); } catch {} }
      await sleep(pauseMs);
    }
    S.busy = null; S.at = Date.now(); if (Q.length) log('стиснення: файлів', Q.length, '| було', (S.before / 1e6).toFixed(0), 'МБ, стало', (S.after / 1e6).toFixed(0));
  }
  const loop = async () => { try { await run(); } catch (e) { S.err = [Date.now(), '', e.message]; S.busy = null; } setTimeout(loop, everyMs); };
  setTimeout(loop, firstMs);
  return { run, status() { const L = fs.readdirSync(DIR).map(n => n.match(RX)).filter(Boolean), g = L.filter(m => m[3]), d = L.filter(m => m[1] === 'tape').map(m => m[2]).sort(); return { keepDays: KEEP_DAYS, packed: g.length, raw: L.length - g.length, tapeFrom: d[0] || null, sinceStart: { files: S.done, beforeMB: Math.round(S.before / 1e6), afterMB: Math.round(S.after / 1e6) }, busy: S.busy, at: S.at, err: S.err }; } };
}
