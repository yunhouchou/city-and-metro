'use strict';
// 在任务、票价和地铁圈共用同一弹层。只在打开、操作后读取政策，不在每帧查询线网。
(function (CM) {
  const U = CM.U, h = U.h, ic = CM.icon, UI = CM.UI;
  const icons = { student: 'school', senior: 'people', commute: 'briefcase', peak: 'train' };
  const states = { locked: '条件未满足', open: '可接受', declined: '暂不接受', active: '进行中', done: '已达标', expired: '已到期' };
  // 票价优惠往往不足几万元。小额按当地货币显示，避免让利与补贴同时四舍五入到同一万元。
  const cash = UI.civicMoney = (v, money = CM.CFG.money) => {
    if (!Number.isFinite(v)) return '—';
    const n = v / (money.div || 1);
    if (n >= 1 && n < 100 && money.unit && CM.I18n?.get() !== 'en')
      return Math.round(n * 10000).toLocaleString('zh-CN') + ' ' + money.unit;
    return U.fmtMoney(v, 2, money);
  };
  const item = (name, value) => h('div', null, h('small', null, name), h('b', null, value));

  UI.prototype.civicLink = function () {
    return h('button', { class: 'ms-link alt civic-link', onclick: () => this.showCivic() },
      h('span', { class: 'ms-medal sm alt' }, ic('smile', 19)),
      h('span', { class: 'grow' }, h('b', null, '民意回应'), h('small', null, '票价优惠与早高峰疏运 · 自愿接取')),
      ic('chev', 15));
  };

  function estimate(row) {
    const peak = row.id === 'peak', cost = row.discount, sub = row.subsidy;
    return h('section', { class: 'civic-est' },
      h('div', null, h('b', null, peak ? '疏运购车补助' : '每月票价优惠估算'),
        h('span', null, '政府补贴 ' + U.fmtPct(row.rate, 0))),
      peak && !row.running && row.state !== 'done' ? null :
        h('div', { class: 'civic-totals' }, item(peak ? '符合条件的车价' : '票款让利', cash(cost)),
          item(peak ? (row.state === 'done' ? '已收补助' : '达标补助') : '预计补贴', cash(sub)), item('公司承担', cash(Math.max(0, cost - sub)))),
      h('small', null, row.note));
  }

  function progress(row) {
    const peak = row.id === 'peak';
    const lines = [];
    if (peak && row.lineName) {
      lines.push(h('b', null, row.lineName + ' · 当前早高峰最高满载率 ' +
        (Number.isFinite(row.lf) ? U.fmtPct(row.lf, 1) : '待更新')));
    }
    if (row.running || row.state === 'done') {
      const months = Math.min(row.need, row.months);
      lines.push(h('div', { class: 'civic-progress' },
        h('span', null, peak ? '连续达标' : '连续实施'), h('b', null, months + ' / ' + row.need + ' 个月'),
        h('div', null, h('i', { style: { width: 100 * months / row.need + '%' } }))));
      if (row.state === 'active') {
        if (peak) lines.push('还剩 ' + row.left + ' 个月，满载率超标会重新累计。');
        else if (row.start) lines.push('从 ' + row.start + ' 起按完整月份累计。');
      }
    }
    if (row.reason) lines.push(h('span', null, row.reason));
    return h('div', { class: 'civic-progress-wrap' }, lines);
  }

  function receipts(g) {
    const last = g.econ.ledger.at(-1);
    if (!last || !(last.civicDiscount || last.peakGrant)) return null;
    const mo = CM.moneyAt(CM.curMap(), last.y, last.m), money = v => cash(v || 0, mo);
    const figures = [];
    if (last.civicDiscount) figures.push('让利 ' + money(last.civicDiscount), '票价补贴到账 ' + money(last.civicSub),
      '公司承担 ' + money(last.civicDiscount - (last.civicSub || 0)));
    if (last.peakGrant) figures.push('疏运购车补助 ' + money(last.peakGrant));
    return h('footer', { class: 'civic-ledger' }, h('b', null, '上月合计'), figures.map(t => h('span', null, t)));
  }

  UI.prototype.showCivic = function (id) {
    const g = this.g();
    if (!g || !CM.Civic?.enabled(g) || g.jumping || g.pending || g.settlementError) return;
    let rows = CM.Civic.list(g);
    if (!rows.length) return;
    let selected = rows.find(r => r.id === id) || rows.find(r => r.running) || rows.find(r => r.state === 'open') || rows[0];
    const speed = g.speed, origin = document.activeElement;
    if (speed > 0) this.setSpeed(0);
    let dirty = false;
    const close = () => {
      this.closeScreen();
      card.remove();
      if (g !== this.g()) return;
      if (dirty) { this.rerenderPage(); this.voApp?.refresh(); }
      if (speed > 0 && !g.econ.failed && !g.speed) this.setSpeed(speed);
      if (origin?.isConnected) origin.focus({ preventScroll: true });
    };
    const nav = h('nav', { class: 'civic-nav', 'aria-label': '选择民意任务' });
    const panel = h('div', { class: 'civic-panel' });
    const scroll = h('div', { class: 'civic-scroll' }, h('div', { class: 'civic-layout' }, nav, panel), receipts(g));
    const card = h('section', { class: 'card civic-book', role: 'dialog', 'aria-modal': 'true', 'aria-label': '民意回应', tabindex: -1 },
      h('div', { class: 'civic-head' }, h('div', { class: 'grow' },
        h('h2', null, ic('smile', 23), '民意回应'),
        h('small', null, '自愿接取，不占任务名额。暂不接受或中途停止都不受罚。')),
        h('button', { class: 'civic-close', 'aria-label': '关闭民意回应', onclick: close }, ic('close', 19))), scroll);
    const focus = el => el?.focus({ preventScroll: true });
    const act = action => {
      if (g !== this.g()) return;
      const res = CM.Civic.act(g, selected.id, action);
      if (res.ok) { this.markUnsaved(); dirty = true; }
      rows = CM.Civic.list(g);
      selected = rows.find(r => r.id === selected.id) || rows[0];
      draw(res.ok ? '' : (res.reason || '当前无法操作'));
      focus(nav.querySelector('[aria-pressed="true"]'));
    };
    function draw(error) {
      const row = selected, peak = row.id === 'peak';
      nav.replaceChildren(...rows.map(r => h('button', { 'data-civic-id': r.id, 'aria-pressed': String(r.id === row.id),
        onclick: () => { selected = r; draw(); scroll.scrollTop = 0; focus(nav.querySelector('[aria-pressed="true"]')); } },
        ic(icons[r.id], 20), h('span', null, h('b', null, r.title), h('small', null, states[r.state])))));
      const reward = h('span', { class: 'civic-reward' }, ic('smile', 16),
        row.state === 'done' && !row.rewarded ? '加成已结束' : '满意度目标 +' + row.bonus);
      const actions = h('div', { class: 'civic-actions' });
      const button = (action, label, cls, click) => h('button', { class: 'btn ' + cls, 'data-civic-action': action,
        onclick: click || (() => act(action)) }, label);
      if (row.state === 'open') {
        actions.append(button('decline', '暂不接受', 'ghost'), button('accept', '接受任务', 'primary'));
      } else if (row.state === 'declined' || row.state === 'expired') {
        actions.append(button('reopen', '恢复待选', ''));
      } else if (row.running && !(peak && row.state === 'done')) {
        actions.append(button('stop', peak ? '停止任务' : '停止优惠', 'danger', () => {
          const cancel = button('cancel', '取消', '', () => { draw(); focus(panel.querySelector('[data-civic-action="stop"]')); });
          actions.replaceChildren(h('span', null, peak ? '停止后清除进度，本次不发补助。' : '停止后清除进度及对应的满意度加成。'),
            cancel, button('confirm', '确认停止', 'danger fill', () => act('stop')));
          focus(cancel);
          actions.scrollIntoView({ block: 'nearest' });
        }));
      }
      panel.replaceChildren(h('div', { class: 'civic-title' }, h('h3', null, row.title), reward),
        h('div', { class: 'civic-rule' }, row.rule, peak ? '，限 18 个月内完成。' : ''),
        progress(row), estimate(row),
        h('small', null, peak ? '达标后一次性发放补助，满意度目标加成持续 12 个月，每局限完成一次。' :
          '政府每月底按实际让利发放补贴。连续 ' + row.need + ' 个完整月有票务收入后提升满意度目标。停止后需重新累计，同一项加成不叠加。'),
        h('div', { class: 'civic-error', role: 'alert' }, error), actions);
    }
    card.addEventListener('keydown', e => {
      if (e.key !== 'Tab') return;
      const buttons = card.querySelectorAll('button:not(:disabled)');
      if (e.shiftKey && (e.target === card || e.target === buttons[0])) { e.preventDefault(); focus(buttons[buttons.length - 1]); }
      else if (!e.shiftKey && e.target === buttons[buttons.length - 1]) { e.preventDefault(); focus(buttons[0]); }
    });
    draw();
    this.openScreen(card, close);
    focus(card);
  };
})(window.CM);
