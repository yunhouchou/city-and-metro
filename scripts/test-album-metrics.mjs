// Isolated traffic solver, plus compact network fixtures for rare construction layouts.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const scope = vm.createContext({
  console, performance, crypto: globalThis.crypto, atob, btoa, TextEncoder, TextDecoder, setTimeout, clearTimeout,
  navigator: { hardwareConcurrency: 2 }, matchMedia: () => ({ matches: false }),
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} }
});
scope.window = scope;
for (const [, file, attrs] of read('index.html').matchAll(/<script src="([^"?]+)(?:\?[^"]*)?"([^>]*)>/g)) {
  if (attrs.includes('application/city-metro-geo') || /sound|audio/i.test(file)) continue;
  vm.runInContext(read(file), scope, { filename: file });
  if (file === 'js/save.js') break;
}
const { CM } = scope;
if (!CM.AlbumMetrics) vm.runInContext(read('js/album-metrics.js'), scope, { filename: 'js/album-metrics.js' });
const { Metro: M, AlbumMetrics: { measure } } = CM;
const near = (x, y) => assert.ok(Math.abs(x - y) < 1e-6, x + ' ≠ ' + y);
const plain = x => JSON.parse(JSON.stringify(x));
CM.useMap('tutorial');
const g = CM.Game.create({ mode: 'challenge', seed: 20000101 });
g.econ.income('reward', 2000000);
const xs = [11, 16, 21, 26, 31], type = 'underground';
let y = 6;
while (y < g.city.H && !xs.every(x => M.checkSite(g.city, x, y, type).ok)) y++;
assert.ok(y < g.city.H);
g.edit(net => {
  const line = M.newLine(net);
  const ids = xs.map(x => M.addStation(net, x, y, { size: 'M', type }, g.city));
  ids.slice(1).forEach((id, i) => assert.ok(M.addSegment(net, line, ids[i], id, [], type).id));
});
assert.equal(measure(g).km, 0, 'Unconfirmed drafts do not count');
const built = g.confirmDraft();
assert.ok(built.ok, JSON.stringify(built));
assert.equal(measure(g).passengerStops, 0, 'Do not reuse passenger counts across a rebuild');
g.model.solveNow(4);
const before = JSON.stringify(g.serialize()), actual = measure(g);
assert.equal(actual.lines, 1);
assert.equal(actual.stations, 5);
assert.equal(actual.passengerStops, 5);
assert.equal(actual.transfers, 0);
assert.equal(actual.networks.length, 1);
near(actual.km, CM.Milestones.netInfo(g).km);
assert.ok(actual.rides > 0 && actual.share > 0);
near(actual.rides, g.model.daily.metro);
near(actual.share, g.model.daily.metroShare);
for (const stop of actual.networks[0].stops) {
  const s = g.compiled.sIndex.get(stop.id), sd = g.model.stDaily;
  near(stop.flow, sd.inn[s] + sd.out[s] + sd.xfer[s]);
}
assert.equal(before, JSON.stringify(g.serialize()), 'A measurement must not edit the game');
console.log('PASS official five-stop line, draft exclusion, traffic refresh, daily flows and mileage');

function fixture() {
  const C = { stations: [], routes: [], segs: new Map() };
  const acc = { transfers: [] };
  const stDaily = { inn: [], out: [], xfer: [], routeBoard: [] };
  const per = [{ freq: [] }];
  const city = { waterAt: x => x === 9, waterCrossings: pts => pts.spans };
  const game = { compiled: C, city,
    model: { daily: { metro: 90000, metroShare: .2 }, stDaily, resultsFor: () => ({ per }), net: { C, acc } } };
  function station(x) {
    stDaily.inn.push(100); stDaily.out.push(200); stDaily.xfer.push(10);
    return C.stations.push({ id: 's' + (C.stations.length + 1), x, y: 1 }) - 1;
  }
  function route(lineId, stIdx, legSegs, freq = 1, passengers = 200) {
    C.routes.push({ lineId, stIdx, legSegs });
    per[0].freq.push(freq);
    stDaily.routeBoard.push(passengers);
  }
  function leg(a, b, name, extra = {}, m = 100) {
    const id = 'g' + (C.segs.size + 1), pts = [[a, 1], [b, 1]];
    pts.spans = name ? [{ name, m }] : [];
    C.segs.set(id, { seg: { id, a:'s'+(a+1), b:'s'+(b+1), type, ...extra },
      g: { pts, waterM: name ? m : 0, lenM: 1000 } });
    return [{ id }];
  }
  for (let i = 0; i < 9; i++) station(i);
  return { game, acc, route, leg, stDaily };
}
{
  const { game, acc, route, leg, stDaily } = fixture();
  route('A', [0,1,2], [leg(0,1,'珠江'),leg(1,2,'珠江涌')]);
  route('B', [1,0,3], [leg(1,0,'珠江'),leg(0,3,'后航道')]);
  route('C', [4,5], [leg(4,5,'珠江西航道')]);
  route('D', [6,7], [leg(6,7,'珠江')], 0);
  route('E', [7,8], [leg(7,8,'珠江前航道',{tk:'old'})]);
  const separate = measure(game);
  assert.equal(separate.lines, 3);
  assert.equal(separate.networks.length, 2);
  assert.equal(separate.km, 4);
  assert.equal(separate.connectedLines, 2);
  assert.equal(separate.transfers, 2);
  assert.deepEqual(plain(separate.crossings('珠江')), { lines:3, count:3 });
  acc.transfers.push({ a:2,b:4,link:0 }, { a:4,b:2,link:0 });
  const linked = measure(game);
  assert.equal(linked.connectedLines, 3);
  assert.equal(linked.transfers, 3);
  assert.equal(linked.stations, 5);
  const hub = linked.networks[0].stops.find(s => s.members.length === 2);
  assert.equal(hub.lines, 2);
  assert.equal(hub.flow, 620);
  stDaily.routeBoard.fill(0);
  assert.equal(measure(game).passengerStops, 0);
  game.model.dailyStale = true;
  assert.equal(measure(game).km, 0);
}
{
  const { game, route, leg } = fixture();
  route('A', [0,1,2], [leg(0,1,'珠江',{inherited:true}),leg(1,2,'珠江',{},30)]);
  route('B', [1,0], [leg(1,0,'珠江')]); // sharing inherited track does not turn it into new mileage
  route('C', [3,4], [[...leg(3,9,'珠江',{},20), ...leg(9,4,'珠江',{},20)]]);
  const a = measure(game);
  assert.equal(a.km, 3);
  assert.equal(a.lines, 2);
  assert.equal(a.passengerStops, 2);
  assert.deepEqual(plain(a.crossings('珠江')), {lines:1,count:1});
}
{
  const { game, acc, route, leg, stDaily } = fixture();
  route('A', [0,1], [leg(0,1)]);
  route('A', [2,3,4,5,6], [leg(2,3),leg(3,4),leg(4,5),leg(5,6)], 1, 0);
  assert.equal(measure(game).passengerStops, 2, 'A separate service with no riders cannot borrow passenger counts');
  stDaily.routeBoard[1] = 100;
  acc.transfers.push({ a:2,b:3,link:0 });
  assert.equal(measure(game).passengerStops, 5, 'Two stops linked by a footpath are still two stops on one line');
}
console.log('PASS inherited and shared tracks, suspended service, transfer hubs and distinct Pearl River spans');
