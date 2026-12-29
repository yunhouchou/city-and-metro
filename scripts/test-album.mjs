// Isolated achievement rules and persistence. No access to player storage.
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
const run = file => vm.runInContext(read(file), scope, { filename: file });
for (const [, file, attrs] of read('index.html').matchAll(/<script src="([^"?]+)(?:\?[^"]*)?"([^>]*)>/g)) {
  if (attrs.includes('application/city-metro-geo') || /sound|audio/i.test(file)) continue;
  run(file);
  if (file === 'js/save.js') break;
}
const { CM } = scope;
run('js/album-goals.js');
run('js/album-medals.js');
const stored = new Map(), prefix = 'cm1.metroAlbum.v1.';
scope.localStorage = {
  getItem: key => stored.get(key) ?? null,
  setItem(key, value) { stored.set(key, value); }
};
CM.AlbumMetrics = { measure: g => g.metrics };
function reload() { CM.game = null; run('js/album.js'); }
const view = () => CM.Album.view();
function game(metrics, mapId = 'cd') {
  return CM.game = { mode: 'challenge', mapId, clock: {y:2009,m:4}, econ: {},
    model: {trafficReady: () => true}, metrics: {km:0, share:0, rides:0, passengerStops:0, networks:[], ...metrics} };
}
const network = (stops, lines = 2, transfers = 1) => ({stops, lines, transfers});
const find = name => CM.MAPS.cd.data.landmarks.find(l => l.name === name);
const trio = ['武侯祠','杜甫草堂','宽窄巷子'].map(find);
const hub = (lines, flow) => ({...find('IFS 国际金融中心'),lines,flow});
const max = {passengerStops:6, share:.3, km:100, rides:1300000, crossings: () => ({lines:3,count:3})};
reload();
assert.equal(view().total,56);
assert.equal(view().badges,0);
assert.equal(view().cities.length,25);
assert.equal(view().general.length,6);
assert.equal(CM.Album.wear('cd'),false);
assert.equal(view().cities[0].goals[0].criteria[0].value,null);
for (const changes of [{mode:'free'},{tutorial:true},{mapId:'tutorial'},{econ:{failed:true}},
  {_settlementEvents:[]},{settlementError:true},{_settlementTrafficNeedsRebuild:true},
  {model:{dailyStale:true}},{model:{trafficReady:()=>false}}]) {
  assert.equal(CM.Album.check(Object.assign(game(max),changes)).length,0);
}
assert.equal(stored.size,0);
console.log('PASS menu before first game, locked badge, eligibility and unsettled traffic');

for (const networks of [
  [network([{members:trio}])],
  [network(trio.slice(0,2)),network(trio.slice(2))],
  [network(trio,1),network([],3)],
  [network([hub(3,0),hub(1,150000)],3)],
  [network([hub(3,100000)].map(h => ({...h,x:h.x+100})),3)],
  [network([],2,3),network([],3,2)]
]) {
  assert.equal(CM.Album.check(game({networks,share:.21})).length,0);
}
const separate = game({networks:[network([hub(3,100000)],3)],km:20});
assert.equal(CM.Album.check(separate).length,0);
assert.equal(view().cities.find(c=>c.id==='cd').goals[1].criteria[1].value,100000);
assert.equal(CM.Album.check(game({share:.25})).length,0);
assert.equal(view().cities.find(c=>c.id==='cd').goals[1].criteria[1].value,0);
assert.equal(stored.size,0);
console.log('PASS distinct landmarks, radius, single hub, single network and single save requirements');

const g = game({networks:[network(trio)]});
const events = {}, notes = [];
CM.ui = {toast: (...args) => notes.push(args)};
g.on = (key, fn) => {events[key] = fn;};
g.jumping = true;
CM.Album.attach(g);
assert.equal(view().badges,1);
assert.equal(view().mastered,0);
assert.equal(CM.Album.wear('cd'),true);
g.metrics.km = 50;
events.month();
assert.equal(notes.length,0);
g.jumping = false;
events.jumpDone();
events.month();
assert.equal(notes.length,1);
assert.equal(view().unlocked,2);
const later = game({networks:[network([hub(3,100000)],3)],share:.18});
later.clock.y++;
assert.equal(CM.Album.check(later).length,1);
assert.equal(CM.Album.check(later).length,0);
assert.ok([...stored.keys()].every(k=>k.startsWith(prefix)));
reload();
assert.equal(view().worn,'cd');
assert.equal(view().mastered,1);
assert.equal(view().unlocked,3);
const goals = view().cities.find(c=>c.id==='cd').goals;
assert.equal(goals[0].when,'2009年4月');
assert.equal(goals[1].when,'2010年4月');
assert.equal(CM.Album.wear(null),true);
reload();
assert.equal(view().worn,null);
console.log('PASS jump notifications, separate complete goals, gold upgrade and durable pass');

stored.clear();
stored.set(prefix+'worn','"cd"');
stored.set(prefix+'first','{');
stored.set(prefix+'fifty',JSON.stringify({y:2008,m:4,values:[49.99]}));
reload();
assert.equal(view().unlocked,0);
assert.equal(view().worn,null);
const maps = new Set(view().cities.map(c=>c.map));
assert.equal(maps.size,23);
for (const id of maps) {
  const data = CM.MAPS[id].data;
  const stops = data.landmarks.concat((data.histTasks || []).flatMap(t=>t.anchors || []))
    .map(({x,y})=>({x,y,lines:4,flow:200000}));
  CM.Album.check(game({...max,networks:[network(stops,10,15)]},id));
}
reload();
assert.equal(view().badges,25);
assert.equal(view().mastered,25);
assert.equal(view().unlocked,56);
for (const c of view().cities) assert.ok(CM.AlbumMedals.info[c.id]);
scope.localStorage = {getItem(){throw Error('disabled');},setItem(){throw Error('full');}};
reload();
assert.equal(view().temporary,true);
assert.equal(CM.Album.check(game({km:50})).length,1);
assert.equal(view().unlocked,1);
console.log('PASS invalid and unavailable storage, all 56 goals with real map locations and simulated thresholds');
