// Only use an in-memory tutorial city and generated save envelopes.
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
  if (attrs.includes('application/city-metro-geo') || /sound|audio/i.test(file)) continue;
  load(file);
  if (file === 'js/save.js') break;
}
const C = scope.CM, M = C.Metro;
C.UI = function () {};
for (const name of ['settings', 'corp', 'fleet', 'takeover']) load('js/' + name + '.js');
C.useMap('tutorial');
let g = C.Game.create({ mode: 'challenge', seed: 20000101, tutorial: true });
g.econ.income('reward', 2000000);
assert.ok(C.Economy.isConsistent(g.econ));
const copy = v => JSON.parse(JSON.stringify(v));
const same = (a, b) => assert.deepEqual(copy(a), copy(b));
const save = () => C.Save.parseEnvelope(JSON.stringify(C.Save.envelope(g))).payload;
const edit = fn => {
  const result = g.edit(fn);
  assert.ok(!result.error, result.error);
  return result;
};
const funds = () => g.econ.funds + g.econ.capex;
g.ensureDraft();
const legacy = save();
assert.ok(!('draft' in legacy));
g = C.Game.restore(copy(legacy));
assert.equal(g.draft, null);
assert.ok(!g.draftRestoreFailed);

const type = 'underground', xs = [11, 16, 21];
let y = 6;
while (y < g.city.H && !xs.every(x => M.checkSite(g.city, x, y, type).ok)) y++;
assert.ok(y < g.city.H);
const add = (n, x) => M.addStation(n, x, y, { size: 'M', type }, g.city);
const { line, a } = edit(n => ({ line: M.newLine(n, '未完工线'), a: add(n, xs[0]) }));
const planned = copy(g.draft.net);
g.beginLive();
g.liveEdit(n => { n.stations[a].x = -999; });
const pending = save();
same(pending.draft.net, planned);
assert.deepEqual(Object.keys(pending.draft).sort(), ['base', 'net', 'v']);
g.endLive(false);
g = C.Game.restore(pending);
same(g.draft.net, planned);
assert.ok(!g.net.stations[a]);
assert.ok(!g.draft.liveSnap && !g.draft.compiled && !g.draft.eval);
assert.equal(g.draft.pred.state, 'idle');
assert.equal(g.undo(), false);
const { b, c, ab, bc } = edit(n => {
  const b = add(n, xs[1]), c = add(n, xs[2]);
  return { b, c, ab: M.addSegment(n, line, a, b, [], type).id, bc: M.addSegment(n, line, b, c, [], type).id };
});
same(pending.draft.net, planned);
assert.ok(g.undo());
same(g.draft.net, planned);
assert.ok(g.redo());
assert.ok(g.draft.net.segments[bc]);
console.log('PASS old save, unfinished line, interrupted drag, isolated restore and continued edits');

const key = g.buildOptions().items.find(item => item.kind === 'segment' && item.id === ab).key;
assert.ok(g.confirmBatch([key]).ok);
const official = copy(g.net), remaining = copy(g.draft.net), paid = funds(), quote = g.draftEval().total;
const batch = save();
g = C.Game.restore(copy(batch));
same(g.net, official);
same(g.draft.net, remaining);
assert.equal(funds(), paid);
assert.equal(g.draftEval().total, quote);
assert.ok(!g.draftEval().items.some(i => [a, b, ab].includes(i.ref)));
assert.ok(g.draftEval().items.some(i => i.ref === bc));
assert.equal(g.undo(), false);
edit(n => { n.stations[c].name = '改名后'; });
assert.ok(g.undo());
same(g.draft.net, remaining);
same(g.net, official);
assert.equal(g.undo(), false);
assert.ok(g.confirmDraft().ok);
assert.ok(g.net.stations[c] && g.net.segments[bc]);
assert.ok(Math.abs(funds() - (paid - quote)) < .001);
assert.equal(C.Game.restore(save()).draft, null);
console.log('PASS batch remainder, no duplicate charges, undo to restored plan, no revival after confirmation');

g = C.Game.restore(copy(batch));
const snap = g.draftSnapshot();
g.cancelDraft();
assert.equal(C.Game.restore(save()).draft, null);
assert.ok(g.restoreDraftSnapshot(snap));
snap.net.lines[line].name = '无关修改';
assert.equal(g.draft.net.lines[line].name, '未完工线');
for (const corrupt of [
  d => { d.v = 999; },
  d => { delete d.base; },
  d => { d.net.nextId = 0; },
  d => { d.net.lines = []; },
  d => { d.net.stations = null; },
  d => { d.net.links = 1; },
  d => { d.net.segments[ab].id = bc; },
  d => { d.net.segments[bc].pts = [[null, 1]]; },
  d => { d.net.segments[bc].base = {}; },
  d => { d.net.segments[bc].a = 'constructor'; },
  d => { d.net.stations[c].x = null; },
  d => { delete d.net.stations[c]; }
]) {
  const damaged = copy(batch.draft);
  corrupt(damaged);
  assert.equal(g.restoreDraftSnapshot(damaged), false);
  same(g.draft.net, remaining);
}
delete batch.draft.net.stations[c];
g = C.Game.restore(batch);
assert.equal(g.draft, null);
assert.equal(g.draftRestoreFailed, true);
same(g.net, official);
assert.equal(funds(), paid);
console.log('PASS explicit discard, invalid drafts ignored without changing paid network or current work');

// A newly opened line can reuse IDs reserved by an earlier unbuilt plan.
g = C.Game.restore(copy(legacy));
const active = M.newLine(g.net, '已开通线');
assert.equal(active, line);
assert.ok(g.restoreDraftSnapshot(pending.draft));
assert.equal(g.draft.net.lines[active].name, '已开通线');
const moved = Object.values(g.draft.net.lines).find(l => l.name === '未完工线');
assert.ok(moved && moved.id !== active);
assert.equal(g.net.lines[moved.id], undefined);
assert.equal(g.undo(), false);
console.log('PASS later additions to the official network survive conflicting draft IDs');

// Simulate termination before the next IndexedDB transaction finishes. The normal
// loader and exports must see the exact manual save, not the emergency copy.
const store = new Map();
scope.localStorage = {
  getItem: key => store.get(key) ?? null,
  setItem: (key, text) => store.set(key, text),
  removeItem: key => store.delete(key)
};
g = C.Game.restore(copy(legacy));
const S = C.Save, saved = await S.save(g, 'manual');
assert.ok(saved.ok, saved.error);
const makeBase = payload => ({ ...payload.__slot, netHash: C.U.fnv(JSON.stringify(g.net)) });
const readBase = async () => makeBase(await S.load(saved.slotId));
const original = await readBase();
assert.ok(g.restoreDraftSnapshot(pending.draft));
g.beginLive();
g.liveEdit(n => { n.stations[a].x = -999; });
assert.ok(S.checkpointDraft(g, original));
g.endLive(false);
assert.equal((await S.load(saved.slotId)).__resumeDraft, undefined);
const resumed = await S.load(S.latest().slotId, true);
same(resumed.__resumeDraft.net, planned);
assert.equal(resumed.draft, undefined);
const newer = await S.save(g, 'auto');
assert.ok(newer.ok, newer.error);
assert.equal(S.latest().slotId, newer.slotId);
assert.equal((await S.load(saved.slotId, true)).__resumeDraft, undefined);
assert.equal(S.checkpointDraft(g, original), false, 'other tab already saved a newer version');
const activeBase = makeBase(await S.load(newer.slotId));
g.cancelDraft();
assert.ok(S.checkpointDraft(g, activeBase));
assert.equal((await S.load(newer.slotId, true)).__resumeDraft, null);
same((await S.load(newer.slotId)).draft.net, planned);
const selected = await readBase();
assert.ok(g.restoreDraftSnapshot(pending.draft));
assert.ok(S.checkpointDraft(g, selected));
assert.equal(S.latest().slotId, saved.slotId, 'continue from a specifically selected earlier slot');
assert.equal((await S.load(newer.slotId, true)).__resumeDraft, undefined);
M.newLine(g.net, '不同的正式线网');
assert.equal(S.checkpointDraft(g, selected), false);
S.remove(saved.slotId);
assert.equal(S.latest().slotId, newer.slotId);
assert.ok(!store.has(C.CFG.saves.prefix + 'resumeDraft'));
console.log('PASS interrupted save, manual-slot isolation, discard, replaced base, other tabs and deletion');

// Upgrading the rules triggers the backup path instead of the fast cache path.
// The pending draft must still be applied only by Continue, never to the backup.
g = C.Game.restore(copy(legacy));
const old = await S.save(g, 'manual');
assert.ok(old.ok, old.error);
const env = JSON.parse(store.get(old.key));
const prior = JSON.parse(env.body);
env.gameVersion = prior.meta.gameVersion = '3.6.0';
prior.rulesRevision = 31;
prior.traffic.v = 9;
env.body = JSON.stringify(prior);
env.checksum = C.U.fnv(env.body);
const oldText = JSON.stringify(env);
store.set(old.key, oldText);
assert.ok(g.restoreDraftSnapshot(pending.draft));
assert.ok(S.checkpointDraft(g, { ...old, updatedAt: old.savedAt, netHash: C.U.fnv(JSON.stringify(g.net)) }));
const upgrade = await S.load(S.latest().slotId, true);
same(upgrade.__resumeDraft.net, planned);
assert.equal(upgrade.draft, undefined);
assert.equal(store.get(S.slotInfo(upgrade.__backupSlot).key), oldText);
assert.equal((await S.load(upgrade.__backupSlot, true)).__resumeDraft, undefined);
console.log('PASS upgrading the traffic model retains the latest draft separately from the original backup');
