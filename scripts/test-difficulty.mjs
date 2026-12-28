// Generated city, in-memory saves and the real traffic solver. No browser data or audio.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const storage = new Map(), read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const scope = vm.createContext({
  console, performance, crypto: globalThis.crypto, atob, btoa, TextEncoder, TextDecoder, setTimeout, clearTimeout,
  navigator: { hardwareConcurrency: 2 }, matchMedia: () => ({ matches: false }),
  localStorage: { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, String(v)), removeItem: k => storage.delete(k) },
});
scope.window = scope;
for (const [, file, attrs] of read('index.html').matchAll(/<script src="([^"?]+)(?:\?[^"]*)?"([^>]*)>/g)) {
  if (attrs.includes('application/city-metro-geo') || /sound|audio/i.test(file)) continue;
  vm.runInContext(read(file), scope, { filename: file });
  if (file === 'js/save.js') break;
}
const { CM } = scope, { Metro: M, Game, Economy: E, Save, Difficulty: D } = CM;
const copy = v => JSON.parse(JSON.stringify(v));
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, a + ' expected ' + b);
CM.useMap('tutorial'); // Small generated map, independent of the actual tutorial flag.
const standard = { id: 'standard', funds: 100, grant: 100, habit: 3 };
const normal = new E('challenge', 2000, 1);
near(normal.funds, 300000);
near(normal.grantFor(2000, 1), 32000 * 1.05 * 1.08); // Starting support and satisfaction still apply.
assert.deepEqual(copy(D.resolve()), standard);
for (const map of Object.values(CM.MAPS)) {
  if (map.tutorial) continue;
  const { economy, START } = map.cfg;
  const baseline = D.opening(economy, standard, START.y);
  assert.equal(baseline.funds, economy.startFunds, map.id);
  assert.ok(baseline.grant > 0 && Number.isFinite(baseline.grant), map.id);
}
CM.I18n.apply('en');
assert.equal(D.name('casual'), 'Casual');
for (const label of ['选择开局难度', '地铁习惯时间优势', '开始挑战', '初始资金', '政府月拨款']) {
  assert.doesNotMatch(CM.I18n.text(label), /[一-龥]/u);
}
CM.I18n.apply('zh-CN');
for (const id of ['unknown', '__proto__', 'constructor']) assert.deepEqual(copy(D.resolve({ id })), standard);
for (const bad of [{ funds: 45 }, { funds: 101 }, { grant: 505 }, { grant: NaN }, { habit: -1 }, { habit: 16 }, { habit: 1.5 }]) {
  assert.deepEqual(copy(D.resolve({ id: 'custom', funds: 150, grant: 85, habit: 6, ...bad })), standard);
}
for (const [id, funds, grant, habit] of [
  ['casual', 200, 175, 10], ['easy', 150, 150, 8], ['relaxed', 125, 125, 6],
  ['standard', 100, 100, 3], ['hard', 80, 80, 2], ['custom', 50, 500, 0], ['custom', 500, 50, 15],
]) {
  const expected = { id, funds, grant, habit };
  const profile = D.resolve(id === 'custom' ? expected : { id });
  assert.deepEqual(copy(profile), expected);
  assert.ok(Object.isFrozen(profile));
  for (const [map, start, base] of [['gz', 460000, 23000], ['cd', 360000, 18000]]) {
    const cfg = CM.MAPS[map].cfg, preview = D.opening(cfg.economy, profile, cfg.START.y);
    near(preview.funds, start * funds / 100);
    near(preview.grant, base * grant / 100);
  }
  const e = new E('challenge', 2000, 1, profile);
  e.startMonth(2000, 1);
  near(e.cur.start, normal.funds * funds / 100);
  near(e.cur.grant, normal.grantFor(2000, 1) * grant / 100);
  near(e.grantFactors(2000, 1).find(item => item.kind === 'difficulty')?.f ?? 1, grant / 100);
  near(e.funds, e.cur.start + e.cur.grant);
  assert.deepEqual(e.fare, normal.fare);
  near(e.grantQuota(2000, 2), normal.grantQuota(2000, 2)); // Also used for task rewards.
  near(e.bondQuota('local', 2000), normal.bondQuota('local', 2000));
  near(e.bondCap('ct', 2000), normal.bondCap('ct', 2000));
  e.spend('ops', 1000);
  e.income('fare', 200);
  e.closeMonth();
  e.startMonth(2000, 2);
  near(e.cur.opsSub, 800 * E.opsSubRate());
  near(e.cur.grant - e.cur.opsSub, normal.grantFor(2000, 2) * grant / 100);
  const restored = E.restore(copy(e.serialize()), { y: 2000, m: 2, d: 1 }, profile);
  near(restored.funds, e.funds);
  near(restored.grantFor(2003, 1), normal.grantFor(2003, 1) * grant / 100);
  assert.ok(E.isConsistent(e) && E.isConsistent(restored));
}
console.log('PASS presets, independent custom limits, two city previews, grants, subsidies, fares and bond limits');

function checkLocked(g, profile) {
  for (const owner of [g, g.econ]) {
    assert.ok(Object.isFrozen(owner.difficulty));
    Reflect.set(owner, 'difficulty', D.resolve({ id: 'hard' }));
    Reflect.set(owner.difficulty, 'grant', 500);
    assert.deepEqual(copy(owner.difficulty), profile);
  }
  Reflect.set(g.model, 'habitAsc', 10);
  assert.equal(g.model.habitAsc, profile.habit);
  assert.ok(E.isConsistent(g.econ));
}
function ridership(g) {
  const xs = [11, 16, 21], type = 'underground';
  let y = 6;
  while (y < g.city.H && !xs.every(x => M.checkSite(g.city, x, y, type).ok)) y++;
  assert.ok(y < g.city.H);
  g.edit(net => {
    const line = M.newLine(net);
    const ids = xs.map(x => M.addStation(net, x, y, { size: 'M', type }, g.city));
    ids.slice(1).forEach((id, i) => assert.ok(M.addSegment(net, line, ids[i], id, [], type).id));
  });
  assert.ok(g.confirmDraft().ok);
  g.model.solveNow(4);
  const initial = g.model.daily.metro;
  assert.ok(initial > 0);
  // Keep the city identical and change only how long the stations have been in service.
  for (const st of Object.values(g.net.stations)) st.serviceSince = [g.clock.y - 3, g.clock.m];
  g.model.setHabit(g.model.habitAge);
  g.model.wake(8);
  g.model.solveNow(8);
  return { initial, mature: g.model.daily.metro, adoption: [...g.model.adoption] };
}
const create = difficulty => Game.create({ mode: 'challenge', seed: 20000101, difficulty });
const zero = { id: 'custom', funds: 135, grant: 85, habit: 0 }, max = { ...zero, habit: 15 };
const input = { ...zero }, a = create(input);
input.grant = 500;
checkLocked(a, zero);
near(a.econ.cur.start, normal.funds * 1.35);
near(a.econ.cur.grant, normal.grantFor(2000, 1) * 0.85);
const low = ridership(a), b = create(max), high = ridership(b);
checkLocked(a, zero);
checkLocked(b, max);
near(low.initial, high.initial);
near(a.econ.funds, b.econ.funds);
assert.deepEqual(low.adoption, high.adoption);
assert.ok(low.mature > low.initial && high.mature > low.mature);
assert.notEqual(CM.TrafficCache.guard(a), CM.TrafficCache.guard(b), 'Cached passenger counts must respect the habit setting');
assert.equal(CM.CFG.habit.asc, 3);
assert.equal(CM.CFG.habit.years, 3);
console.log('PASS per-game locks, identical new station use and adoption, higher mature ridership', low.mature, high.mature);

let exported;
Save.download = text => { exported = text; };
Save.exportGame(a);
const { slotId } = await Save.importText(exported);
const payload = await Save.load(slotId);
assert.deepEqual(copy(payload.meta.difficulty), zero);
const loaded = Game.restore(payload);
checkLocked(loaded, zero);
near(loaded.econ.funds, a.econ.funds);
near(loaded.econ.grantFor(2000, 2), normal.grantFor(2000, 2) * 0.85);
near(loaded.model.daily.metro, low.mature);
const checkpoint = loaded.settlementCheckpoint(true);
loaded.econ.spend('ops', 100);
for (const _ of loaded.restoreSettlementCheckpoint(checkpoint)) { /* drain synchronous recovery */ }
near(loaded.econ.funds, a.econ.funds);
checkLocked(loaded, zero);
console.log('PASS export, import, save restoration and settlement recovery with a 0 minute habit advantage');

const old = create();
old.econ.spend('ops', 12345);
const legacy = copy(old.serialize());
delete legacy.meta.difficulty;
delete legacy.trafficWarm; // An older build cannot rely on the current solver cache.
const restored = Game.restore(legacy);
checkLocked(restored, standard);
near(restored.econ.funds, old.econ.funds);
near(restored.econ.cur.grant, old.econ.cur.grant);
near(restored.econ.grantFor(2000, 2), normal.grantFor(2000, 2));
for (const tutorial of [false, true]) {
  const free = Game.create({ mode: 'free', tutorial, difficulty: max });
  assert.equal(free.difficulty, null);
  assert.equal(free.model.habitAsc, 3);
  assert.equal(free.econ.funds, 0);
  assert.equal(free.econ.cur.grant, 0);
  assert.ok(!free.serialize().meta.difficulty);
}
console.log('PASS existing challenge saves retain their balance at standard difficulty, free play and tutorial stay unaffected');
