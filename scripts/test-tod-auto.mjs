// No browser, sound modules, player files or persistent storage. Use the same
// simulation scripts and map settings as the iPad build.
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
const C = scope.CM, M = C.Metro, T = C.TOD;
C.UI = function () {};
for (const name of ['settings', 'corp', 'fleet', 'takeover']) load('js/' + name + '.js');
C.useMap('tutorial');
const copy = o => JSON.parse(JSON.stringify(o));
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, a + ' != ' + b);
const policy = (years = [6, 6, 6], reserve = 10000) => ({ enabled: true, years, reserve });
const price = level => T.cost(level, 2000, 'M', false);
const net = (level, flow) => T.stationDaily(level, flow, false, 2000) * 30.4 - T.stationCost(level, 2000, 'M', false) * 30.4;
const plans = (g, cfg = g.econ.todAuto) => T.planAuto(g, cfg);
const levels = g => Object.values(g.net.stations).map(s => s.tod || 0);

// A small controllable weekly average, with the real finance and logging code.
function network(flows) {
  const g = new C.Game();
  g.clock = { y: 2000, m: 1, d: 1 };
  g.econ = new C.Economy('challenge', 2000, 1);
  g.econ.todAuto = policy();
  g.econ.funds = 2e6;
  g.net = M.empty();
  const stations = flows.map((_, i) => {
    const id = 's' + i;
    return g.net.stations[id] = { id, name: id, size: 'M', x: i, y: 0 };
  });
  g.compiled = { stations, net: g.net, sIndex: new Map(stations.map((s, i) => [s.id, i])),
    serviced: flows.map(() => true), stationLines: flows.map(() => new Set(['a'])) };
  g.model = { net: { C: g.compiled }, dailyStale: false, trafficReady: () => true,
    stDaily: { inn: flows, out: flows.map(() => 0), xfer: flows.map(() => 0) } };
  return g;
}

{
  const g = network([40000]);
  const save = copy(g.econ.serialize());
  delete save.todAuto;
  for (const unsafe of [undefined, { ...policy(), enabled: 'yes' }, policy([6, null, 6]), policy([6]), policy([6, 6, 6], -1)]) {
    g.econ = C.Economy.restore({ ...copy(save), todAuto: unsafe }, g.clock);
    assert.equal(g.econ.todAuto.enabled, false);
    T.runAuto(g);
    assert.deepEqual(levels(g), [0]);
    assert.equal(g.econ.funds, save.funds);
  }
  console.log('PASS old and malformed saves do not opt into purchases');
}

{
  const g = network([10000, 20000, 40000, 100, 40000, 40000, 40000, 40000]);
  g.compiled.serviced[4] = false;
  g.net.stations.s5.tod = 3;
  g.net.stations.s6.tod = 1;
  g.draft = { net: copy(g.net) };
  delete g.draft.net.stations.s7;
  const before = copy([g.net, g.draft, g.econ, g.events]);
  const q = plans(g);
  assert.deepEqual(copy([g.net, g.draft, g.econ, g.events]), before);
  assert.equal(q.stations, 4);
  assert.equal(q.items.length, 8);
  near(q.cost, price(1) + price(2) + price(3) + price(3) - price(1));
  near(q.gain, net(1, 10000) + net(2, 20000) + net(3, 40000) * 2 - net(1, 40000));
  assert.deepEqual(Array.from(plans(g, policy([6, 0, 6])).items, i => i.level), [1, 1, 1]);
  assert.deepEqual(Array.from(plans(g, policy([0, 6, 6])).items, i => i.level), [2, 3]);
  T.runAuto(g);
  assert.deepEqual(levels(g), [1, 2, 3, 0, 0, 3, 3, 0]);
  assert.equal(g.draft.net.stations.s7, undefined);
  near(g.econ.cur.construction, q.cost);
  near(g.econ.funds, 2e6 - q.cost);
  assert.equal(g.econ.built || 0, 0);
  console.log('PASS incremental net earnings, independent stage limits, serviced and retained stations only');
}

{
  // The displayed rounded duration must not replace the exact comparison.
  const g = network([10000]);
  g.net.stations.s0.tod = 1;
  g.model.stDaily.out[0] = 8000;
  g.model.stDaily.xfer[0] = 2000;
  const cost = price(2) - price(1), gain = net(2, 20000) - net(1, 20000);
  const years = cost / (gain * 12);
  assert.equal(plans(g, policy([0, years - 1e-5, 6])).items.length, 0);
  const q = plans(g, policy([0, years, 6]));
  assert.equal(q.items.length, 1);
  near(q.items[0].pay, years);
  near(q.gain, gain);
  near(q.cost, cost);
  g.model.dailyStale = true;
  assert.equal(plans(g).items.length, 0);
  g.model.dailyStale = false;
  g.econ.overdue = 1;
  T.runAuto(g);
  assert.deepEqual(levels(g), [1]);
  assert.equal(g.econ.todAuto.last.reason, 'overdue');
  console.log('PASS exact inclusive payback, no stale-flow or overdue purchases');
}

{
  const g = network([40000, 10000, 20000]), e = g.econ;
  g.net.stations.s0.size = 'L';
  e.todAuto = policy([6, 0, 0]);
  e.capex = price(1) / 2;
  e.funds = 10000 + price(1) / 2 + 1;
  const q = plans(g);
  assert.equal(q.limited, 2);
  assert.equal(q.items.length, 1);
  assert.equal(q.items[0].id, 's2', 'Skip unaffordable first choice, then fund best affordable station');
  T.runAuto(g);
  assert.equal(e.capex, 0);
  near(e.funds, 10001);
  near(e.cur.capexUse, price(1) / 2);
  e.funds = 2e6;
  T.runAuto(g);
  assert.deepEqual(levels(g), [0, 0, 1]);
  const h = network([40000]);
  h.econ.capex = price(1);
  h.econ.funds = 9999;
  assert.equal(plans(h).items.length, 0);
  h.econ.funds = 10000;
  T.runAuto(h);
  assert.deepEqual(levels(h), [1]);
  near(h.econ.funds, 10000);
  assert.equal(h.econ.capex, 0);
  console.log('PASS reserve, dedicated funds, affordable ranking and same-month guard');
}

{
  const g = network([40000]);
  g.econ = new C.Economy('free', 2000, 1);
  g.econ.todAuto = policy();
  T.runAuto(g);
  assert.deepEqual(levels(g), [3]);
  assert.equal(g.econ.funds, 0);
  assert.equal(g.econ.flow.length, 0);
  const failed = network([40000]);
  failed.econ.failed = { reasons: ['lost'] };
  T.runAuto(failed);
  assert.deepEqual(levels(failed), [0]);
  console.log('PASS free mode leaves cash untouched and failed games stop investing');
}

{
  const g = network([40000, 20000, 10000]), e = g.econ;
  g.city = { regionAt: x => ({ account: x === 1 ? 'fs' : 'gz' }) };
  e.todAuto = policy([6, 0, 0]);
  e.funds = 20000 + price(1) + 1;
  e.capex = price(1);
  const A = e.cityAccounts = { active: 'gz', cash: { gz: 10001 + price(1), fs: 10000 },
    capital: { gz: 0, fs: e.capex }, cur: { gz: { build: 0 }, fs: { build: 0 } } };
  const before = copy(A);
  const q = plans(g);
  assert.equal(q.stations, 2);
  near(q.capex, e.capex);
  assert.deepEqual(copy(A), before);
  T.runAuto(g);
  assert.deepEqual(levels(g), [1, 1, 0]);
  near(A.cash.gz, 10001);
  near(A.cash.fs, 10000);
  near(A.cur.gz.build, price(1));
  near(A.cur.fs.build, price(1));
  near(e.funds, A.cash.gz + A.cash.fs);
  near(e.capex, 0);
  console.log('PASS two-city spending and reserve follow the station rather than the active ledger');
}

{
  const g = network(Array(500).fill(40000));
  T.runAuto(g);
  assert.equal(g.econ.todAuto.last.stations, 500);
  assert.ok(levels(g).every(l => l === 3));
  near(g.econ.cur.construction, 500 * price(3));
  assert.equal(g.events.length, 1);
  assert.equal(g.econ.flow.length, 1);
  console.log('PASS 500 stations with one aggregate transaction and event');
}

// Exercise real construction, monthly settlement, retry, undo, restore and
// fast-forward. Only the station passenger totals are fixed at the debt step.
function setFlows(g, flow) {
  const sd = g.model.stDaily;
  sd.inn.fill(flow);
  sd.out.fill(0);
  sd.xfer.fill(0);
}
function setMonthFlows(g, flows) {
  const first = g.ym() + 1, debt = g.econ.serviceDebt;
  g.econ.serviceDebt = function (y, m) {
    debt.call(this, y, m);
    setFlows(g, flows[g.ym() - first]);
  };
}
{
  const g = C.Game.create({ mode: 'challenge', seed: 20000101, tutorial: true });
  const e = g.econ, type = 'underground', xs = [11, 16, 21], rows = [];
  assert.equal(e.todAuto.enabled, false);
  e.funds = 2e6;
  for (let y = 6; y < g.city.H - 4 && rows.length < 2; y++) {
    if (rows.length && y - rows[0] < 6) continue;
    if (xs.every(x => M.checkSite(g.city, x, y, type).ok)) rows.push(y);
  }
  assert.equal(rows.length, 2);
  const { stops } = g.edit(n => {
    const line = M.newLine(n, '试验线');
    const stops = xs.map(x => M.addStation(n, x, rows[0], { size: 'M', type }, g.city));
    for (let i = 1; i < stops.length; i++) M.addSegment(n, line, stops[i - 1], stops[i], [], type);
    return { stops };
  });
  assert.ok(g.confirmDraft().ok);
  g.model.solveNow(1);
  const { future } = g.edit(n => ({ future: M.addStation(n, 11, rows[1], { size: 'M', type }, g.city) }));
  g.edit(n => { M.setHall(n.stations[future], 'L'); });
  assert.ok(g.undo());
  assert.ok(g.draft.undo.length && g.draft.redo.length);

  e.bonds.push({ id: 'test', kind: 'local', amount: 10000, rate: 0.01, term: 3, paidYears: 2,
    ym0: g.ym() - 35, issued: [1997, 2] });
  e.todAuto = policy();
  setMonthFlows(g, [10000]);
  const monthGen = g.monthGen, start = g.ym(), interrupt = Error('simulated interruption before commit');
  let attempts = 0, investments = 0;
  g.on('todInvested', () => investments++);
  g.monthGen = function* () {
    const complete = yield* monthGen.call(this);
    if (++attempts === 1) throw interrupt;
    return complete;
  };
  g.clock.d = C.U.daysInMonth(g.clock.y, g.clock.m);
  e.cur.days = g.clock.d - 1;
  const settle = g.settleDay(true);
  let complete;
  scope.console = { ...console, warn: (...args) => { if (!args.includes(interrupt)) console.warn(...args); } };
  try {
    for (let i = 0; i < 20000 && !complete; i++) complete = settle.next().done;
  } finally { scope.console = console; }
  assert.ok(complete);
  assert.equal(attempts, 2);
  assert.equal(investments, 1);
  assert.equal(e.cur.principal, 10000);
  assert.equal(e.cur.interest, 100);
  assert.equal(e.flow.at(-1).kind, 'build');
  near(e.cur.construction, 3 * price(1));
  near(g.history.at(-1).funds, e.funds);
  assert.equal(e.todAuto.last.ym, start + 1);
  assert.deepEqual(levels(g), [1, 1, 1]);
  const assertDraft = () => {
    for (const id of stops) assert.equal(g.draft.net.stations[id].tod, 1);
    assert.ok(!g.draft.net.stations[future]?.tod);
  };
  assertDraft();
  assert.ok(g.redo());
  assertDraft();
  assert.ok(g.undo() && g.undo());
  assertDraft();
  assert.ok(g.redo());
  assertDraft();
  console.log('PASS interrupted settlement retries once, pays debt first and preserves upgrades through draft history');

  const saved = copy(g.serialize()), loaded = C.Game.restore(saved);
  assert.deepEqual(copy(loaded.econ.todAuto), copy(e.todAuto));
  setFlows(loaded, 40000);
  T.runAuto(loaded);
  assert.deepEqual(levels(loaded), [1, 1, 1]);
  near(loaded.econ.funds, e.funds);
  setMonthFlows(loaded, [20000, 40000]);
  const reports = [];
  loaded.on('month', () => reports.push(levels(loaded)));
  assert.ok(loaded.startJump(2));
  for (let i = 0; i < 5000 && loaded.jumping; i++) loaded.stepJump();
  assert.ok(!loaded.jumping && !loaded.settlementError, loaded.settlementError?.stack);
  assert.deepEqual(reports, [[2, 2, 2], [3, 3, 3]]);
  assert.equal(loaded.econ.todAuto.last.ym, start + 3);
  near(loaded.econ.ledger.at(-1).construction, 3 * (price(2) - price(1)));
  near(loaded.econ.cur.construction, 3 * (price(3) - price(2)));
  console.log('PASS save/restore guard and one upgrade round per month during fast-forward');
}
