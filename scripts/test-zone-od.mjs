// 仅在内存里生成城市。默认测试教程，可加地图编号（例如 bj）检验实际城市和查询用时。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const map = process.argv[2] || 'tutorial';
const root = new URL('../', import.meta.url);
const read = file => fs.readFileSync(new URL(file, root), 'utf8');
const env = vm.createContext({
  console, performance, crypto: globalThis.crypto, atob, btoa, TextEncoder, TextDecoder, setTimeout, clearTimeout,
  setInterval: () => 0, navigator: { hardwareConcurrency: 3, deviceMemory: 4 }, matchMedia: () => ({ matches: false }),
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} }
});
env.window = env;
const load = file => vm.runInContext(read(file), env, { filename: file });
for (const [, file, attrs] of read('index.html').matchAll(/<script src="([^"?]+)(?:\?[^"]*)?"([^>]*)>/g)) {
  if (attrs.includes('application/city-metro-geo') && file !== 'js/geo_' + map + '.js') continue;
  load(file);
  if (file === 'js/save.js') break;
}
const C = env.CM, M = C.Metro, OD = C.ZoneOD;
C.UI = function () {};
for (const name of ['settings', 'corp', 'fleet', 'takeover']) load('js/' + name + '.js');
C.useMap(map);
const g = C.Game.create({ mode: 'free', seed: 20000101, tutorial: map === 'tutorial' });
const m = g.model;
const minute = p => m.hourPeriod.indexOf(p) * 60 + 15;
const maxAt = values => values.reduce((best, value, i) => value > values[best] ? i : best, 0);
const near = (a, b) => assert.ok(Math.abs(a - b) <= Math.max(.001, 1e-5 * Math.abs(b)), a + ' ≠ ' + b);

function check(z, p) {
  const dt = m.dayType, P = m.resultsFor(dt).per[p];
  const [all, metro, car] = ['all', 'metro', 'car'].map(mode => {
    const q = OD.query(m, z, minute(p), mode);
    assert.ok(q.ready);
    assert.equal(q.z, z);
    assert.equal(q.mode, mode);
    assert.equal(q.period, p);
    assert.equal(q.dayType, dt);
    assert.equal(q.key, OD.key(m, minute(p) + 1));
    assert.ok(q.items.length <= 5 && new Set(q.items.map(d => d.z)).size === q.items.length);
    assert.equal(q.items.length > 0, q.total > 0);
    assert.ok(q.items.reduce((s, d) => s + d.share, 0) <= 1 + 1e-6);
    q.items.forEach((d, i) => {
      assert.ok(d.z !== z && d.z >= 0 && d.z < m.Z);
      assert.equal(d.x, m.zCx[d.z]);
      assert.equal(d.y, m.zCy[d.z]);
      assert.ok(d.value > 0 && (!i || d.value <= q.items[i - 1].value));
      near(d.share, d.value / q.total);
    });
    return q;
  });
  near(all.total, P.zTrips[z]);
  near(metro.total, P.zMetro[z]);
  assert.ok(car.total >= 0 && car.total + metro.total <= all.total + .001);
  return { all, metro, car };
}

m.setDayType('wd');
const am = minute(0), initial = m.ctxs.wd.per[0], busy = maxAt(initial.zTrips);
const start = performance.now();
const sample = check(busy, 0);
console.log(map, 'zones', m.Z, 'stations', m.net.N, 'peak zone', busy, 'query ms', (performance.now() - start).toFixed(2));
assert.ok(sample.all.total > 0 && sample.car.total > 0);
assert.equal(sample.all.items.length, 5);
if (map === 'tutorial') {
  assert.equal(sample.metro.total, 0);
  // 无地铁时独立汇总六个目的的工作日去程与返程，与查询的目的地及其顺序对照。
  const expected = new Float64Array(m.Z), od = m.od;
  for (let i = 0; i < m.Z; i++) for (let k = od.start[i]; k < od.start[i + 1]; k++) {
    const j = m.fn.hostZ[od.dest[k]];
    if (i !== busy && j !== busy) continue;
    for (const [t, name] of C.TRIP_KEYS.entries()) {
      const split = C.CFG.trips.split.wd[name];
      expected[i === busy ? j : i] += od.t[t][k] * (i === busy ? split.o[0] : split.r[0]) / m.pHours[0];
    }
  }
  const order = Array.from(expected.keys()).sort((a, b) => expected[b] - expected[a]);
  sample.all.items.forEach((d, i) => {
    assert.equal(d.z, order[i]);
    near(d.value, expected[d.z]);
  });
  const lay = od.skim;
  const cars = initial.peakCars.subarray(lay.start[busy], lay.start[busy + 1]);
  near(sample.car.total, cars.reduce((a, b) => a + b, 0) * m.params().occ);
  const stops = [];
  for (let y = 6; y < g.city.H - 4 && !stops.length; y++) {
    const row = [[11, y], [16, y], [21, y], [16, y + 5], [16, y - 5]];
    if (row.every(([x, y]) => M.checkSite(g.city, x, y, 'underground').ok)) stops.push(...row);
  }
  assert.equal(stops.length, 5);
  g.edit(n => {
    const l1 = M.newLine(n), l2 = M.newLine(n);
    const ids = stops.map(([x, y]) => M.addStation(n, x, y, { size: 'M', type: 'underground' }, g.city));
    for (const [l, a, b] of [[l1, 0, 1], [l1, 1, 2], [l2, 3, 1], [l2, 1, 4]]) {
      assert.ok(M.addSegment(n, l, ids[a], ids[b], [], 'underground').id);
    }
  });
  assert.ok(g.confirmDraft().ok);
  assert.equal(OD.query(m, busy, am).ready, false);
  m.solveNow(5);
  assert.notEqual(OD.key(m, am), sample.all.key);
  assert.ok(m.ctxs.wd.per[0].zMetro.some(v => v > 0));
}

const z = maxAt(m.ctxs.wd.per[0].zMetro.some(v => v > 0) ? m.ctxs.wd.per[0].zMetro : m.ctxs.wd.per[0].zTrips);
const split = m.splitZoneOD, P = m.ctxs.wd.per[0];
const before = [P.zTrips, P.zMetro, P.peakCars, P.skimT, P.stIn, P.desTot, P.desMetro].map(a => [a, a.slice()]);
let calls = 0;
m.splitZoneOD = function (p, period, rows, ...args) {
  calls++;
  for (const row of rows) {
    assert.equal(row.dir ? m.fn.hostZ[m.od.dest[row.k]] : row.i, z);
    assert.notEqual(row.z, z);
  }
  return split.call(this, p, period, rows, ...args);
};
OD.clear(m);
const q = check(z, 0);
assert.equal(OD.query(m, z, am + 10), q.all);
assert.equal(calls, 1);
OD.clear(m);
check(z, 0);
assert.equal(calls, 2);
assert.notEqual(OD.key(m, minute(1)), q.all.key);
for (const p of [1, 2, 3]) check(z, p);
m.setDayType('we');
assert.notEqual(OD.key(m, am), q.all.key);
for (const p of [0, 1, 2, 3]) check(z, p);
assert.equal(calls, 9);
for (const [a, b] of before) assert.deepEqual(a, b);
delete m.splitZoneOD;
const empty = m.ctxs.we.per[0].zTrips.indexOf(0);
if (empty >= 0) assert.equal(check(empty, 0).all.items.length, 0);
assert.equal(OD.query(m, -1, am).ready, false);
assert.equal(OD.query(m, m.Z, am).ready, false);
console.log('PASS single-zone OD totals, direction, ranking, filters, period changes and cache isolation');
