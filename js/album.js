'use strict';
// 社区版收藏册。单项进度只取同一局、同一批已发布结果。只把完整达标记录存到本机。
(function (CM) {
  const { cities, general } = CM.AlbumGoals;
  const goals = general.concat(cities.flatMap(c => c.goals));
  const prefix = 'cm1.metroAlbum.v1.';
  const earned = new Map(), progress = new WeakMap(), pending = new WeakMap();
  let worn = null, temporary = false, loaded = false;

  // 每个成就独立写入，两个窗口分别解锁时不会互相覆盖整本收藏册。
  function read(key) {
    let raw;
    try { raw = localStorage.getItem(prefix + key); }
    catch (_) { temporary = true; return null; }
    try { return raw && JSON.parse(raw); } catch (_) { return null; }
  }
  function store(key, record) {
    try { localStorage.setItem(prefix + key, JSON.stringify(record)); }
    catch (_) { temporary = true; }
  }
  function level(c) { return c.goals.filter(a => earned.has(a.id)).length; }
  function hasBadge(id) { return cities.some(c => c.id === id && level(c) > 0); }
  function load() {
    if (loaded) return;
    loaded = true;
    for (const goal of goals) {
      const rec = read(goal.id);
      if (rec && Number.isInteger(rec.y) && Number.isInteger(rec.m) && rec.m >= 1 && rec.m <= 12 &&
          Array.isArray(rec.values) && goal.criteria.every((c,i) => Number.isFinite(rec.values[i]) && rec.values[i] >= c.target)) {
        earned.set(goal.id, rec);
      }
    }
    const id = read('worn');
    worn = hasBadge(id) ? id : null;
  }
  window.addEventListener?.('storage', e => {
    if (!temporary && (e.key === null || e.key.startsWith(prefix))) {
      earned.clear(); loaded = false;
      CM.AlbumUI?.refresh?.();
    }
  });
  function wear(id) {
    load();
    if (id !== null && !hasBadge(id)) return false;
    worn = id;
    store('worn', id);
    return true;
  }
  function eligible(g) {
    return g?.mode === 'challenge' && !g.tutorial && !g.econ?.failed && !!CM.MAPS[g.mapId] && !CM.MAPS[g.mapId].tutorial;
  }
  // 不对多个线网或多个枢纽逐列取最大值，否则会把不同地点的条件拼成一次达标。
  function best(goal, metrics) {
    let result = { progress: 0, values: goal.criteria.map(() => 0) };
    for (const row of goal.values(metrics)) {
      const values = goal.criteria.map((_,i) => Number.isFinite(row[i]) ? Math.max(0, row[i]) : 0);
      const complete = goal.criteria.every((c,i) => values[i] >= c.target);
      const fraction = goal.criteria.reduce((sum,c,i) => sum + Math.min(1, values[i] / c.target), 0) / values.length;
      if (complete) return { progress: 1, values, complete };
      if (fraction > result.progress) result = { progress: fraction, values };
    }
    return result;
  }
  function check(g) {
    if (!eligible(g) || g._settlementEvents || g.settlementError || g._settlementTrafficNeedsRebuild ||
        g.model.dailyStale || !g.model.trafficReady()) return [];
    load();
    const active = cities.filter(c => c.map === g.mapId);
    const applicable = general.concat(active.flatMap(c => c.goals));
    if (applicable.every(a => earned.has(a.id))) return [];
    const metrics = CM.AlbumMetrics.measure(g);
    const now = new Map(), hits = [];
    for (const goal of applicable) {
      if (earned.has(goal.id)) continue;
      const row = best(goal, metrics);
      now.set(goal.id, row);
      if (!row.complete) continue;
      const record = { y:g.clock.y, m:g.clock.m, values:row.values };
      earned.set(goal.id, record);
      store(goal.id, record);
      hits.push(goal);
    }
    progress.set(g, now);
    return hits;
  }
  function view() {
    load();
    const g = CM.game, enabled = eligible(g), now = enabled ? progress.get(g) : null;
    function show(a) {
      const rec = earned.get(a.id), row = now?.get(a.id);
      return { id:a.id, title:a.title, desc:a.desc, tier:a.tier, done:!!rec,
        when:rec ? rec.y + '年' + rec.m + '月' : '', progress:rec ? 1 : row?.progress || 0,
        criteria:a.criteria.map((c,i) => ({...c, value:rec?.values[i] ?? row?.values[i] ?? null})) };
    }
    const list = cities.map(c => ({...c, level:level(c), goals:c.goals.map(show)}));
    return { cities:list, general:general.map(show), worn, total:goals.length, unlocked:earned.size,
      badges:list.filter(c => c.level).length, mastered:list.filter(c => c.level === 2).length,
      playing:!!g, eligible:enabled, temporary };
  }
  // 仅在正式客流更新、月结成功、读档及主动打开时判定。跳月期间合并提醒。
  function update(g) {
    if (g !== CM.game || !eligible(g)) return;
    try {
      const before = progress.get(g);
      const hits = (pending.get(g) || []).concat(check(g));
      if (before !== progress.get(g)) CM.AlbumUI?.refresh?.();
      if (!hits.length) return;
      if (g.jumping) { pending.set(g, hits); return; }
      pending.delete(g);
      const city = cities.find(c => c.goals.some(goal => hits.includes(goal)));
      const note = city ? city.name + (level(city) === 2 ? ' · 精通印章' : ' · 城市徽章') : hits[0].title;
      CM.ui?.toast('解锁成就 · ' + note + (hits.length > 1 ? '（共 ' + hits.length + ' 项）' : ''), 'good',
        { label: '查看收藏册', fn: () => CM.ui.showAlbum(city?.id || hits[0].id) });
    } catch (error) {
      // 收藏故障不得影响正常结算或读档。
      console.warn('收藏册更新失败', error);
    }
  }
  function attach(g) {
    if (!eligible(g)) return;
    g.on('network', () => progress.delete(g));
    for (const event of ['month', 'jumpDone']) g.on(event, () => update(g));
    update(g);
  }
  CM.Album = { view, wear, check, attach, update };
})(window.CM);
