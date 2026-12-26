'use strict';
// 单区出行去向。面板只保留当前出发地、当前时段的三份前五名，不向模拟或存档写入明细。
(function (CM) {
  const cache = new WeakMap();

  function snapshot(m, minute) {
    const dayType = m.dayType, period = m.hourPeriod[Math.floor(minute / 60) % 24];
    const P = m.ctxs[dayType].per[period], published = m.results?.[dayType].per[period];
    // 求解中的路程表可能尚未对齐，须等到该时段的统计与路程表属于同一轮。
    const ready = !!(published && m.od?.skim && m.fn && !m.retired && !m.refreshing && !m.solving &&
      P.warmStart?.epoch !== m.epoch && P.stats === published.stats && P.skimLay === m.od.skim && m.periodUsable(P));
    const key = [m.version, dayType, period, ready].join('/');
    return { dayType, period, ready, key };
  }

  // 需求按居住地分行。选区既是居民去程的起点，也可能是其他小区居民的工作地或到访设施。
  // 借用道路表的双向邻区索引和返程位置，只从相关邻区取回以本区为出发地的返程记录。
  function departures(m, z) {
    const od = m.od, lay = od.skim, rows = [];
    for (let k = od.start[z]; k < od.start[z + 1]; k++) {
      const d = m.fn.hostZ[od.dest[k]];
      if (d !== z) rows.push({ k, i: z, dir: 0, z: d });
    }
    for (let r = lay.start[z]; r < lay.start[z + 1]; r++) {
      const i = lay.dest[r];
      if (i === z) continue;
      for (let k = od.start[i]; k < od.start[i + 1]; k++) {
        if (lay.pkR[k] === r) rows.push({ k, i, dir: 1, z: i });
      }
    }
    return rows;
  }

  // 求解时的全站路程表会被其它时段复用或释放。按需恢复本区实际用到的进站行，
  // 包括设施返程和接驳车站，查询后立即释放临时路径和工作数组。
  function stationCosts(net, P, prm) {
    if (!net?.R) return null;
    const N = net.N, nn = net.nNodes, routes = new Map(), heap = new CM.U.Heap(256);
    const cost = new Float32Array(net.nE), tAct = new Float32Array(net.nE);
    CM.Model.fillMetroCosts(net, P, prm, cost, tAct, new Uint8Array(N));
    const work = { dist: new Float64Array(nn), dtm: new Float32Array(nn), dkm: new Float32Array(nn) };
    const scratch = { dq: new Uint16Array(nn), order: new Int32Array(nn), nOrd: new Int32Array(1) };
    // 保持与求解器相同的 [进站 * N + 出站] 访问方式，无需为查询分配 N² 矩阵。
    function field(name) {
      return new Proxy({}, { get(_, index) {
        const s = Math.floor(index / N);
        let row = routes.get(s);
        if (!row) {
          row = { ...scratch, gt: new Float32Array(N), tm: new Float32Array(N), km: new Float32Array(N) };
          CM.Model.metroTree(net, cost, tAct, s, work, row, heap, prm.xpen, s);
          routes.set(s, row);
        }
        return row[name][index % N];
      } });
    }
    return { gt: field('gt'), tm: field('tm'), km: field('km') };
  }

  function byDestination(m, z, info) {
    const { dayType, period } = info;
    const P = m.ctxs[dayType].per[period], published = m.results[dayType].per[period];
    const dest = new Map();
    if (!(published.zTrips[z] > 0)) return [];
    const rows = departures(m, z), prm = m.params();
    m.splitZoneOD(P, period, rows, stationCosts(m.net, P, prm), prm);
    let metro = 0, other = 0;
    for (const row of rows) {
      if (!(row.all > 0)) continue;
      let d = dest.get(row.z);
      if (!d) {
        d = { z: row.z, metro: 0, other: 0, car: 0 };
        dest.set(row.z, d);
      }
      d.metro += row.metro;
      d.other += row.all - row.metro;
      d.car += row.car;
      metro += row.metro;
      other += row.all - row.metro;
    }
    // 末轮分配后路况和班次已更新。按最新成本估算去向，地铁及非地铁总数分别对齐已发布的小区统计。
    const scaleM = metro > 0 ? published.zMetro[z] / metro : 0;
    const scaleO = other > 0 ? (published.zTrips[z] - published.zMetro[z]) / other : 0;
    // 伦敦、纽约另列道路出行中的公交占比。其余地图的公交已在方式选择中扣除。
    const bus = CM.DATA.bg?.busShare;
    const scaleC = scaleO * (bus ? 1 - CM.U.interp(bus, m.year) : 1);
    for (const d of dest.values()) {
      d.metro *= scaleM;
      d.all = d.metro + d.other * scaleO;
      d.car *= scaleC;
    }
    return Array.from(dest.values());
  }

  function rank(m, info, dest, mode) {
    const total = dest.reduce((sum, d) => sum + d[mode], 0);
    const items = dest.filter(d => d[mode] > 0).sort((a, b) => b[mode] - a[mode] || a.z - b.z)
      .slice(0, 5).map(d => ({ z: d.z, x: m.zCx[d.z], y: m.zCy[d.z], value: d[mode], share: d[mode] / total }));
    return { ...info, mode, total, items };
  }

  CM.ZoneOD = {
    key(m, minute) { return snapshot(m, minute).key; },
    query(m, z, minute, mode = 'all') {
      const info = snapshot(m, minute);
      if (!Number.isInteger(z) || z < 0 || z >= m.Z) info.ready = false;
      if (mode !== 'car' && mode !== 'metro') mode = 'all';
      const saved = cache.get(m);
      if (info.ready && saved?.z === z && saved.key === info.key) return saved[mode];
      Object.assign(info, { z, x: m.zCx[z], y: m.zCy[z] });
      if (!info.ready) return { ...info, mode, total: 0, items: [] };
      const dest = byDestination(m, z, info), result = { z, key: info.key };
      for (const id of ['all', 'car', 'metro']) result[id] = rank(m, info, dest, id);
      cache.set(m, result);
      return result[mode];
    },
    clear(m) { cache.delete(m); }
  };
})(window.CM);
