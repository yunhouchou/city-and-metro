// In-memory tutorial cities only. Never load the player profile or audio modules.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);
const read = file => fs.readFileSync(new URL(file, root), 'utf8');
const scope = vm.createContext({
  console, performance, crypto: globalThis.crypto, atob, btoa, TextEncoder, TextDecoder, setTimeout, clearTimeout,
  navigator: { hardwareConcurrency: 2 }, matchMedia: () => ({ matches: false }),
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} }
});
scope.window = scope;
const load = file => vm.runInContext(read(file), scope, { filename: file });
for (const [, file, attrs] of read('index.html').matchAll(/<script src="([^"?]+)(?:\?[^"]*)?"([^>]*)>/g)) {
  if (attrs.includes('application/city-metro-geo')) continue;
  load(file);
  if (file === 'js/save.js') break;
}
const C = scope.CM, M = C.Metro;
C.UI = function () {};
C.UI.fareText = fare => String(fare.flat);
for (const name of ['settings', 'corp', 'fleet', 'takeover']) load('js/' + name + '.js');
C.useMap('tutorial');
const copy = o => JSON.parse(JSON.stringify(o));
const near = (a, b, eps = 1e-6) => assert.ok(Number.isFinite(a) && Math.abs(a - b) <= eps, a + ' != ' + b);
const make = mode => C.Game.create({ mode, seed: 20000101, tutorial: true });
const date = g => [g.clock.y, g.clock.m, g.clock.d];
const years = g => Array.from(g.annual.years, r => r.y);
function settle(g) {
  const gen = g.settleDay(true);
  for (let i = 0; i < 20000; i++) if (gen.next().done) return;
  assert.fail('Settlement did not finish');
}
function jump(g, count) {
  assert.ok(g.startJump(count));
  for (let i = 0; g.jumping && i < 10000; i++) g.stepJump();
  assert.ok(!g.jumping && !g.settlementError && !g.econ.failed, g.settlementError?.stack);
}
const profit = r => (r.fare || 0) + (r.commerce || 0) + (r.ppp || 0) - (r.pppOut || 0)
  - (r.ops || 0) - (r.todCost || 0) - (r.interest || 0) - (r.penalty || 0);
function regionTotals(city) {
  const totals = city.regions.map(() => 0);
  for (let i = 0; i < city.N; i++) totals[city.region[i]] += city.pop[i] + city.jobs[i];
  return totals;
}

// A failed December settlement must not create an archive entry or count the day twice.
{
  const g = make('free');
  assert.equal(g.annual.v, 1);
  jump(g, 11);
  while (g.clock.d < 31) settle(g);
  assert.deepEqual(date(g), [2000, 12, 31]);
  assert.deepEqual(years(g), []);
  const before = copy(g.annual);
  C.Annual.preview(g);
  assert.deepEqual(copy(g.annual), before);
  const partial = copy(g.serialize());
  delete partial.annual;
  partial.econ.cur.ppp = 9876;
  const month = g.monthGen, fault = Error('year-end retry fixture');
  let attempts = 0;
  g.monthGen = function* () {
    const ok = yield* month.call(this);
    if (++attempts === 1) throw fault;
    return ok;
  };
  scope.console = { ...console, warn: (...args) => { if (!args.includes(fault)) console.warn(...args); } };
  try { settle(g); } finally { scope.console = console; }
  assert.equal(attempts, 2);
  assert.deepEqual(date(g), [2001, 1, 1]);
  assert.deepEqual(years(g), [2000]);
  const r = g.annual.years[0];
  assert.equal(r.days, 366);
  assert.equal(r.months.length, 12);
  for (const k of ['km', 'stations', 'lines', 'newStations', 'riders', 'share']) assert.equal(r[k], 0, k);
  for (const k of ['busy', 'newLine', 'profit', 'loss', 'growth']) assert.equal(r.awards[k], null, k);
  console.log('PASS empty network, preview, leap year and December settlement retry');

  const save = copy(g.serialize()), restored = C.Game.restore(copy(save));
  assert.deepEqual(copy(restored.annual.years), copy(g.annual.years));
  jump(restored, 24);
  assert.deepEqual(years(restored), [2000, 2001, 2002]);
  assert.deepEqual(Array.from(restored.annual.years, item => item.days), [366, 365, 365]);
  assert.deepEqual(copy(restored.annual.years[0]), copy(r));
  delete save.annual;
  const old = C.Game.restore(save);
  assert.equal(old.annual.v, 1);
  assert.deepEqual(years(old), [2000]);
  assert.ok(old.annual.years[0].legacy);
  assert.equal(old.annual.years[0].km, undefined);
  assert.ok(!old.annual.years[0].awards.busy);
  settle(old);
  assert.deepEqual(date(old), [2001, 1, 2]);
  console.log('PASS independent archived years after save, two-year jump and legacy import');

  const lastDay = C.Game.restore(partial);
  assert.equal(C.Annual.preview(lastDay).days, 0);
  near(C.Annual.preview(lastDay).profit, 0);
  lastDay.econ.cur.ppp += 123;
  const sample = C.Annual.capture(lastDay);
  settle(lastDay);
  C.Annual.commit(lastDay, sample);
  assert.deepEqual(years(lastDay), [2000]);
  const one = lastDay.annual.years[0];
  assert.equal(one.days, 1);
  assert.equal(one.partial, true);
  assert.deepEqual(copy(one.from), [12, 31]);
  assert.equal(one.months[10].riders, null);
  assert.equal(one.months[11].days, 1);
  near(one.profit, 123);
  assert.equal(lastDay.annual.current.days, 0);
  console.log('PASS partial year excludes prior receipts, missing months, and duplicate year-end notification');
}

// Construct an opening network exactly as a map would. Two inherited lines share
// one physical section in reverse. Add a player line and a disconnected station.
function railway() {
  const p = ['甲站', 11, 6], q = ['乙站', 16, 6], r = ['丙站', 21, 6], s = ['丁站', 26, 6];
  C.DATA.initialNetwork = { year: 2000, lines: [
    { name: '既有甲线', stations: [p, q, r] }, { name: '既有乙线', stations: [s, r, q] }
  ] };
  let g;
  try { g = make('challenge'); } finally { delete C.DATA.initialNetwork; }
  g.econ.funds = 2e6;
  const type = 'underground', xs = [11, 16, 21, 26];
  const y = Array.from({ length: g.city.H - 15 }, (_, i) => i + 11)
    .find(y => xs.every(x => M.checkSite(g.city, x, y, type).ok));
  assert.ok(y);
  const result = g.edit(n => {
    const line = M.newLine(n, '新线');
    const ids = xs.map(x => M.addStation(n, x, y, { size: 'M', type }, g.city));
    for (let i = 1; i <= 2; i++) M.addSegment(n, line, ids[i - 1], ids[i], [], type);
    return { line, ids };
  });
  assert.ok(!result.error, result.error);
  const commit = g.confirmDraft();
  assert.ok(commit.ok, commit.reason);
  g.model.solveNow(2);
  assert.equal(g.compiled.stations.length, 8);
  assert.equal(g.compiled.segs.size, 6);
  return { g, line: result.line };
}

{
  let { g, line } = railway();
  const base = regionTotals(g.city);
  let metro = 0, trips = 0, time = 0, commuters = 0;
  const byLine = new Map(), byStation = new Map();
  for (let i = 0; i < 366; i++) {
    if (i === 177) {
      const prev = copy(g.annual);
      g = C.Game.restore(copy(g.serialize()));
      assert.deepEqual(years(g), []);
      assert.equal(g.annual.current.days, prev.current.days);
    }
    if (i === 365) {
      assert.deepEqual(date(g), [2000, 12, 31]);
      // Operating profit includes contracts and financing costs, but excludes
      // construction, grants, rewards, debt principal and vehicle disposals.
      Object.assign(g.econ.cur, { ppp: 120, pppOut: 11, interest: 13, penalty: 3, principal: 140,
        commerce: 30, todCost: 6, reward: 100, fleetSale: 500, construction: 10000 });
    }
    const dt = g.dayType(), d = g.model.dailyFor(dt);
    metro += d.metro; trips += d.trips;
    if (dt === 'wd') { time += d.commTime; commuters += d.commTrips; }
    const f = C.Finance.forDay(g, dt);
    assert.ok(f.ready);
    for (const a of f.stations) byStation.set(a.name, (byStation.get(a.name) || 0) + a.flow);
    for (const a of f.lines) {
      const old = byLine.get(a.lid) || { name: a.L.name, riders: 0, net: 0 };
      old.riders += a.riders; old.net += a.net; byLine.set(a.lid, old);
    }
    if (i !== 365) settle(g);
  }
  const end = regionTotals(g.city);
  const maxRegion = end.map((v, i) => ({ name: g.city.regions[i].name, value: v - base[i] }))
    .sort((a, b) => b.value - a.value)[0];
  assert.deepEqual(years(g), []);
  settle(g);
  assert.deepEqual(years(g), [2000]);
  const r = g.annual.years[0], awards = r.awards;
  assert.equal(r.days, 366);
  assert.equal(r.stations, 7);
  assert.equal(r.lines, 3);
  assert.equal(r.newStations, 3);
  near(r.km, 5 * 5 * C.CFG.CELL_M / 1000);
  near(r.riders, metro / 366);
  near(r.share, metro / trips);
  near(r.commute, time / commuters);
  const ledger = g.econ.ledger.filter(row => row.y === 2000);
  assert.equal(ledger.length, 12);
  near(r.profit, ledger.reduce((sum, row) => sum + profit(row), 0));
  console.log('PASS physical shared mileage, inherited vs new stations, weighted annual indicators and ledger');

  const [busy, visits] = Array.from(byStation).sort((a, b) => b[1] - a[1])[0];
  assert.equal(awards.busy.name, busy);
  near(awards.busy.value, visits);
  assert.equal(awards.newLine.name, '新线');
  near(awards.newLine.value, byLine.get(line).riders / 366);
  assert.equal(awards.growth, null);
  assert.equal(awards.region.name, maxRegion.name);
  near(awards.region.value, maxRegion.value, 1);
  const lines = Array.from(byLine.values()).sort((a, b) => b.net - a.net);
  for (const [key, best] of [['profit', lines[0].net > 0 && lines[0]], ['loss', lines.at(-1).net < 0 && lines.at(-1)]]) {
    if (!best) assert.equal(awards[key], null);
    else { assert.equal(awards[key].name, best.name); near(awards[key].value, best.net); }
  }
  console.log('PASS busiest station, year-end regional development, net line earnings and new line');

  const old = copy(r), restored = C.Game.restore(copy(g.serialize())), day = C.Finance.forDay;
  // Keep real settlement and set deterministic line totals to exercise both
  // award signs and a known 50% growth rate across a leap/non-leap boundary.
  C.Finance.forDay = function (game, dt) {
    const f = day(game, dt);
    return { ...f, lines: f.lines.map(a => ({ ...a,
      riders: byLine.get(a.lid).riders / 366 * (a.lid === line ? 1.5 : 0.9),
      net: a.lid === line ? 10 : a.L.name === '既有甲线' ? -5 : 0 })) };
  };
  try { jump(restored, 12); } finally { C.Finance.forDay = day; }
  assert.deepEqual(years(restored), [2000, 2001]);
  assert.deepEqual(copy(restored.annual.years[0]), old);
  const report = restored.annual.years[1], a = report.awards;
  assert.equal(a.newLine, null);
  assert.equal(report.newStations, 0);
  assert.equal(a.growth.name, '新线');
  near(a.growth.value, 0.5);
  assert.equal(a.profit.name, '新线');
  near(a.profit.value, 3650);
  assert.equal(a.loss.name, '既有甲线');
  near(a.loss.value, -1825);
  console.log('PASS growth and positive/negative awards across restored years');
}
