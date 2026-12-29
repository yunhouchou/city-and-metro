'use strict';
// 收藏册只读取正式线网和已发布的客流。不会触发求解、构建草案或写入存档。
(function (CM) {
  function groups(size) {
    const parents = Int32Array.from({ length: size }, (_, i) => i);
    function find(i) {
      while (i !== parents[i]) {
        parents[i] = parents[parents[i]];
        i = parents[i];
      }
      return i;
    }
    return { find, join(a, b) { parents[find(b)] = find(a); } };
  }

  // 同一座桥或隧道只取一次水体样本。沿用城市纪事的水体识别和 30 米下限。
  const water = new WeakMap();
  function spans(city, cs) {
    const cache = water.get(cs);
    if (cache && cache.year === city.terrainYear) return cache.spans;
    const spans = city.waterCrossings(cs.g.pts);
    water.set(cs, { year: city.terrainYear, spans });
    return spans;
  }
  function crosses(actual, name) {
    if (!actual || !name) return false;
    // 广州部分水面只标了航道名。珠江涌为支涌，不计入主河道。
    if (name === '珠江') return /^(珠江(西航道|北汊|前航道|后航道)?|前航道|后航道)$/.test(actual);
    return actual.includes(name);
  }
  function crossings(city, tracks, name) {
    const lines = new Set(), parts = [], ends = new Map();
    if (!city?.waterCrossings) return { lines: 0, count: 0 };
    for (const { cs, lids } of tracks.values()) {
      if (!(cs.g.waterM > 0)) continue;
      const hits = spans(city, cs);
      for (let k = 0; k < hits.length; k++) {
        const hit = hits[k];
        if (!crosses(hit.name, name)) continue;
        const i = parts.push({ m: hit.m, lids }) - 1;
        // 跨水区段若被水中虚拟节点一分为二，两半仍为同一处跨越。
        function endpoint(id, point) {
          if (!city.waterAt?.(point[0], point[1])) return;
          if (!ends.has(id)) ends.set(id, []);
          ends.get(id).push(i);
        }
        if (!k) endpoint(cs.seg.a, cs.g.pts[0]);
        if (k === hits.length - 1) endpoint(cs.seg.b, cs.g.pts.at(-1));
      }
    }
    const merged = groups(parts.length), lengths = new Map();
    for (const indices of ends.values()) for (const i of indices) merged.join(indices[0], i);
    parts.forEach((p, i) => {
      const key = merged.find(i);
      lengths.set(key, (lengths.get(key) || 0) + p.m);
    });
    let count = 0;
    for (const m of lengths.values()) if (m > 30) count++;
    parts.forEach((p, i) => {
      if (lengths.get(merged.find(i)) > 30) for (const lid of p.lids) lines.add(lid);
    });
    return { lines: lines.size, count };
  }

  function measure(g) {
    const m = g?.model, C = g?.compiled, net = m?.net, sd = m?.stDaily;
    const tracks = new Map(), networks = [];
    const result = {
      km: 0, lines: 0, stations: 0, passengerStops: 0, connectedLines: 0, transfers: 0,
      share: 0, rides: 0, networks, crossings: name => crossings(g?.city, tracks, name)
    };
    if (!C || net?.C !== C || m.dailyStale || !m.daily || !sd || sd.inn.length !== C.stations.length) return result;
    result.share = m.daily.metroShare || 0;
    result.rides = m.daily.metro || 0;
    const periods = ['wd', 'we'].flatMap(day => m.resultsFor(day).per);
    const legacy = new Set(), keys = new Map();
    // 接管线路如有延伸，只计延伸的自建段。其他线共用既有轨道不算新建。
    for (const [id, cs] of C.segs) {
      const key = CM.Metro.trackKey(cs.seg);
      keys.set(id, key);
      if (cs.seg.tk || cs.seg.inherited) legacy.add(key);
    }
    const hubs = groups(C.stations.length), components = groups(C.stations.length);
    const served = new Map(), lines = new Set(), passengerLegs = [];
    function stop(i, lid) {
      if (!served.has(i)) served.set(i, new Set());
      served.get(i).add(lid);
    }
    C.routes.forEach((rt, r) => {
      if (!periods.some(p => p.freq?.length === C.routes.length && CM.Model.boardFreq(p, net, r) > 0)) return;
      const lid = rt.lineId;
      // 只看列车实际停靠的两站。快车、支线和区间车可以共享轨道，虚拟点不算站。
      rt.legSegs.forEach((refs, k) => {
        let allBuilt = true;
        for (const ref of refs) {
          const key = keys.get(ref.id);
          if (!key || legacy.has(key)) { allBuilt = false; continue; }
          if (!tracks.has(key)) {
            const cs = C.segs.get(ref.id);
            tracks.set(key, { cs, lids: new Set() });
            result.km += cs.g.lenM / 1000;
          }
          tracks.get(key).lids.add(lid);
        }
        if (!allBuilt || !refs.length) return;
        const a = rt.stIdx[k], b = rt.stIdx[(k + 1) % rt.stIdx.length];
        stop(a, lid); stop(b, lid);
        components.join(a, b);
        lines.add(lid);
        if (sd.routeBoard[r] > 0) passengerLegs.push([a, lid]);
      });
    });
    result.lines = lines.size;
    for (const { a, b } of net.acc?.transfers || C.links || []) {
      if (!served.has(a) || !served.has(b)) continue;
      hubs.join(a, b);
      components.join(a, b);
    }
    // 同一换乘通道的两端是一座枢纽。保留各站坐标，地标查询不使用虚构的中点。
    const byHub = new Map(), byComponent = new Map();
    for (const [i, lids] of served) {
      const key = hubs.find(i);
      if (!byHub.has(key)) byHub.set(key, { members: [], lines: new Set(), flow: 0 });
      const h = byHub.get(key), { id, x, y } = C.stations[i];
      h.members.push({ id, x, y });
      for (const lid of lids) h.lines.add(lid);
      h.flow += sd.inn[i] + sd.out[i] + sd.xfer[i];
    }
    result.stations = byHub.size;
    // “第一条地铁”按实际停站数计算。共用同一换乘枢纽的不同车站仍是两次停靠；
    // 同一线路在不同连通分量的交路不能借用另一分量的客流。
    const withRiders = new Map();
    for (const [i, lid] of passengerLegs) {
      const key = components.find(i);
      if (!withRiders.has(key)) withRiders.set(key, new Map());
      withRiders.get(key).set(lid, 0);
    }
    for (const [i, lids] of served) {
      const counts = withRiders.get(components.find(i));
      for (const lid of lids) if (counts?.has(lid)) {
        const n = counts.get(lid) + 1;
        counts.set(lid, n);
        result.passengerStops = Math.max(result.passengerStops, n);
      }
    }
    for (const [i, h] of byHub) {
      const key = components.find(i);
      if (!byComponent.has(key)) byComponent.set(key, { lineIds: new Set(), transfers: 0, stops: [] });
      const n = byComponent.get(key);
      n.stops.push({ ...h.members[0], members: h.members, lines: h.lines.size, flow: h.flow });
      if (h.lines.size > 1) n.transfers++;
      for (const lid of h.lines) n.lineIds.add(lid);
    }
    let best = -1;
    for (const { lineIds, stops, transfers } of byComponent.values()) {
      const lines = lineIds.size;
      networks.push({ lines, stops, transfers });
      // “换乘成网”的两项要求必须在同一网络达成。
      const score = Math.min(3, lines) + Math.min(3, transfers);
      if (score > best || (score === best && lines > result.connectedLines)) {
        best = score;
        result.connectedLines = lines;
        result.transfers = transfers;
      }
    }
    return result;
  }
  CM.AlbumMetrics = { measure };
})(window.CM);
