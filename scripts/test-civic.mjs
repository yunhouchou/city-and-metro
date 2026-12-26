// Self-contained, in-memory test city with the same simulation code as the game.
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
const C = scope.CM, V = C.Civic;
C.UI = function () {};
C.UI.fareText = fare => String(fare.flat);
for (const name of ['settings', 'corp', 'fleet', 'takeover', 'voices']) load('js/' + name + '.js');
C.useMap('tutorial');
assert.ok(V, 'The game must load the civic module before creating a game');
const copy = o => JSON.parse(JSON.stringify(o));
const near = (a, b) => assert.ok(Number.isFinite(a) && Math.abs(a - b) <= 1e-6, a + ' != ' + b);
function create() {
  C.DATA.initialNetwork = { year: 2000, lines: [{ name: '试验线', stations: [['甲站', 11, 6], ['乙站', 16, 6], ['丙站', 21, 6]] }] };
  let g;
  try { g = C.Game.create({ mode: 'challenge', seed: 20000101 }); }
  finally { delete C.DATA.initialNetwork; }
  C.Fleet.ensure(g, false);
  g.model.solveNow(2);
  return g;
}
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

const fareIds = ['student', 'senior', 'commute'];
const item = (g, id) => V.list(g).find(it => it.id === id);
function act(g, id, action) {
  const result = V.act(g, id, action);
  assert.ok(result.ok, [id, action, result.reason].join(' '));
}
function restore(g) {
  const loaded = C.Game.restore(copy(g.serialize()));
  near(loaded.econ.funds, g.econ.funds);
  near(loaded.econ.sat, g.econ.sat);
  near(V.satisfaction(loaded), V.satisfaction(g));
  assert.deepEqual(copy(loaded.econ.cur), copy(g.econ.cur));
  assert.deepEqual(copy(loaded.civic), copy(g.civic));
  return loaded;
}

// These test games have no loans, construction other than train purchases, or contracts.
function checkCash(row) {
  const receipts = row.grant + row.fare + row.civicSub + row.fleetSale + row.reward;
  near(C.Economy.incomeOf(row), receipts);
  near(row.end, row.start + receipts - row.ops - row.construction);
}

// Different daily fare weights and an unrelated border fee. Reimburse the city
// that incurred each discount even when the other city's budget is selected.
{
  const e = new C.Economy('challenge', 2000, 1);
  const a = e.cityAccounts = { active: 'fs', cash: { gz: e.funds, fs: 0 }, capital: { gz: 0, fs: 0 }, ledger: [] };
  C.Guangfo.openMonth(e, 2000, 1);
  const day = { fare: 1e6, ready: true };
  e.day(day, null, 2000, 'wd', 50000, { fare: { gz: 2, fs: 3 } },
    { discount: 25, subsidy: 20, peakGrant: 100, peakAccount: 'gz' });
  e.day(day, null, 2000, 'wd', 0, { fare: { gz: 4, fs: 1 } }, { discount: 10, subsidy: 5 });
  const row = e.closeMonth();
  checkCash(row);
  near(a.cash.gz + a.cash.fs, e.funds);
  for (const [id, discount, sub, fare, peak] of [['gz', 18, 12, 104, 100], ['fs', 17, 13, 66, 0]]) {
    const r = a.ledger[0][id];
    near(r.civicDiscount, discount);
    near(r.civicDue, sub);
    near(r.civicSub, sub);
    near(r.fare, fare);
    near(r.peakGrant, peak);
  }
  console.log('PASS two-city reimbursement follows daily fare weights and purchase subsidy follows the line');
}

{
  const g = C.Game.create({ mode: 'challenge', seed: 20000101 });
  assert.deepEqual(Array.from(V.list(g), x => x.id), [...fareIds, 'peak']);
  for (const id of [...fareIds, 'peak']) {
    assert.equal(item(g, id).state, 'locked');
    assert.ok(!V.act(g, id, 'accept').ok);
  }
  const free = C.Game.create({ mode: 'free', noTasks: true, seed: 20000101 });
  assert.equal(V.list(free).length, 0);
  assert.ok(!V.act(free, 'student', 'accept').ok);
  const old = copy(create().serialize());
  delete old.civic;
  for (const k of ['civicDiscount', 'civicSub', 'civicDue', 'peakGrant']) delete old.econ.cur[k];
  const game = C.Game.restore(old);
  const before = copy([game.tasks.active, game.econ.funds, game.econ.sat, game.econ.mods]);
  for (const id of fareIds) {
    assert.equal(item(game, id).state, 'open');
    act(game, id, 'decline');
    assert.equal(item(game, id).state, 'declined');
  }
  assert.deepEqual(copy([game.tasks.active, game.econ.funds, game.econ.sat, game.econ.mods]), before);
  const loaded = restore(game);
  jump(loaded, 1);
  const row = loaded.econ.ledger[0];
  assert.ok(row.fare > 0);
  near(row.civicDiscount || 0, 0);
  near(row.civicSub || 0, 0);
  near(V.satisfaction(loaded), 0);
  act(loaded, 'student', 'reopen');
  assert.equal(item(loaded, 'student').state, 'open');
  settle(loaded);
  act(loaded, 'student', 'accept');
  jump(loaded, 1);
  assert.equal(item(loaded, 'student').months, 0, 'Do not count a partial first month');
  assert.ok(loaded.econ.ledger.at(-1).civicSub > 0);
  console.log('PASS no automatic enrollment, old saves, declines, reopening and partial months');
}

function fareFeedback(g) {
  const posts = C.Voices.generate(g).filter(p => p.topic === 'fare' && p.kind !== 'good');
  return posts.flatMap(p => [p.text, ...C.Voices.replies(g, p).map(t => t.text)]).join(' ');
}
const thanks = (g, id) => C.Voices.generate(g).some(p => p.kind === 'good' && p.meta?.civic === id);
{
  let g = create();
  g.econ.satFactors = { factors: [{ label: '票价负担', v: -3 }] };
  assert.match(fareFeedback(g), /学生/);
  act(g, 'student', 'accept');
  assert.doesNotMatch(fareFeedback(g), /学生/);
  assert.ok(thanks(g, 'student'));
  assert.ok(!V.act(g, 'student', 'accept').ok);
  act(g, 'senior', 'accept');
  act(g, 'commute', 'accept');
  assert.ok(fareIds.every(id => item(g, id).state === 'active'));
  assert.ok(fareIds.every(id => thanks(g, id)));
  assert.equal(V.satisfaction(g), 0);

  // January 2000 has 21 weekdays. Reconstruct the three disjoint discounts from
  // the solver's raw travel purposes, without consulting the policy calculator.
  let gross = 0, discount = 0, due = 0, workdays = 0, commuterDays = 0;
  for (let i = 1; i <= 31; i++) {
    if (i === 18) g = restore(g);
    const type = g.dayType(), day = g.model.dailyFor(type), per = g.model.resultsFor(type).per;
    const unit = day.fare / day.metro / 10000;
    const student = day.mSC * unit * .5;
    const senior = [1, 3].reduce((n, k) => {
      const p = per[k].stats;
      return n + (p.metro - p.mHW - p.mSC) * C.CFG.periods[k].hours.length * unit * .1;
    }, 0);
    const commute = type === 'wd' && ++workdays > 20 ? day.mHW * unit * .3 : 0;
    if (commute > 0) commuterDays++;
    gross += day.fare / 10000;
    discount += student + senior + commute;
    due += student * .8 + senior * .9 + commute * .5;
    const detail = C.Finance.forDay(g, type);
    near(detail.tot.fare, day.fare / 10000 - student - senior - commute);
    near(detail.tot.civicSub, student * .8 + senior * .9 + commute * .5);
    settle(g);
    const row = i < 31 ? g.econ.cur : g.econ.ledger[0];
    near(row.fare, gross - discount);
    near(row.civicDiscount, discount);
    near(row.civicSub, i < 31 ? 0 : due);
  }
  assert.equal(commuterDays, 1);
  const first = g.econ.ledger[0];
  checkCash(first);
  assert.equal(item(g, 'student').months, 1);
  const gap = Math.max(0, first.ops - first.fare - due);
  near(g.econ.cur.opsSub, gap * C.Economy.opsSubRate() * g.econ.fiscalFactor() * g.econ.idleFactor(2000, 2));
  console.log('PASS actual school, off-peak and 41st commute discounts, month-end reimbursement and cash');

  jump(g, 10);
  assert.equal(V.satisfaction(g), 0);
  assert.ok(fareIds.every(id => item(g, id).months === 11));
  g = restore(g);
  jump(g, 1);
  assert.ok(fareIds.every(id => item(g, id).state === 'done'));
  assert.equal(V.satisfaction(g), 10);
  assert.ok(fareIds.every(id => thanks(g, id)));
  assert.equal(g.econ.satFactors.factors.find(f => f.label === '民意回应')?.v, 10);
  const archive = g.annual.years[0];
  near(archive.finance.civicSub, g.econ.ledger.reduce((sum, r) => sum + r.civicSub, 0));
  near(archive.profit, g.econ.ledger.reduce((sum, r) => sum + r.fare + r.civicSub - r.ops, 0));
  g.econ.ledger.forEach(checkCash);
  g = restore(g);
  jump(g, 1);
  assert.equal(V.satisfaction(g), 10);
  assert.ok(g.econ.ledger.at(-1).civicSub > 0);
  act(g, 'student', 'stop');
  assert.equal(item(g, 'student').state, 'open');
  assert.equal(V.satisfaction(g), 7);
  act(g, 'student', 'accept');
  assert.equal(item(g, 'student').months, 0);
  jump(g, 12);
  assert.equal(V.satisfaction(g), 10);
  assert.equal(g.econ.ledger.reduce((s, r) => s + r.reward, 0), 0);
  console.log('PASS 12 full months, annual income, saved satisfaction, feedback, stop and restart without stacking');
}

// Exercise a real fleet purchase and monthly rollback. Only the load factor is
// controlled: the tutorial has no naturally overloaded section.
function buy(g, count) {
  const rt = g.compiled.routes[0], F = C.Fleet, model = F.purchaseFor(g, rt);
  const result = F.buy(g, rt.lineId, F.svcId(rt, 0), model.id, Math.min(rt.cars, model.max), count, true);
  assert.ok(result.ok, result.error);
  g.model.solveNow(2);
  return g.fleet.trains.slice(-count);
}
function retryMonthEnd(g) {
  while (g.clock.d < C.U.daysInMonth(g.clock.y, g.clock.m)) settle(g);
  const month = g.monthGen, fault = Error('Retry after settling civic subsidies');
  let attempts = 0;
  g.monthGen = function* () {
    const done = yield* month.call(this);
    if (++attempts === 1) throw fault;
    return done;
  };
  scope.console = { ...console, warn: (...args) => { if (!args.includes(fault)) console.warn(...args); } };
  try { settle(g); } finally { scope.console = console; delete g.monthGen; }
  assert.equal(attempts, 2);
}
const crowdOf = C.Tasks.crowdOf;
try {
  let g = create();
  let lf = 1.05, noTrain = false;
  C.Tasks.crowdOf = game => crowdOf(game).map(row => ({ ...row, lf, noTrain }));
  assert.equal(item(g, 'peak').state, 'locked');
  lf = 1.25;
  act(g, 'peak', 'decline');
  act(g, 'peak', 'reopen');
  buy(g, 1); // Same month but before acceptance. It must not qualify.
  act(g, 'peak', 'accept');
  assert.equal(item(g, 'peak').left, 18);
  act(g, 'student', 'accept');
  const [kept, sold, moved] = buy(g, 3);
  assert.equal(C.Fleet.sell(g, [sold.id]).n, 1);
  assert.equal(C.Fleet.move(g, [moved.id], null, null), 1);
  g.model.solveNow(2);
  const allowance = kept.cost * .25;
  assert.ok(allowance > 0);
  near(item(g, 'peak').subsidy, allowance);
  lf = 1.05;
  jump(g, 2);
  assert.equal(item(g, 'peak').months, 2);
  lf = 1.06;
  jump(g, 1);
  assert.equal(item(g, 'peak').months, 0, 'A new overload must break the streak');
  lf = 1.02;
  jump(g, 2);
  assert.equal(item(g, 'peak').months, 2);
  assert.ok(g.econ.ledger.every(row => !row.peakGrant));
  g = restore(g);
  retryMonthEnd(g);
  assert.equal(g.econ.ledger.length, 6);
  const last = g.econ.ledger.at(-1);
  near(last.peakGrant, allowance);
  near(last.civicSub, last.civicDue);
  assert.ok(last.civicSub > 0);
  g.econ.ledger.forEach(checkCash);
  assert.equal(item(g, 'peak').state, 'done');
  assert.ok(thanks(g, 'peak'));
  assert.equal(V.satisfaction(g), 3);
  assert.equal(item(g, 'student').months, 6);
  assert.ok(!V.act(g, 'peak', 'stop').ok);
  console.log('PASS peak load streak, new trains still serving the line, one-time grant through settlement retry');

  act(g, 'student', 'stop');
  g = restore(g);
  lf = 1.25;
  assert.ok(!V.act(g, 'peak', 'accept').ok);
  jump(g, 11);
  assert.equal(V.satisfaction(g), 3);
  jump(g, 1);
  assert.equal(V.satisfaction(g), 0);
  near(g.econ.ledger.reduce((sum, r) => sum + r.peakGrant, 0), allowance);
  const expired = create();
  act(expired, 'peak', 'accept');
  lf = .9;
  jump(expired, 1);
  assert.equal(item(expired, 'peak').months, 1);
  noTrain = true;
  jump(expired, 1);
  assert.equal(item(expired, 'peak').months, 0, 'A suspended route cannot earn the bonus');
  lf = 1.25;
  noTrain = false;
  jump(expired, 16);
  assert.equal(item(expired, 'peak').state, 'expired');
  assert.equal(V.satisfaction(expired), 0);
  assert.ok(expired.econ.ledger.every(row => !row.peakGrant));
  assert.equal(expired.tasks.failed.length, 0);
  act(expired, 'peak', 'reopen');
  assert.equal(item(expired, 'peak').state, 'open');
  console.log('PASS peak bonus expires without payment replay or missed-target penalties');
} finally {
  C.Tasks.crowdOf = crowdOf;
}
