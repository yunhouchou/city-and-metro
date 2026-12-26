'use strict';
// 民意回应独立于政府任务和可选挑战，不占名额。只有玩家主动接取才改变账目和满意度。
(function (CM) {
  const C = CM.Civic = {}, U = CM.U;
  const specs = [
    { id: 'student', title: '学生票', rate: .8, bonus: 3, need: 12,
      rule: '上学乘车享半价', note: '按模型中的上学地铁人次和当日平均票价估算。' },
    { id: 'senior', title: '老年票', rate: .9, bonus: 4, need: 12,
      rule: '老年乘客非高峰免费', note: '按日间平峰和夜间客流估算，剔除上学、通勤后取 10% 作为老年出行。' },
    { id: 'commute', title: '通勤优惠', rate: .5, bonus: 3, need: 12,
      rule: '每月满 40 次后享七折', note: '按每个工作日通勤往返两次估算，从当月第 21 个工作日起对通勤客流打折。' },
    { id: 'peak', title: '早高峰疏运', rate: .25, bonus: 3, need: 3,
      rule: '连续 3 个月早高峰满载率不超过 105%', note: '按目标线路每月底最拥挤区段考核，停运不计。达标时一次补贴接取后新购且仍配属本线的列车，按车队登记价计算。' }
  ];
  const [student, senior, commute, peak] = specs, limit = 1.05, duration = 18, benefit = 12;
  const num = v => Number.isFinite(v) && v > 0 ? v : 0;
  const blank = (state = 'open') => ({ state, months: 0 });
  const running = (item, id) => item.state === 'active' || (id !== 'peak' && item.state === 'done');
  const date = ym => Math.floor(ym / 12) + ' 年 ' + (ym % 12 + 1) + ' 月';
  C.enabled = g => !!g && !g.tutorial && !g.noTasks;
  C.init = function (g, saved) {
    // 状态只保存时间、目标与进度，折扣率、补贴率和加分一律取本版规则。
    const items = {};
    for (const def of specs) {
      const id = def.id, v = saved?.v === 1 && saved.items?.[id];
      let item = blank();
      if (v && ['declined','expired'].includes(v.state)) item.state = v.state;
      if (v && ['active','done'].includes(v.state) && Number.isInteger(v.accepted) && v.accepted <= g.ym() &&
          (v.start === v.accepted || v.start === v.accepted + 1) && Number.isInteger(v.months) &&
          v.months >= 0 && (v.state === 'done' ? v.months === def.need && Number.isInteger(v.completed) &&
            v.completed <= g.ym() && v.completed >= v.start + def.need : v.months < def.need)) {
        item = { state: v.state, start: v.start, accepted: v.accepted, months: v.months };
        if (item.state === 'done') item.completed = v.completed;
        if (id === 'peak') {
          if (typeof v.lid !== 'string' || !Number.isSafeInteger(v.firstTrain) || v.firstTrain < 1) item = blank();
          else Object.assign(item, { lid: v.lid, firstTrain: v.firstTrain, lineName: String(v.lineName || '').slice(0,96),
            grant: num(v.grant), cost: num(v.cost) });
        }
      }
      items[id] = item;
    }
    g.civic = { v: 1, items, last: g.ym() - 1 };
  };

  // 仅复用已解算的出行目的、日型和时段。上学、通勤与其他出行互斥，不对跨境附加费打折。
  function fares(g, dt, day, wdBefore) {
    if (!day?.ready || !(day.metro > 0 && day.fare > 0)) return [0,0,0];
    const price = day.fare / day.metro / 10000;
    const school = Math.min(day.metro, num(day.mSC)), work = Math.min(day.metro - school, num(day.mHW));
    const per = g.model.resultsFor(dt)?.per || [];
    let other = 0;
    for (const p of [1,3]) {
      const s = per[p]?.stats;
      if (s) other += num(s.metro - num(s.mHW) - num(s.mSC)) * g.model.pHours[p];
    }
    return [school * price * .5, Math.min(other, day.metro - school - work) * price * .1,
      dt === 'wd' && wdBefore >= 20 ? work * price * .3 : 0];
  }
  function monthly(g) {
    const { y, m } = g.clock, days = U.daysInMonth(y,m);
    let wd = 0;
    for (let d = 1; d <= days; d++) if (CM.Model.dayType(y,m,d) === 'wd') wd++;
    const a = fares(g, 'wd', g.model.dailyFor('wd'), 20), b = fares(g, 'we', g.model.dailyFor('we'), 0);
    return [a[0] * wd + b[0] * (days - wd), a[1] * wd + b[1] * (days - wd), a[2] * Math.max(0, wd - 20)];
  }
  function total(items, amounts, days) {
    const result = { discount: 0, subsidy: 0, peakGrant: 0 };
    for (const [i,def] of [student,senior,commute].entries()) {
      if (!running(items[def.id], def.id)) continue;
      result.discount += amounts[i] / days;
      result.subsidy += amounts[i] * def.rate / days;
    }
    return result;
  }
  C.average = function (g) {
    if (!g.civic || !C.enabled(g)) return { discount: 0, subsidy: 0 };
    return total(g.civic.items, monthly(g), U.daysInMonth(g.clock.y,g.clock.m));
  };
  // 接取时固定线路与第一辆可申领新车的序号。转走、已出售和接取前买的列车均不计。
  function purchaseCost(g, item) {
    let cost = 0;
    for (const t of g.fleet?.trains || []) {
      if (t.line === item.lid && t.bought >= item.accepted && /^T\d+$/.test(t.id) &&
          Number(t.id.slice(1)) >= item.firstTrain) cost += num(t.cost);
    }
    return cost;
  }
  function worst(g, lid) {
    const rows = CM.Tasks.crowdOf(g);
    return rows.find(r => (!lid || r.lid === lid) && g.net.lines[r.lid] &&
      !r.noTrain && r.load > 0 && Number.isFinite(r.lf));
  }
  C.forDay = function (g, dt, day) {
    if (!g.civic || !C.enabled(g)) return { discount: 0, subsidy: 0, peakGrant: 0 };
    const items = g.civic.items, p = items.peak, {y,m,d} = g.clock;
    const active = ['student','senior','commute'].some(id => running(items[id],id));
    const result = active ? total(items, fares(g,dt,day,g.econ.cur.wdDays || 0),1) : { discount: 0, subsidy: 0, peakGrant: 0 };
    if (p.state !== 'active' || d !== U.daysInMonth(y,m) || g.ym() < p.start ||
        g.ym() >= p.start + duration || g.civic.last >= g.ym()) return result;
    const line = worst(g, p.lid);
    result.peakMet = !!line && line.lf <= limit;
    if (result.peakMet && p.months + 1 === peak.need) {
      result.cost = purchaseCost(g, p);
      result.peakGrant = result.cost * peak.rate;
      if (g.econ.cityAccounts) result.peakAccount = CM.Guangfo.cityAt(g.city, g.compiled.stations[line.a]?.x, g.compiled.stations[line.a]?.y);
    }
    return result;
  };

  // 此时账本已经封账，时钟仍是上个月。整个状态包含在游戏的月结回滚点内。
  C.closeMonth = function (g, result) {
    const ym = g.ym(), state = g.civic;
    if (!state || !C.enabled(g) || state.last >= ym) return;
    state.last = ym;
    const row = g.econ.ledger.at(-1);
    for (const def of specs) {
      const t = state.items[def.id];
      if (t.state !== 'active' || t.start > ym) continue;
      const rush = def === peak;
      const valid = rush ? result.peakMet : row?.days === U.daysInMonth(row.y, row.m) && row.fare + row.civicDiscount > 0;
      t.months = valid ? t.months + 1 : 0;
      if (t.months === def.need) {
        t.state = 'done'; t.completed = ym + 1;
        if (rush) { t.cost = result.cost; t.grant = result.peakGrant; }
        const text = def.title + '达标，满意度目标 +' + def.bonus + (rush ? '（12 个月）' : '（实施期间）');
        g.logEvent({ tag: '民意', title: text, desc: rush ? t.lineName + '连续 3 个月达到疏运目标，购车补助 ' + U.fmtMoney(t.grant) : '已连续实施 12 个完整月，政府每月继续补偿票价优惠。' });
        if (!g.jumping) g.emit('toast', { kind: 'good', text });
      } else if (rush && ym + 1 >= t.start + duration) {
        state.items.peak = blank('expired');
        const text = '早高峰疏运已到期，无处罚，可重新选择';
        g.logEvent({ tag: '民意', title: text, desc: t.lineName + '未连续达标，本次没有购车补助。' });
        if (!g.jumping) g.emit('toast', { kind: 'info', text });
      }
    }
  };
  function rewarded(t, id, ym) {
    return t.state === 'done' && (id !== 'peak' || ym < t.completed + benefit);
  }
  C.satisfaction = function (g) {
    if (!g.civic || !C.enabled(g)) return 0;
    return specs.reduce((n, d) => n + (rewarded(g.civic.items[d.id], d.id, g.ym()) ? d.bonus : 0), 0);
  };
  C.list = function (g) {
    if (!C.enabled(g) || !g.civic) return [];
    const ym = g.ym(), items = g.civic.items;
    const ready = g.model.trafficReady(), paid = g.model.daily?.fare > 0 && g.model.daily?.metro > 0;
    const amounts = ready ? monthly(g) : [0,0,0], line = ready && worst(g, items.peak.lid);
    return specs.map((def, i) => {
      const id = def.id, t = items[id], rush = def === peak;
      const on = running(t, id), done = t.state === 'done';
      let state = t.state, reason = '';
      if (state === 'open') {
        if (!ready) reason = '交通数据更新中，稍后再试。';
        else if (rush && !(line?.lf > limit)) reason = '工作日早高峰满载率超过 105% 的线路可申请疏运。';
        else if (!rush && !paid) reason = '有付费地铁客流后即可接受。';
        if (reason) state = 'locked';
      } else if (rush && on && !line) reason = '当前无有效的早高峰客流，无法计入达标月份。';
      else if (rush && done) reason = ym < t.completed + benefit ?
        '满意度加成至 ' + date(t.completed + benefit - 1) + '。' : '本次满意度加成已结束。';
      const discount = rush ? (done ? t.cost : on ? purchaseCost(g, t) : 0) : amounts[i];
      return { ...def, state, months: t.months, running: on, rewarded: rewarded(t, id, ym), reason,
        start: t.start != null ? date(t.start) : '', discount, subsidy: rush && done ? t.grant : discount * def.rate,
        lid: rush ? t.lid || line?.lid : null, lf: rush && line ? line.lf : null,
        lineName: rush ? (line && g.net.lines[line.lid]?.name) || t.lineName || '' : '',
        left: rush && on ? Math.max(0, Math.min(duration, t.start + duration - ym)) : duration };
    });
  };
  C.act = function (g, id, action) {
    const fail = reason => ({ ok: false, reason });
    if (!C.enabled(g) || !g.civic || g.jumping || g.pending || g.settlementError || g.econ.failed)
      return fail('当前无法更改民意任务。');
    const row = C.list(g).find(r => r.id === id);
    if (!row) return fail('找不到这项任务。');
    const ym = g.ym(), items = g.civic.items;
    if (action === 'accept' && row.state === 'open') {
      const t = { ...blank('active'), accepted: ym, start: ym + (g.clock.d > 1 ? 1 : 0) };
      if (id === 'peak') Object.assign(t, { lid: row.lid, lineName: row.lineName, firstTrain: g.fleet?.seq || 1, cost: 0, grant: 0 });
      items[id] = t;
    } else if (action === 'decline' && row.state === 'open') items[id] = blank('declined');
    else if (action === 'reopen' && ['declined','expired'].includes(row.state)) items[id] = blank();
    else if (action === 'stop' && row.running) items[id] = blank();
    else return fail(row.reason || '状态已经改变，请查看任务进度。');
    if (action === 'accept' || action === 'stop') {
      g.logEvent({ tag: '民意', title: (action === 'accept' ? '接受' : '停止') + '「' + row.title + '」',
        desc: (row.lineName ? row.lineName + ' · ' : '') + (action === 'accept' ? row.rule : '已清除进度，无额外处罚。') });
    }
    if (CM.Voices) CM.Voices.cache = null;
    g.touch();
    return { ok: true };
  };
})(window.CM);
