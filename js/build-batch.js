'use strict';
// 在现网副本上只加入本批选中的工程。原草案一直保留到正式扣款成功。
(function (CM) {
  const G = CM.Game.prototype, M = CM.Metro;
  const diff = (a, b) => JSON.stringify(a) !== JSON.stringify(b);
  const fail = reason => ({ ok: false, reason });
  const fields = ['lv', 'pd', 'po'];
  const onLine = (n, s, line) => (M.segsAt(n, s) || M.lineSegs(n, line)).some(e => e.line === line && (e.a === s || e.b === s));
  function options(full, off) {
    const items = [], replaced = new Set(), dependencies = new Map();
    const add = (kind, id, label, line) => {
      const item = { key: kind + ':' + id, kind, id, label, line };
      items.push(item); return item;
    };
    const name = id => full.stations[id]?.name || id;
    let deferred = false;
    // 插站拆分的同一原段、连续虚拟节点组成的区间不可拆开计费。
    const pairs = new Map();
    for (const s of Object.values(full.segments)) {
      const old = off.segments[s.id];
      if (old && (old.line !== s.line || old.a !== s.a || old.b !== s.b)) { deferred = true; continue; }
      if (old && !diff(old, s)) continue;
      const base = (s.base || []).filter(id => off.segments[id]);
      if (base.length && (base.length > 1 || base.some(id => off.segments[id].line !== s.line))) { deferred = true; continue; }
      const item = add('segment', s.id, name(s.a) + ' — ' + name(s.b), s.line);
      item.base = base;
      const group = key => {
        if (!pairs.has(key)) pairs.set(key, []);
        pairs.get(key).push(item.key);
      };
      for (const id of base) { group('base:' + id); replaced.add(id); }
      for (const id of [s.a, s.b]) {
        if (M.isVirt(full.stations[id])) group(s.line + ':' + id);
        if (base.length && !off.stations[id]) {
          if (!dependencies.has(id)) dependencies.set(id, []);
          dependencies.get(id).push(item.key);
        }
      }
    }
    const byKey = new Map(items.map(o => [o.key, o]));
    for (const group of pairs.values()) for (const key of group) (byKey.get(key).groups ||= []).push(group);
    for (const s of Object.values(full.stations)) {
      const old = off.stations[s.id];
      if (M.isVirt(s) || (old && !diff(old, s))) continue;
      if (old && Object.keys({ ...old, ...s }).every(f => {
        if (!fields.includes(f)) return !diff(old[f], s[f]);
        // 接入新线的站台信息随该线建设，不列为独立改建。
        return Object.keys({ ...old[f], ...s[f] }).every(l =>
          !onLine(off, s.id, l) || !diff(old[f]?.[l], s[f]?.[l]));
      })) continue;
      add('station', s.id, (old ? '改建 ' : '新建 ') + s.name);
    }
    for (const l of Object.values(full.links || {})) {
      if (diff(l, off.links?.[l.id])) add('link', l.id, name(l.a) + ' ↔ ' + name(l.b));
    }
    for (const l of Object.values(full.lines)) {
      const old = off.lines[l.id];
      if (old && M.lineKmh(old) !== M.lineKmh(l)) add('line', l.id, l.name + ' · 调整速度', l.id);
    }
    for (const k of ['stations', 'segments', 'lines', 'links']) {
      if (Object.keys(off[k] || {}).some(id => !full[k]?.[id] && !replaced.has(id))) deferred = true;
    }
    return { items, dependencies, deferred };
  }
  G.buildOptions = function () {
    if (!this.draft) return { items: [] };
    this.rebaseDraft();
    const full = this.draft.net;
    return M.withSegIndex([full, this.net], () => options(full, this.net));
  };

  function candidate(g, keys) {
    const off = g.net, full = g.draft.net, opts = g.buildOptions();
    const byKey = new Map(opts.items.map(o => [o.key, o]));
    const chosen = new Set(keys), stations = new Set(), segs = new Set(), net = M.clone(off);
    if (!chosen.size) return fail('请先选择线路、区间或车站。');
    net.nextId = Math.max(net.nextId, full.nextId);
    const need = id => {
      stations.add(id);
      if (!off.stations[id]) {
        if (!net.stations[id]) net.stations[id] = M.clone(full.stations[id]);
        for (const key of opts.dependencies.get(id) || []) chosen.add(key);
      }
    };
    for (const key of chosen) {
      const item = byKey.get(key);
      if (!item) return fail('草案已变化，请重新选择。');
      const id = item.id;
      if (item.kind === 'station') {
        need(id);
        net.stations[id] = M.clone(full.stations[id]);
      } else if (item.kind === 'segment') {
        for (const group of item.groups || []) for (const peer of group) chosen.add(peer);
        for (const old of item.base) delete net.segments[old];
        const s = full.segments[id];
        if (!net.lines[s.line]) net.lines[s.line] = M.clone(full.lines[s.line]);
        need(s.a); need(s.b);
        segs.add(id);
        net.segments[id] = M.clone(s);
      } else if (item.kind === 'line') {
        if (full.lines[id].speed == null) delete net.lines[id].speed;
        else net.lines[id].speed = full.lines[id].speed;
      } else {
        const link = full.links[id];
        need(link.a); need(link.b);
        (net.links ||= {})[id] = M.clone(link);
      }
    }
    // 既有站只带入本批线路必需的站台层和方向。另选站厅扩建时才变更站厅规模。
    const lines = new Set();
    for (const id of segs) {
      const s = net.segments[id], lid = s.line;
      lines.add(lid);
      for (const sid of [s.a, s.b]) {
        const st = net.stations[sid], desired = full.stations[sid];
        for (const f of fields) {
          if (desired[f]?.[lid] != null) (st[f] ||= {})[lid] = M.clone(desired[f][lid]);
          else if (st[f]) delete st[f][lid];
        }
      }
    }
    for (const lid of lines) {
      const line = net.lines[lid], parts = M.lineSegs(net, lid);
      const members = new Set(parts.flatMap(s => [s.a, s.b]));
      for (const k of ['root', 'main']) {
        if (members.has(full.lines[lid][k]) && !off.lines[lid]) line[k] = full.lines[lid][k];
        if (line[k] && !members.has(line[k])) line[k] = k === 'root' ? parts[0].a : null;
      }
      if (line.branchNames) for (const k in line.branchNames) if (!members.has(k)) delete line.branchNames[k];
    }
    const bad = M.validate(net);
    if (bad) return fail(bad);
    M.normalizeLevels(net);
    M.pruneShared(net);
    return { net, chosen, stations, segs };
  }
  G.previewBatch = function (keys) {
    if (!this.draft || this.draft.liveSnap || this.pending || this.jumping) return fail('请先结束拖动或等待结算完成。');
    const plan = candidate(this, keys);
    if (plan.reason) return plan;
    // 预览沿用正式核价，包含配车、拆迁、施工冲突及双城分账。临时草案有独立的编译缓存。
    const preview = Object.create(this);
    preview.draft = this.newDraft(plan.net);
    const ev = preview.draftEval(), can = preview.canConfirm();
    return { ...plan, ...can, ev, draft: preview.draft };
  };
  G.confirmBatch = function (keys, expected) {
    const p = this.previewBatch(keys);
    if (!p.ok) return p;
    if (expected && (expected.draft !== this.draft || expected.ver !== this.draft.ver ||
      Math.abs(expected.total - p.ev.total) > .001)) return fail('草案或费用已变化，请核对本批报价后再确认。');
    const original = this.draft;
    this.model.cancelPredict();
    this.draft = p.draft;
    p.draft.batchRemainder = original.net;
    const outcome = this.confirmDraft();
    if (!outcome.ok) { this.draft = original; return outcome; }
    return { ok: true, ev: p.ev, net: this.net };
  };

  // 已建对象的编号不变，回填实际支付记录。保留尚未选中的线形、扩建和其他修改。
  G.remainingDraft = function (full, before) {
    for (const k of ['stations', 'segments', 'links']) for (const obj of Object.values(this.net[k] || {})) {
      const dst = full[k]?.[obj.id];
      if (!dst) continue;
      // 跨层换乘若先建了原计划的副层，它就成为主层。保留未建线路的真实站台层。
      if (k === 'stations' && !before.stations[obj.id] && obj.type !== dst.type && dst.lv) {
        const lv = {};
        for (const lid of M.stationLines(full, obj.id)) {
          const type = M.platType(dst, lid);
          if (type !== obj.type) lv[lid] = type;
        }
        dst.type = obj.type; dst.lv = lv;
      }
      for (const f of ['built', 'site', 'paidLen', 'buildPayments', 'replayFrom']) {
        if (obj[f] != null) dst[f] = M.clone(obj[f]);
      }
      if (k === 'segments') { dst.base = null; delete dst.tkSplit; }
    }
    if (!M.evaluate(full, this.net, this.city, this.clock.y).changed) return null;
    const rest = this.newDraft(full);
    // 恢复以前的撤销快照会拆掉刚建成的车站。以本批建成后的现网为新的撤销起点。
    rest.undo.push(JSON.stringify(this.net));
    return rest;
  };
})(window.CM);
