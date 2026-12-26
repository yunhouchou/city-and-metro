'use strict';
// 年报阅读器。只绘制所选年份的当前页，翻阅往年时保留同一指标页。
(function (CM) {
  const h = CM.U.h, ic = CM.icon, U = CM.U;
  const captions = ['总览', '客流', '收支', '评选'];
  const n = Number.isFinite, dash = '—';
  const num = (v, digits = 1) => n(v) ? Number(v.toFixed(digits)).toLocaleString('zh-CN') : dash;
  const count = v => !n(v) ? dash : v >= 1e8 ? num(v / 1e8, 2) + ' 亿' : v >= 10000 ? num(v / 10000, 2) + ' 万' : num(v, 0);
  const cash = (r, v) => n(v) ? U.fmtMoney(v, 2, CM.moneyAt(CM.curMap(), r.y, 12)) : dash;
  const note = (...parts) => h('div', { class: 'ar-note' }, ...parts);
  const total = (title, number, caption) => h('div', { class: 'ar-total' },
    h('span', null, title), h('b', null, number), caption && h('small', null, caption));

  // 静态矢量刊头，所有来自存档的名称都只通过文本节点呈现。
  function skyline() {
    const towers = [26,37,30,52,45,76,55,37,80,99,65,42,38,56,86,65,48,92,72,48];
    const city = towers.map((v,i) => '<rect x="' + (i * 23) + '" y="' + (118 - v) + '" width="21" height="' + v + '"/>').join('');
    const carriage = '<rect width="98" height="24" rx="4" fill="#eaf4ed"/><path d="M1 18H97" stroke="#e25e42" stroke-width="3"/>' +
      [4,20,36,52,68,84].map(x => '<rect x="' + x + '" y="4" width="11" height="9" rx="1.7" fill="#163f52"/>').join('') +
      '<path d="M17 1V23M33 1V23M65 1V23M81 1V23" stroke="#87a6ae"/>';
    return h('div', { class: 'ar-art', 'aria-hidden': 'true', html:
      '<svg viewBox="0 0 460 136" xmlns="http://www.w3.org/2000/svg"><circle cx="310" cy="70" r="55" fill="#ffc569"/>' +
      '<g fill="#366b77">' + city + '</g><path fill="#285260" d="M4 70h72v-9h36V38h14v-7h7v7h10v42h34V55h39v25h30V53h19v15h45V48h30v12h18V43h12V31h9v12h12v44h41v-8h28v65H0z"/>' +
      '<path d="M8 104H460" stroke="#91c6bc" stroke-width="4"/><path d="M8 110H460M135 112v24m119-24v24m119-24v24" stroke="#0b273a" stroke-width="9"/>' +
      '<g transform="translate(58 76)">' + carriage + '</g><g transform="translate(159 76)">' + carriage + '</g>' +
      '<g transform="translate(260 76)">' + carriage + '<path d="M93 0h10q11 0 17 20l-2 4H93z" fill="#eaf4ed"/>' +
      '<path d="M100 3h8l8 10h-16z" fill="#153d50"/><path d="M90 18h29" stroke="#e25e42" stroke-width="3"/></g></svg>' });
  }
  function summary(r, prev) {
    const compare = prev && !r.partial && !prev.partial && !r.live && prev.legacy === r.legacy;
    function row(icon, name, key, text, type) {
      const now = r[key], old = prev?.[key], delta = now - old;
      let change = dash, color = '';
      if (compare && n(now) && n(old) && key !== 'newStations') {
        if (type === 'pp') change = U.fmtSigned(delta * 100, 1) + ' 个百分点';
        else if (type === 'time') change = U.fmtSigned(delta, 1) + ' 分钟';
        else if (old > 0) change = U.fmtSigned(100 * delta / old, 1) + '%';
        else if (key === 'profit') change = (delta > 0 ? '+' : '') + cash(r, delta);
        if (change !== dash && delta) color = ((type === 'time' ? -1 : 1) * delta > 0) ? ' up' : ' down';
      }
      return h('tr', null, h('th', { scope: 'row' }, ic(icon, 17), name),
        h('td', null, n(now) ? text : dash), h('td', { class: 'ar-delta' + color }, change));
    }
    const rows = [
      row('ruler', '运营里程', 'km', num(r.km) + ' km'),
      row('people', '日均客流', 'riders', count(r.riders) + '人次'),
      row('metro', '地铁分担率', 'share', num(r.share * 100) + '%', 'pp'),
      row('clock', '平均通勤时间', 'commute', num(r.commute) + ' 分钟', 'time'),
      row('coin', '年度净利润', 'profit', cash(r, r.profit)),
      row('station', '新增车站', 'newStations', r.newStations + ' 座')
    ];
    return h('div', null, h('table', { class: 'ar-metrics' },
      h('thead', null, h('tr', null, h('th', null, '指标'), h('th', null, r.live ? '本年进度' : '本年度'), h('th', null, '同比'))),
      h('tbody', null, rows)),
      note('运营里程只计已接通的区间，共线轨道只算一次。新增车站按当年新建且投入运营的车站统计。',
        !compare ? ' 没有口径一致的完整上年记录时，同比留空。' : ' 上年亏损或收支平衡时，利润变化按金额列示。'));
  }

  function traffic(r) {
    const list = r.months, valid = list.filter(a => a.days && n(a.riders));
    const peak = Math.max(0, ...valid.map(a => a.riders)), top = peak ? list.findIndex(a => a.riders === peak) : -1;
    const inspector = h('div', { class: 'ar-inspect', 'aria-live': 'polite' });
    function inspect(i) {
      bars.forEach((el,k) => el.setAttribute('aria-pressed', String(i === k)));
      const item = list[i];
      inspector.textContent = item ? (i + 1) + ' 月 · 日均 ' + count(item.riders) + '人次' + (i === top ? ' · 客流最高' : '') : '暂无客流记录';
    }
    const bars = list.map((item,i) => {
      const has = item.days > 0 && n(item.riders);
      return h('button', { class: 'ar-bar', disabled: !has, onclick: () => inspect(i),
        'aria-label': (i + 1) + ' 月' + (has ? '日均 ' + count(item.riders) + '人次' : '未记录') },
        h('span', null, h('i', { style: { height: (peak && has ? Math.max(0, 100 * item.riders / peak) : 0) + '%' } })),
        h('b', null, i + 1));
    });
    inspect(top >= 0 ? top : list.findIndex(a => a.days));
    return h('div', null,
      h('div', { class: 'ar-totals' }, total('累计客流', r.days ? count(r.riders * r.days) + '人次' : dash),
        total('常住人口', n(r.pop) ? count(r.pop) + '人' : dash), total('就业岗位', n(r.jobs) ? count(r.jobs) + '个' : dash)),
      h('div', { class: 'ar-subhead' }, h('b', null, '各月日均客流'), inspector),
      h('div', { class: 'ar-bars' }, bars),
      note('点月份查看日均客流。地铁分担率按地铁出行量占总出行量计算，通勤按工作日通勤人次加权。'));
  }

  function finance(r) {
    const f = r.finance, val = key => n(f[key]) ? f[key] : 0;
    const p = val('ppp') - val('pppOut'), cost = val('interest') + val('penalty');
    const items = [['票款收入', val('fare')], ['车站商业收入', val('commerce')], ['政府合同净收支', p],
      ['列车与车站运营费', -val('ops')], ['商业运营与维护费', -val('todCost')], ['利息与逾期费', -cost]];
    if (val('civicDiscount') || val('civicSub')) items.splice(1, 0, ['惠民票价补贴', val('civicSub')]);
    const max = Math.max(1, ...items.map(o => Math.abs(o[1])));
    return h('div', null, h('div', { class: 'ar-profit' }, h('b', null, '年度净利润'), h('strong', null, cash(r, r.profit))),
      items.map(([name,v]) => h('div', { class: 'ar-fin-row' }, h('span', null, name),
        h('div', null, h('i', { style: { width: (100 * Math.abs(v) / max) + '%' }, class: v < 0 ? 'out' : '' })),
        h('b', null, (v > 0 ? '+' : '') + cash(r, v)))),
      note(val('civicDiscount') ? '票款已扣除惠民让利 ' + cash(r, val('civicDiscount')) + '，票价补贴按月底到账金额计入利润。' : '',
        val('peakGrant') ? '早高峰疏运购车补贴 ' + cash(r, val('peakGrant')) + ' 已计入政府拨款。' : '',
        '按实际账本收付汇总。政府拨款、任务奖励、建设投入、列车出售和借还本金不计入净利润。自由建造按模拟收支展示。'));
  }
  function awards(r) {
    const data = [
      ['busy', 'station', '最繁忙车站', v => '进出及换乘 ' + count(v) + '人次', '暂无车站客流'],
      ['growth', 'trend', '增长最快线路', v => '日均客流同比 +' + num(v * 100) + '%', '暂无可比的增长线路'],
      ['profit', 'wallet', '最赚钱线路', v => '盈利 ' + cash(r, v), '暂无线路盈利'],
      ['loss', 'chart', '最亏损线路', v => '亏损 ' + cash(r, -v), '暂无线路亏损'],
      ['region', 'building', '发展最快片区', v => '人口与岗位合计 +' + count(v), '暂无增长片区'],
      ['newLine', 'sparkle', '最成功新建线路', v => '日均上车 ' + count(v) + '人次', '暂无新线客流']
    ];
    return h('div', null, h('div', { class: 'ar-honors' }, data.map(([key,icon,title,fmt,empty]) => {
      const a = r.awards[key], ok = typeof a?.name === 'string' && n(a.value);
      return h('div', { class: 'ar-award' + (ok ? '' : ' empty') },
        h('span', null, ic(icon, 21)), h('div', null, h('small', null, title), h('b', null, ok ? a.name : dash),
          h('div', null, ok ? fmt(a.value) : r.legacy ? '历史明细缺失' : empty)));
    })), note('线路客流按运营日平均上车人次评选。实收票款与惠民票价补贴按乘客公里分摊，扣除列车、车站费用并计入车站商业净收益。新线按首次新建运营年度评选。'));
  }

  CM.UI.prototype.showAnnual = function (year, back) {
    const ui = this, g = ui.g();
    if (!g?.annual || g.jumping || g.pending || g.settlementError) return;
    const reports = g.annual.years.slice(), latest = reports[reports.length - 1];
    if (g.annual.current.y === g.clock.y) reports.push(CM.Annual.preview(g));
    let r = reports.find(o => o.y === year) || latest || reports[0];
    if (!r) return;
    const speed = g.speed, origin = document.activeElement;
    if (speed > 0) ui.setSpeed(0);
    const book = h('section', { class: 'card ar-book', role: 'dialog', 'aria-modal': 'true', 'aria-label': '地铁年度报告', tabindex: -1 });
    function close() {
      ui.closeScreen(); book.remove();
      if (back) back();
      else if (g === ui.g() && speed > 0 && !g.econ.failed && !g.speed) ui.setSpeed(speed);
      if (origin?.isConnected) origin.focus({ preventScroll: true });
    }
    let page = 0;
    const yearMenu = h('select', { class: 'ar-years', 'aria-label': '报告年份', onchange: () => {
      r = reports.find(a => a.y === Number(yearMenu.value)) || r; draw();
    } }, reports.slice().reverse().map(a => h('option', { value: a.y }, a.y + ' 年' + (a.live ? ' · 进度' : ''))));
    const title = h('h2'), subtitle = h('div', { class: 'ar-caption' });
    const box = h('div', { class: 'ar-page', 'aria-live': 'polite' });
    const prev = h('button', { class: 'ar-prev', 'aria-label': '上一页', onclick: () => go(page - 1) }, ic('arrowL', 20));
    const next = h('button', { class: 'ar-next', 'aria-label': '下一页', onclick: () => go(page + 1) }, ic('arrowR', 20));
    const tabs = captions.map((name,i) => h('button', { 'data-ar-page': i, onclick: () => go(i) },
      h('small', null, '0' + (i + 1)), name));
    const head = h('div', { class: 'ar-head' }, skyline(),
      h('div', { class: 'ar-copy' }, h('div', { class: 'ar-kicker' }, ic('metro', 19), '轨道交通', h('i'), '年度报告'),
        title, subtitle),
      h('div', { class: 'ar-controls' }, yearMenu,
        h('button', { class: 'ar-close', 'aria-label': '关闭年度报告', onclick: close }, ic('close', 18))));
    book.append(head, box, h('nav', { class: 'ar-nav', 'aria-label': '报告翻页' }, prev, tabs, next));
    function draw() {
      const old = reports.find(o => o.y === r.y - 1);
      yearMenu.value = String(r.y);
      title.textContent = (CM.DATA.city || '城市') + '地铁 ' + r.y;
      subtitle.textContent = r.legacy ? '历史补录 · ' + r.days + ' 天' :
        r.lines + ' 条线路  /  ' + r.stations + ' 座运营车站  /  ' + r.days + ' 天记录';
      const message = r.legacy ? '根据旧档月初快照估算客流和通勤，收支采用完整月账。历史线网及评选明细未记录。' :
        r.partial || r.live ? (r.live ? '本年进度 · 12 月底归档。' : '非完整年度。') +
        (r.days ? '从 ' + r.from[0] + ' 月 ' + r.from[1] + ' 日起统计，未记录的日期不计入平均值。' : '完成首日结算后开始统计客流。') : '';
      const sheet = [summary, traffic, finance, awards][page](r, old);
      sheet.className = 'ar-sheet';
      if (message) sheet.prepend(h('div', { class: 'ar-status' }, message));
      box.replaceChildren(sheet); box.scrollTop = 0;
      prev.disabled = page === 0; next.disabled = page === tabs.length - 1;
      tabs.forEach((b,i) => b.setAttribute('aria-current', i === page ? 'page' : 'false'));
    }
    function go(i) { if (i >= 0 && i < tabs.length && page !== i) { page = i; draw(); } }
    let start;
    box.addEventListener('pointerdown', e => { if (e.isPrimary) start = [e.clientX, e.clientY, e.pointerId]; });
    box.addEventListener('pointercancel', () => { start = null; });
    box.addEventListener('pointerup', e => {
      if (!start || start[2] !== e.pointerId) return;
      const dx = e.clientX - start[0], dy = e.clientY - start[1]; start = null;
      if (Math.abs(dx) > Math.max(48, Math.abs(dy) * 1.6)) go(page + (dx < 0 ? 1 : -1));
    });
    book.addEventListener('keydown', e => {
      if (e.key === 'Tab') {
        const controls = Array.from(book.querySelectorAll('select,button:not(:disabled)'));
        if (e.shiftKey && (e.target === book || e.target === controls[0])) { e.preventDefault(); controls.at(-1).focus(); }
        else if (!e.shiftKey && e.target === controls.at(-1)) { e.preventDefault(); controls[0].focus(); }
      }
      if (e.target === yearMenu || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
      e.preventDefault(); e.stopPropagation(); go(page + (e.key === 'ArrowLeft' ? -1 : 1));
      tabs[page].focus({ preventScroll: true });
    });
    draw();
    ui.openScreen(book, close);
    book.focus({ preventScroll: true });
  };
})(window.CM);
