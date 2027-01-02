import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { judge, whereAmI, onTrack, plan, dist, LIMIT } from '../site/gps.js';
import { decide } from '../site/decide.js';
import { TRACK, STOPS } from '../site/route.js';

const NOW = 1_800_000_000_000;
const shots = (ps, o = {}) => ps.map((p, i) => ({ lat: p[0], lon: p[1], acc: o.acc ?? 20, t: NOW - (ps.length - 1 - i) * (o.step ?? 2500) - (o.old ?? 0) }));
const same = p => [p, p, p];
const at = km => { let run = 0; for (let i = 1; i < TRACK.length; i++) { const l = dist(TRACK[i - 1], TRACK[i]); if (run + l >= km) { const k = (km - run) / l; return [0, 1].map(j => TRACK[i - 1][j] + (TRACK[i][j] - TRACK[i - 1][j]) * k); } run += l; } return TRACK.at(-1); };
const LIUBOML = [51.22601, 24.03727], KOVEL = [51.218081, 24.707714];

test('справжня точка: поїзд за розкладом і з запізненням', () => {
  for (const wait of [0, 30, 120, 400]) for (let km = 5; km < 419; km += 7) {
    const p = plan(onTrack(at(km)).km), g = judge(shots(same(at(km))), NOW, Math.round(p.d) + wait);
    assert.equal(g.ok, true, `км ${km}, +${wait}: ${g.why}`);
    assert.ok(Math.abs((Math.round(p.d) + wait) - g.d - wait) <= 1);
  }
});
test('поїзд на ходу 120 км/год не здається стрибком', () => {
  const g = judge(shots([at(200), at(200.083), at(200.167)], { acc: 8 }), NOW, 100); assert.equal(g.ok, true, g.why);
});
test('підміна: точка далеко від колії', () => {
  for (const p of [[55.75, 37.6], [49.84, 23.99], [50.4403, 30.4886], [50.7593, 25.3424], [50.25465, 28.658667], [0, 0], [-12, -77]])
    assert.equal(judge(shots(same(p)), NOW, 220).why, 'off', String(p));
});
test('підміна: одна точка з трьох утекла', () => {
  assert.equal(judge(shots([at(360), [55.75, 37.6], at(360)]), NOW, 240).ok, false);
});
test('підміна: стрибок уздовж самої колії', () => {
  assert.equal(judge(shots([at(300), at(330), at(360)]), NOW, 240).why, 'jump');
});
test('підміна між двома натисканнями: за хвилину проїхав 60 км або поїхав назад', () => {
  const k = onTrack(at(300)).km;
  assert.equal(judge(shots(same(at(360))), NOW, 300, { km: k, t: NOW - 60e3 }).why, 'jump');
  assert.equal(judge(shots(same(at(280))), NOW, 300, { km: k, t: NOW - 600e3 }).why, 'jump');
  assert.equal(judge(shots(same(at(330))), NOW, 300, { km: k, t: NOW - 25 * 60e3 }).ok, true);
});
test('точка на колії, але поїзд не міг там бути о цій годині', () => {
  assert.equal(judge(shots(same([51.1412, 23.494])), NOW, 300).why, 'early');
  assert.equal(judge(shots(same(KOVEL)), NOW, 100).why, 'early');
  assert.equal(judge(shots(same(KOVEL)), NOW, 206 + 700).why, 'late');
});
test('глушіння: нема сигналу, стара або груба точка, порожні числа', async () => {
  assert.equal(judge([], NOW, 220).why, 'none');
  assert.equal(judge(shots(same(KOVEL), { old: 10 * 60e3 }), NOW, 220).why, 'old');
  assert.equal(judge(shots(same(KOVEL), { old: -10 * 60e3 }), NOW, 220).why, 'old');
  assert.equal(judge(shots(same(KOVEL), { acc: 20000 }), NOW, 220).why, 'weak');
  assert.equal(judge(shots(same([NaN, 24])), NOW, 220).why, 'none');
  const fail = code => ({ getCurrentPosition: (a, b) => b({ code }) }), nap = async () => {};
  assert.equal((await whereAmI(() => 220, fail(1), nap)).why, 'denied');
  assert.equal((await whereAmI(() => 220, fail(2), nap)).why, 'none');
  assert.equal((await whereAmI(() => 220, fail(3), nap)).why, 'none');
  assert.equal((await whereAmI(() => 220, null, nap)).why, 'none');
});
test('правило 1: відповідь не містить координат і відстані', async () => {
  const geo = { getCurrentPosition: ok => ok({ coords: { latitude: LIUBOML[0], longitude: LIUBOML[1], accuracy: 15 }, timestamp: Date.now() }) };
  const g = await whereAmI(() => 300, geo, async () => {});
  assert.equal(g.ok, true); assert.deepEqual(Object.keys(g).sort(), ['a', 'd', 'next', 'ok', 'stop', 'tol']);
  assert.doesNotMatch(JSON.stringify(g), /51\.2|24\.0|km|lat|lon/);
});
test('правило 1: у коді нема чим надіслати або записати місце', () => {
  const gps = fs.readFileSync(new URL('../site/gps.js', import.meta.url), 'utf8').replace(/\/\/.*$/gm, '');
  assert.doesNotMatch(gps, /fetch|XMLHttp|Beacon|WebSocket|EventSource|Storage|indexedDB|cookie|postMessage|document|location\.(?!)|console/);
  const app = fs.readFileSync(new URL('../site/app.js', import.meta.url), 'utf8').replace(/\/\/.*$/gm, '');
  assert.doesNotMatch(app, /fetch\(|XMLHttp|Beacon|WebSocket|EventSource|latitude|longitude|coords|geolocation/);
  for (const f of ['index.html']) assert.match(fs.readFileSync(new URL('../site/' + f, import.meta.url), 'utf8'), /connect-src 'none'/);
});
test('рішення', () => {
  const A = 514;
  assert.equal(decide({ lo: 0, hi: 0, now: 300, A }).state, 'ok');
  assert.equal(decide({ lo: 16, hi: 16, now: 300, A }).state, 'ok');
  assert.equal(decide({ lo: 17, hi: 17, now: 300, A }).state, 'act');
  assert.equal(decide({ lo: 5, hi: 20, now: 300, A }).state, 'edge');
  assert.equal(decide({ lo: 60, hi: 60, now: 514, A }).state, 'go');
  assert.equal(decide({ lo: 60, hi: 60, now: 300, A }).safe.t, 752);
  assert.equal(decide({ lo: 250, hi: 250, now: 300, A }).safe.t, 1000);
  assert.equal(decide({ lo: 700, hi: 700, now: 300, A }).safe, null);
  // Дорогуськ, стоїть: рушити треба до 07:59, бо 07:59 + 25 хв + 10 хв = 08:34
  const r = decide({ lo: 0, hi: 67, now: 450, A, d: 463 }); assert.equal(r.state, 'edge'); assert.equal(r.leave, 479);
  assert.equal(decide({ lo: 200, hi: 200, now: 300, A: 752 }).state, 'ok');
});
test('офлайн-набір містить усі файли сторінки', () => {
  const dir = new URL('../site/', import.meta.url), sw = fs.readFileSync(new URL('sw.js', dir), 'utf8');
  const all = [...fs.readdirSync(dir).filter(f => f.includes('.') && !['sw.js', 'index.html'].includes(f)), ...fs.readdirSync(new URL('f/', dir)).filter(f => f.endsWith('woff2')).map(f => 'f/' + f)];
  for (const f of all) assert.ok(sw.includes(`'${f}'`), f);
});
