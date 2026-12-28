// A fresh tutorial map with a finite budget. No DOM, player storage or sound modules.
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
for (const name of ['settings', 'corp', 'fleet', 'takeover']) load('js/' + name + '.js');
C.useMap('tutorial');
let g = C.Game.create({ mode: 'challenge', seed: 20000101, tutorial: true });
const budget = amount => {
  const delta = amount - g.econ.funds;
  if (delta > 0) g.econ.income('reward', delta);
  else g.econ.spend('ops', -delta);
  assert.ok(C.Economy.isConsistent(g.econ));
};
budget(2000000);
const type = 'underground', rows = [];
for (let y = 6; y < g.city.H - 4 && rows.length < 2; y++) {
  if (rows.length && y - rows[0] < 6) continue;
  if ([11, 16, 21].every(x => M.checkSite(g.city, x, y, type).ok)) rows.push(y);
}
assert.equal(rows.length, 2);
const copy = value => JSON.parse(JSON.stringify(value));
const funds = () => g.econ.funds + g.econ.capex;
const edit = fn => {
  const result = g.edit(fn);
  assert.ok(!result.error, result.error);
  return result;
};
const seed = copy(g.serialize());
const reset = () => { g = C.Game.restore(copy(seed)); };
const same = (a, b) => assert.deepEqual(copy(a), copy(b));
const near = (a, b) => assert.ok(Math.abs(a - b) < .001, a + ' ≠ ' + b);
const station = (net, x, y) => M.addStation(net, x, y, { size: 'M', type }, g.city);
function line(y, name) {
  return edit(n => {
    const l = M.newLine(n, name);
    const stops = [11, 16, 21].map(x => station(n, x, y));
    const legs = stops.slice(1).map((to, i) => M.addSegment(n, l, stops[i], to, [], type).id);
    assert.ok(legs.every(Boolean));
    return { l, stops, legs };
  });
}
function select(kind, ids) {
  const { items } = g.buildOptions();
  return ids.map(id => {
    const item = items.find(i => i.kind === kind && i.id === id);
    assert.ok(item && typeof item.key === 'string', 'No ' + kind + ' option for ' + id);
    return item.key;
  });
}
function unchanged(action, ok) {
  const snapshot = () => copy({
    net: g.net, draft: g.draft?.net, undo: g.draft?.undo, redo: g.draft?.redo,
    funds: g.econ.funds, capex: g.econ.capex, built: g.econ.built, buildSeq: g.buildSeq, fleet: g.fleet
  });
  const before = snapshot(), result = action();
  assert.equal(result.ok, ok, result.reason);
  assert.deepEqual(snapshot(), before, 'A preview or rejected batch changed the game');
  return result;
}
function build(keys) {
  const { ev, net } = unchanged(() => g.previewBatch(keys), true);
  assert.ok(ev.total > 0);
  assert.equal(ev.conflicts.length, 0);
  assert.equal(M.validate(net), null);
  const before = funds(), result = g.confirmBatch(keys);
  assert.ok(result.ok, result.reason);
  near(funds(), before - ev.total);
  assert.ok(C.Economy.isConsistent(g.econ));
  assert.equal(M.validate(g.net), null);
  for (const table of ['stations', 'lines', 'segments']) same(Object.keys(g.net[table]), Object.keys(net[table]));
  if (g.draft) assert.equal(M.validate(g.draft.net), null);
  return ev;
}
function assertRemaining(planned, done) {
  const n = g.draft.net, ev = g.draftEval();
  assert.equal(M.validate(n), null);
  assert.ok(ev.changed);
  assert.equal(ev.changes.del.length, 0);
  for (const id of planned) {
    assert.ok(n.stations[id] || n.segments[id]);
    assert.ok(!g.net.stations[id] && !g.net.segments[id]);
    assert.ok(ev.items.some(i => i.ref === id), 'Missing work item ' + id);
  }
  for (const id of done) {
    assert.ok(g.net.stations[id] || g.net.segments[id]);
    assert.ok(!ev.items.some(i => i.ref === id), 'Charged a second time for ' + id);
  }
}

// One draft, two routes. Only the selected task line and its stops should open.
const planned = line(rows[0], '河西线'), task = line(rows[1], '任务线');
const taskKeys = select('segment', task.legs);
const full = g.draftEval().total;
unchanged(() => g.confirmBatch([]), false);
const cash = g.econ.funds;
budget(0);
unchanged(() => g.confirmBatch(taskKeys), false);
budget(cash);
const quote = unchanged(() => g.previewBatch(taskKeys), true).ev.total;
assert.ok(quote < full);
budget(Math.ceil(quote) + 1);
assert.ok(!g.canConfirm().ok);
build(taskKeys);
same(Object.keys(g.net.lines), [task.l]);
same(Object.keys(g.net.stations), task.stops);
same(Object.keys(g.net.segments), task.legs);
assert.equal(g.compiled.stations.length, 3);
assertRemaining([...planned.stops, ...planned.legs], [...task.stops, ...task.legs]);
assert.equal(g.draft.net.lines[planned.l].name, '河西线');
budget(cash);
const remainder = g.draftEval().total;
assert.ok(g.confirmDraft().ok);
near(funds(), cash - remainder);
assert.equal(g.draft, null);
assert.equal(g.compiled.stations.length, 6);
assert.equal(Object.keys(g.net.lines).length, 2);
console.log('PASS task-only costs, station dependencies, finite budget, untouched plans and full confirmation');

// Build one segment at a time. Undo/redo may change plans, never completed work.
reset();
const route = line(rows[0], '分段线');
const [a, b, c] = route.stops, [ab, bc] = route.legs;
const first = select('segment', [ab]);
build(first);
same(Object.keys(g.net.stations), [a, b]);
same(Object.keys(g.net.segments), [ab]);
assertRemaining([c, bc], [a, b, ab]);
const official = copy(g.net), paid = funds();
edit(net => { M.setHall(net.stations[c], 'L'); });
const intact = () => {
  same(g.net, official);
  assert.equal(funds(), paid);
  assert.ok(g.draft.net.stations[a] && g.draft.net.stations[b] && g.draft.net.segments[ab]);
  assert.equal(g.draftEval().changes.del.length, 0);
};
assert.ok(g.undo());
intact();
while (g.draft.undo.length) { assert.ok(g.undo()); intact(); }
while (g.draft.redo.length) { assert.ok(g.redo()); intact(); }
assert.ok(g.undo());
assertRemaining([c, bc], [a, b, ab]);
const second = select('segment', [bc]);
const ev = build(second);
assert.ok(!ev.items.some(i => [a, b, ab].includes(i.ref)));
same(Object.keys(g.net.stations), [a, b, c]);
same(Object.keys(g.net.segments), [ab, bc]);
same(g.net.segments[ab].buildPayments, official.segments[ab].buildPayments);
assert.ok(!g.draft || !g.draftEval().changed);
console.log('PASS phased line construction, no duplicate costs or reversal of built work');

// Building the far end first cannot leave a dangling root in the operating network.
reset();
const tail = line(rows[0], '末段先行');
const [origin, middle, terminus] = tail.stops;
build(select('segment', [tail.legs[1]]));
assert.ok(!g.net.stations[origin] && g.net.stations[middle] && g.net.stations[terminus]);
const rootId = g.net.lines[tail.l].root;
assert.ok(!rootId || g.net.stations[rootId]);
assert.equal(M.lineTopo(g.net, tail.l).topo, 'path');
assertRemaining([origin, tail.legs[0]], [middle, terminus, tail.legs[1]]);
build(select('segment', [tail.legs[0]]));
assert.equal(g.compiled.stations.length, 3);
assert.equal(M.lineTopo(g.net, tail.l).topo, 'path');
console.log('PASS far end first, with valid route endpoints before and after extension');

// One planned transfer station is shared by the two lines. Its construction
// belongs to the first opening even if that is the line drawn second.
reset();
const horizontal = line(rows[0], '东西线'), hub = horizontal.stops[1];
const vertical = edit(net => {
  const l = M.newLine(net, '南北线'), end = station(net, 16, rows[1]);
  return { l, end, leg: M.addSegment(net, l, hub, end, [], type).id };
});
build(select('segment', [vertical.leg]));
same(M.stationLines(g.net, hub), [vertical.l]);
assert.equal(g.compiled.stations.length, 2);
assertRemaining([...horizontal.stops.filter(s => s !== hub), ...horizontal.legs], [hub, vertical.end, vertical.leg]);
const payment = copy(g.net.stations[hub].buildPayments);
build(select('segment', horizontal.legs));
same(g.net.stations[hub].buildPayments, payment);
assert.equal(M.stationLines(g.net, hub).length, 2);
assert.equal(g.compiled.stations.length, 4);
console.log('PASS new transfer station shared and charged only once');

// A station drawn underground first is actually opened on the elevated line.
// The later underground line pays for one extra level, never a station rebuild.
reset();
const below = line(rows[0], '地下线'), shared = below.stops[1];
const above = edit(net => {
  const l = M.newLine(net, '高架线');
  const end = M.addStation(net, 16, rows[1], { size: 'M', type: 'elevated' }, g.city);
  net.stations[shared].lv = { [l]: 'elevated' };
  return { l, leg: M.addSegment(net, l, shared, end, [], 'elevated').id };
});
build(select('segment', [above.leg]));
assert.equal(M.platType(g.net.stations[shared], above.l), 'elevated');
assert.equal(M.platType(g.draft.net.stations[shared], below.l), 'underground');
const extraLevel = M.stationCostOf(g.net.stations[shared], 'underground', g.clock.y) * C.CFG.metro.levelFactor;
const sharedCost = ev => ev.items.filter(i => i.ref === shared).reduce((sum, i) => sum + i.amount, 0);
near(sharedCost(g.draftEval()), extraLevel);
near(sharedCost(build(select('segment', below.legs))), extraLevel);
assert.equal(M.platType(g.net.stations[shared], below.l), 'underground');
assert.equal(M.platType(g.net.stations[shared], above.l), 'elevated');
assert.ok(!g.draft || !g.draftEval().changed);
console.log('PASS elevated-first transfer preserves each line level and charges only for the extra platform');

// An infill station on shared track replaces both lines' original segments.
reset();
const main = line(rows[0], '主线');
const parallel = edit(net => {
  const l = M.newLine(net, '共线线');
  const result = M.runAlong(net, l, main.stops[0], main.l, main.stops[1]);
  return result.error ? result : { l };
});
assert.ok(g.confirmDraft().ok);
const infill = edit(net => M.splitSegment(net, main.legs[0], 14, rows[0], { size: 'M', type }, g.city));
assert.equal(infill.co, 1);
const later = line(rows[1], '后续线');
build(select('station', [infill.station]));
same(M.stationLines(g.net, infill.station).sort(), [main.l, parallel.l].sort());
for (const lid of [main.l, parallel.l]) {
  assert.ok(!M.findSeg(g.net, lid, main.stops[0], main.stops[1]));
  for (const end of main.stops.slice(0, 2)) assert.ok(M.findSeg(g.net, lid, end, infill.station));
}
assertRemaining([...later.stops, ...later.legs], [infill.station]);
console.log('PASS infill replaces each affected line on shared track without opening unrelated plans');

// Upgrade one operating station for a task, leaving all new construction for later.
reset();
const operating = line(rows[0], '运营线');
assert.ok(g.confirmDraft().ok);
const upgraded = operating.stops[0], deferred = line(rows[1], '远期线');
edit(net => { M.setHall(net.stations[upgraded], 'L'); });
const upgrade = build(select('station', [upgraded]));
assert.ok(upgrade.byKind.upgrade > 0 && !upgrade.byKind.construction);
assert.equal(g.net.stations[upgraded].size, 'L');
assert.equal(g.draft.net.stations[upgraded].size, 'L');
assert.ok(!g.net.lines[deferred.l]);
assertRemaining([...deferred.stops, ...deferred.legs], [upgraded]);
assert.ok(g.confirmDraft().ok);
assert.equal(g.net.stations[upgraded].size, 'L');
console.log('PASS existing station upgrade separated from planned new line');

// Two unselected stations occupy the same site. A separate station can still be built.
reset();
const bad = edit(net => ({ first: station(net, 11, rows[0]), second: station(net, 11, rows[0]) }));
const single = edit(net => ({ id: station(net, 16, rows[1]) })).id;
assert.ok(g.draftEval().conflicts.length);
unchanged(() => g.confirmBatch(select('station', [bad.first, bad.second])), false);
build(select('station', [single]));
same(Object.keys(g.net.stations), [single]);
assert.equal(Object.keys(g.net.segments).length, 0);
assert.ok(g.draftEval().conflicts.length);
assertRemaining([bad.first, bad.second], [single]);
g.cancelDraft();
same(Object.keys(g.net.stations), [single]);
console.log('PASS selected conflict rejected, unselected conflicts kept, standalone station built');

// v3.7 station designs must survive a partial opening, including the case
// where the second platform opens first and temporarily serves by itself.
const D = C.StationDesign;
for (const kind of ['cross','shared']) {
  reset();
  const trunk = line(rows[0], '骨干线'), sid = trunk.stops[1];
  const branch = edit(net => {
    const l = M.newLine(net, '接驳线');
    const end = kind === 'cross' ? station(net, 16, rows[1]) : station(net, 26, rows[0]);
    return { l, leg: M.addSegment(net, l, sid, end, [], type).id };
  });
  const n = g.draft.net;
  const design = D.template(D.plan(n, sid, g.city), kind, g.city, n.stations[sid], n);
  design.platforms[0].pl = 'L';
  if (kind === 'cross') {
    Object.assign(design.platforms[0], { track: 'tail', end: -1 });
    Object.assign(design.platforms[1], { track: 'pocket', end: 1 });
  } else design.transfers[0].flip = true;
  const applied = D.apply(g, sid, D.repair(n, design, g.city, n.stations[sid]));
  assert.ok(!applied.error, applied.error);
  const target = copy(n.stations[sid].design);
  build(select('segment', [branch.leg]));
  const first = g.net.stations[sid];
  assert.equal(first.design.platforms.length, 1);
  assert.equal(first.design.platforms[0].lid, branch.l);
  assert.equal(first.design.transfers.length, 0);
  assert.equal(D.placement(g.net, first.design), null);
  assert.ok(first.serviceSince);
  same(g.draft.net.stations[sid].serviceSince, first.serviceSince);
  same(g.draft.net.stations[sid].design, target);
  g = C.Game.restore(copy(g.serialize()));
  same(g.draft.net.stations[sid].design, target);
  const keys = g.buildOptions().items.map(i => i.key);
  assert.ok(!keys.includes('segment:' + branch.leg));
  assert.ok(!keys.includes('station:' + sid), 'A future platform was listed as a standalone station upgrade');
  const ev = build(select('segment', trunk.legs));
  const finished = g.net.stations[sid];
  same(finished.design, target);
  assert.equal(D.placement(g.net, finished.design), null);
  assert.ok(!ev.items.some(i => i.ref === sid && i.kind === 'construction'));
  same(finished.serviceSince, first.serviceSince);
  assert.equal(M.platLen(finished, trunk.l), 'L');
  assert.equal(M.platLen(finished, branch.l), 'M');
  if (kind === 'shared') {
    same(finished.xp, [trunk.l, branch.l]);
    assert.ok(D.flip(finished, branch.l));
  }
  assert.equal(g.draft, null);
  console.log('PASS custom ' + kind + ' interchange opened in reverse, saved, restored and finished without losing platform or transfer settings');
}
