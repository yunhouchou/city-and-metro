'use strict';
// 年度报告只读正式线网和已完成的经营结果。年内按站、线累计，归档时只留汇总、月序列和六个奖项。
(function (CM) {
  const A = CM.Annual = {}, U = CM.U;
  const number = v => Number.isFinite(v) ? v : 0;
  const label = v => typeof v === 'string' ? v.slice(0, 96) : '';
  const own = (table, key) => Object.hasOwn(table, key) ? table[key] : undefined;
  const yearDays = y => 337 + U.daysInMonth(y, 2);
  const fields = ['fare','civicDiscount','civicSub','peakGrant','commerce','ops','todCost','ppp','pppOut','interest','penalty','grant','reward','construction','principal'];
  function addLedger(sum, row, sign = 1) {
    for (const key of fields) sum[key] = number(sum[key]) + sign * number(row[key]);
    return sum;
  }
  function netIncome(f) {
    return f.fare + f.civicSub + f.commerce + f.ppp - f.pppOut - f.ops - f.todCost - f.interest - f.penalty;
  }
  function regions(city) {
    const rows = city.regions.map(r => ({ id: r.id, name: r.name, skip: r.scenic || r.empty, pop: 0, jobs: 0 }));
    for (let i = 0; i < city.N; i++) {
      const r = rows[city.region[i]];
      if (r) { r.pop += city.pop[i]; r.jobs += city.jobs[i]; }
    }
    return rows;
  }
  function network(C) {
    const tracks = new Set(), lines = new Set();
    let km = 0;
    for (const r of C.routes) {
      lines.add(r.lineId);
      for (const leg of r.legSegs) for (const ref of leg) {
        const cs = C.segs.get(ref.id);
        if (!cs) continue;
        const key = CM.Metro.trackKey(cs.seg);
        if (!tracks.has(key)) { tracks.add(key); km += cs.g.lenM / 1000; }
      }
    }
    return { km, stations: C.serviced.filter(Boolean).length, lines: lines.size };
  }
  // 按实际投入运营的线路判断。改名、增开交路、既有线延长或拆分均不算新线。
  function isNew(C, lid, y) {
    let built = false;
    for (const r of C.routes) if (r.lineId === lid) {
      for (const leg of r.legSegs) for (const ref of leg) {
        const seg = C.segs.get(ref.id)?.seg;
        if (seg?.built?.[0] !== y || seg.inherited || seg.tk || seg.lh?.length || seg.replayFrom) return false;
        built = true;
      }
    }
    return built;
  }
  function start(y, base, m = 1, d = 1) {
    return { y, m, d, days: 0, last: 0, months: Array.from({ length: 12 }, () => ({ days: 0, metro: 0 })),
      trips: 0, commTime: 0, commTrips: 0, base, lines: {}, stops: {}, finance: {} };
  }

  // 旧存档只有月度快照和账本。仅补录 12 个月齐全的年份，不用今天的线网或站名推断当时的评选。
  function history(g) {
    const rows = new Map(g.history.map(h => [U.ymIndex(h.y, h.m), h])), byYear = new Map(), result = [];
    for (const entry of g.econ.ledger) {
      const y = entry.y;
      if (!entry.closed || y >= g.clock.y || !Number.isInteger(y)) continue;
      if (!byYear.has(y)) byYear.set(y, []);
      byYear.get(y).push(entry);
    }
    for (const [y, ledger] of byYear) {
      if (ledger.length !== 12 || !ledger.every((r,i) => r.m === i + 1 && r.days === U.daysInMonth(y, i + 1))) continue;
      const past = ledger.map(r => rows.get(U.ymIndex(r.y, r.m)));
      if (past.some(h => !h || ![h.riders, h.share, h.commute].every(Number.isFinite))) continue;
      const days = yearDays(y), finance = {};
      const months = ledger.map((r,i) => {
        addLedger(finance, r);
        return { days: r.days, riders: past[i].riders };
      });
      const avg = k => past.reduce((s,h,i) => s + h[k] * months[i].days, 0) / days;
      result.push({ y, legacy: true, days, months, riders: avg('riders'), share: avg('share'), commute: avg('commute'),
        profit: netIncome(finance), finance, awards: {} });
    }
    return result;
  }
  function validWork(w, y) {
    const table = value => value && typeof value === 'object' && !Array.isArray(value);
    return w?.y === y && Number.isInteger(w.days) && w.days >= 0 && w.days <= yearDays(y) &&
      Array.isArray(w.months) && w.months.length === 12 && w.months.every(r => Number.isFinite(r?.metro) && Number.isInteger(r.days)) &&
      Array.isArray(w.base) && w.base.every(r => r && Number.isFinite(r.pop) && Number.isFinite(r.jobs)) &&
      table(w.lines) && table(w.stops) && table(w.finance) &&
      Object.values(w.lines).every(r => Number.isFinite(r?.days) && Number.isFinite(r.net) && Number.isFinite(r.riders)) &&
      Object.values(w.stops).every(r => Number.isFinite(r?.flow));
  }
  A.init = function (g, saved) {
    const { y, m, d } = g.clock, valid = saved?.v === 1 && Array.isArray(saved.years);
    const years = valid ? saved.years.filter(r => Number.isInteger(r?.y) && r.y < y && r.awards && r.finance &&
      Array.isArray(r.months) && r.months.length === 12 && r.months.every(a => Number.isFinite(a?.days))) : history(g);
    const current = valid && validWork(saved.current, y) ? saved.current : start(y, regions(g.city), m, d);
    // 从旧档中途开始记录时扣除本月开始记录前已经入账的收支。
    if (current !== saved?.current && d > 1) addLedger(current.finance, g.econ.cur, -1);
    g.annual = { v: 1, years, current, prior: valid && saved.prior || {} };
  };
  A.capture = function (g) {
    const { y, m, d } = g.clock, dt = g.dayType(), day = g.model.dailyFor(dt);
    const close = d === U.daysInMonth(y, m), final = close && m === 12;
    const sample = { y, m, d, close, metro: number(day?.metro), trips: number(day?.trips),
      commTime: dt === 'wd' ? number(day?.commTime) : 0, commTrips: dt === 'wd' ? number(day?.commTrips) : 0,
      C: g.compiled, detail: CM.Finance.forDay(g, dt) };
    if (final) sample.end = { net: network(g.compiled), areas: regions(g.city) };
    return sample;
  };
  function summarize(w, prior, net, areas, finance) {
    const { y, days } = w, partial = days !== yearDays(y);
    const awards = { busy: null, growth: null, profit: null, loss: null, region: null, newLine: null };
    function nominate(k, name, value) {
      if (!Number.isFinite(value) || (k === 'loss' ? value >= 0 : value <= 0)) return;
      const best = awards[k];
      if (!best || (k === 'loss' ? value < best.value : value > best.value)) awards[k] = { name: label(name), value };
    }
    let newStations = 0, pop = 0, jobs = 0;
    for (const s of Object.values(w.stops)) {
      if (s.fresh) newStations++;
      nominate('busy', s.name, s.flow);
    }
    for (const [id, row] of Object.entries(w.lines)) {
      nominate('profit', row.name, row.net);
      nominate('loss', row.name, row.net);
      const daily = row.riders / row.days, prev = own(prior, id);
      if (row.fresh) nominate('newLine', row.name, daily);
      if (!partial && Number.isFinite(prev) && prev > 0) nominate('growth', row.name, daily / prev - 1);
    }
    const base = new Map(w.base.map(r => [r.id, r]));
    for (const r of areas) {
      pop += r.pop; jobs += r.jobs;
      const old = base.get(r.id);
      if (!r.skip && old) nominate('region', r.name, Math.round(r.pop - old.pop + r.jobs - old.jobs));
    }
    let metro = 0;
    const months = w.months.map(r => {
      metro += r.metro;
      return { days: r.days, riders: r.days ? r.metro / r.days : null };
    });
    return { y, ...net, days, partial, from: [w.m,w.d], months, newStations, pop: Math.round(pop), jobs: Math.round(jobs),
      riders: days ? metro / days : null, share: w.trips > 0 ? metro / w.trips : null,
      commute: w.commTrips > 0 ? w.commTime / w.commTrips : null, finance, profit: netIncome(finance), awards };
  }
  A.commit = function (g, sample) {
    const { y, m, d, detail, C, end } = sample, state = g.annual;
    if (!state || state.current.y !== y || state.current.last >= m * 32 + d) return;
    const w = state.current, month = w.months[m - 1];
    w.last = m * 32 + d;
    w.days++; month.days++; month.metro += sample.metro;
    w.trips += sample.trips; w.commTime += sample.commTime; w.commTrips += sample.commTrips;
    if (detail.ready) {
      for (const { id, name, flow } of detail.stations) {
        let r = own(w.stops, id);
        if (!r) {
          const s = C.net.stations[id];
          r = w.stops[id] = { fresh: s?.built?.[0] === y && !s.inherited && !s.tk, flow: 0 };
        }
        r.name = name; r.flow += number(flow);
      }
      for (const { lid, L, riders, net } of detail.lines) {
        let r = own(w.lines, lid);
        if (!r) r = w.lines[lid] = { fresh: isNew(C, lid, y), days: 0, riders: 0, net: 0 };
        r.name = L.name; r.days++; r.riders += number(riders); r.net += number(net);
      }
    }
    if (sample.close) {
      const ledger = g.econ.ledger[g.econ.ledger.length - 1];
      if (ledger?.y === y && ledger.m === m && ledger.closed) addLedger(w.finance, ledger);
    }
    if (!end) return;
    const report = summarize(w, state.prior, end.net, end.areas, w.finance);
    state.years.push(report);
    state.prior = {};
    if (!report.partial) for (const [id, row] of Object.entries(w.lines)) state.prior[id] = row.riders / row.days;
    state.current = start(y + 1, end.areas);
    g.emit('annualReady', report);
  };
  // 仅在玩家打开本年进度时取一次实时线网与片区。不能把新年首月的拨款或自动投资带进上一年度。
  A.preview = function (g) {
    const a = g.annual, w = a.current, finance = addLedger({}, w.finance);
    if (!g.econ.cur.closed && g.econ.cur.y === w.y) addLedger(finance, g.econ.cur);
    return { ...summarize(w, a.prior, network(g.compiled), regions(g.city), finance), live: true };
  };
})(window.CM);
