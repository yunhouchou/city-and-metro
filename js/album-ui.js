'use strict';
// 网页版城市收藏册。翻阅时复用同一份数据，有新的客流结果时才更新页内进度。
(function (CM) {
  const h = CM.U.h;
  const text = (zh, en) => CM.I18n?.get() === 'en' ? en : zh;
  const pad = n => String(n).padStart(2, '0');
  const box = (cls, ...children) => h('div', { class: 'album-' + cls }, children);
  const button = (cls, onclick, ...children) => h('button', { type: 'button', class: 'album-' + cls, onclick }, children);
  const mark = dark => h('img', { src: 'img/logo-' + (dark ? 'navy' : 'white') + '.png', alt: '', draggable: 'false' });
  const rule = () => h('i', { class: 'album-rule', 'aria-hidden': 'true' });
  const heading = (title, right) => box('heading', h('strong', null, title), rule(), h('small', null, right));
  const track = p => box('track', h('i', { style: { width: Math.min(100, Math.max(0, p * 100)) + '%' } }));
  const cityTitle = c => text(c.name, CM.AlbumMedals.info[c.id].en);
  const badge = c => CM.AlbumMedals.draw(c.id, c.level);
  const byCity = (b, c) => { b.dataset.id = c.id; return b; };
  const indexSize = 6;

  function goal(a) {
    // 还差一点的里程、客流和分担率不能四舍五入成达标。
    const format = (n, unit) => {
      const precision = unit ? 100 : 1;
      return (Math.floor(n * precision) / precision).toLocaleString('en-US') + (unit === 'km' ? ' km' : unit);
    };
    return h('section', { class: 'album-goal' + (a.done ? ' earned' : ''), 'data-id': a.id },
      box('goal-head', CM.icon(a.done ? 'check' : 'trophy', 17), h('b', null, a.title),
        h('small', null, a.done ? text('已达成', 'Earned') + (a.when ? ' · ' + a.when : '') : a.tier)),
      h('p', null, a.desc), track(a.done ? 1 : a.progress),
      a.criteria.map(({ label, value, target, unit = '' }) =>
        box('criterion', h('span', null, label), h('b', null,
          value == null ? '≥ ' : format(value, unit) + ' / ', format(target, unit),
          value != null && value >= target ? CM.icon('check', 14) : null))));
  }

  function goals(title, right, list, eligible) {
    return box('page', heading(title, right),
      h('p', { class: 'album-note' }, eligible
        ? text('每项成就的条件需在同一局内满足。经营挑战的所有难度均可解锁。', 'Meet each goal in a single game. All Challenge difficulties count.')
        : text('仅在经营挑战中解锁。所有难度均可达成，每项成就的条件需在同一局内满足。', 'Play Challenge at any difficulty. Meet all requirements for an achievement in one game.')),
      list.map(goal),
      h('details', { class: 'album-help' }, h('summary', null, text('判定说明', 'How it works')),
        text('只统计已投入运营的自建线网，草案与开局接管的线路不计入自建规模。共用轨道只计算一次。客流以游戏完成计算的日均数据为准。',
          'Only your operating network counts toward construction goals. Plans and inherited lines are excluded. Shared track counts once. Ridership uses the completed daily averages.'),
        h('p', null, text('地标按半径 1 公里判定，每个地点需不同的车站，按同一自建线网计算。枢纽客流合计日均进站、出站和换乘，时间按游戏年月记录。',
          'Each landmark needs its own station within 1 km on the same player-built network. Hub traffic counts daily entries, exits and transfers. Dates use the game calendar.')),
        h('p', null, text('每座城市完成一项可领徽章，完成两项可获精通印章。已解锁的成就跨存档保留。收藏保存在当前浏览器，清除网站数据会丢失。',
          'Earn a badge with one city goal and a gold seal with both. Achievements are shared across saves in this browser. Clearing site data deletes them.'))));
  }

  function pass(data) {
    const worn = data.cities.find(c => c.id === data.worn), n = data.cities.length;
    return box('pass',
      box('pass-body', h('small', null, 'CITY / METRO　·　', worn ? CM.AlbumMedals.info[worn.id].code : 'ALL'),
        h('b', null, text('城市乘车证', 'Metro pass')),
        h('span', null, text('徽章 ', 'Badges '), data.badges, '/', n, '　·　', text('精通 ', 'Mastered '), data.mastered, '/', n),
        track((data.badges + data.mastered) / (2 * n))),
      box('pass-stub', worn ? badge(worn) : CM.icon('train', 29),
        h('b', null, worn ? cityTitle(worn) : text('默认列车', 'Train'))));
  }

  function open(cityId, onClose) {
    const existing = document.querySelector('dialog.album[open]');
    if (existing) return existing;
    let data = CM.Album.view();
    let cities = data.cities;
    const city = cities.findIndex(c => c.id === cityId);
    const common = data.general.findIndex(a => a.id === cityId);
    let tab = common >= 0 || cityId === 'general' ? 'general' : city < 0 ? 'index' : 'city';
    let page = common >= 0 ? Math.floor(common / 4) : Math.max(0, city);
    const title = text('世界地铁收藏册', 'World Metro Album');
    const tabs = box('tabs'), spread = box('spread'), foot = box('foot');
    const warning = h('div', { class: 'album-warning', role: 'alert' },
      text('浏览器无法保存收藏。本次进度仅临时保留，刷新或关闭网页后会丢失。',
        'Browser storage is unavailable. Progress will be lost on refresh or close.'));
    const close = button('close', () => dialog.close(), CM.icon('close', 22));
    close.setAttribute('aria-label', text('关闭', 'Close'));
    const total = h('span', null, data.unlocked, '/', data.total);
    const dialog = h('dialog', { class: 'album', 'aria-label': title },
      box('head', mark(false), box('title', h('strong', null, title), h('small', null, 'CITY & METRO　 /　 COLLECTOR’S ALBUM')),
        box('total', CM.icon('trophy', 16), text('全部成就 ', 'Total '), total), close),
      warning, tabs, spread, foot);
    spread.tabIndex = -1;
    function addTab(key, name, count) {
      const b = button('tab', () => go(key), name, count ? h('span', null, count) : null);
      b.dataset.tab = key;
      tabs.appendChild(b);
    }
    addTab('index', text('城市徽章', 'Cities'), data.badges + '/' + cities.length);
    addTab('general', text('通用成就', 'General'), data.general.filter(a => a.done).length + '/' + data.general.length);
    addTab('pass', text('乘车证', 'Pass'));
    function refresh() {
      const scroll = spread.scrollTop;
      const expanded = [...spread.querySelectorAll('details')].map(d => d.open);
      data = CM.Album.view();
      cities = data.cities;
      total.textContent = data.unlocked + '/' + data.total;
      tabs.children[0].querySelector('span').textContent = data.badges + '/' + cities.length;
      tabs.children[1].querySelector('span').textContent = data.general.filter(a => a.done).length + '/' + data.general.length;
      go(tab, page);
      spread.querySelectorAll('details').forEach((d,i) => { d.open = !!expanded[i]; });
      spread.scrollTop = scroll;
    }
    function wear(id) {
      CM.Album.wear(id);
      refresh();
    }
    function wearButton(c, inPass) {
      const on = data.worn === c.id;
      const label = c.level === 0 ? text('达成一项解锁', 'Earn one goal') :
        on ? text('已佩戴', 'Equipped') : text('佩戴徽章', 'Equip badge');
      const b = byCity(button('wear', () => wear(c.id), inPass ? badge(c) : null,
        inPass ? cityTitle(c) : label, inPass && on ? CM.icon('check', 15) : null), c);
      b.disabled = !c.level || on;
      b.setAttribute('aria-pressed', String(on));
      return b;
    }
    function indexPage(start) {
      const list = cities.slice(start, start + indexSize);
      if (!list.length) return box('page', heading(text('我的乘车证', 'My pass'), '№ ALL'),
        box('preview', pass(data), button('action', () => go('pass'), text('查看乘车证', 'View pass'))));
      const first = pad(start + 1), last = pad(start + list.length);
      const grid = box('grid', list.map((c, i) =>
        byCity(button('city', () => go('city', start + i), badge(c), h('b', null, cityTitle(c)),
          h('small', null, CM.AlbumMedals.info[c.id].landmark),
          h('span', { class: 'album-count', 'data-level': c.level }, c.level === 2 ? CM.icon('trophy', 13) : null, c.level, '/2')), c)));
      return box('page', heading(text('城市徽章', 'City badges'), '№ ' + first + (first === last ? '' : ' – ' + last)), grid,
        box('folio', text('精通 ', 'Mastered '), list.filter(c => c.level === 2).length, ' / ', list.length,
          rule(), '— ', pad(start / indexSize + 1), ' —'));
    }
    function cityPage(c) {
      const info = CM.AlbumMedals.info[c.id];
      const siblings = cities.filter(x => x.map === c.map);
      return box('page',
        box('toolbar', button('index', () => go('index', Math.floor(page / (2 * indexSize))), '‹ ', text('索引', 'Index')),
          siblings.length > 1 ? siblings.map(x => {
            const b = byCity(button('switch', () => go('city', cities.indexOf(x)), cityTitle(x)), x);
            b.setAttribute('aria-pressed', String(x === c));
            return b;
          }) : null, h('small', null, '№ ' + pad(page + 1))),
        box('hero', badge(c),
          box('caption', h('small', null, info.en + ' / ' + info.code), h('b', null, c.name),
            h('span', null, info.landmark), wearButton(c, false)),
          box('stamp' + (c.level === 2 ? ' earned' : ''), CM.icon('trophy', 19), text('精通印章', 'Mastery'), h('b', null, c.level + '/2'))),
        pass(data));
    }
    function passPages() {
      const reset = button('reset', () => wear(null), text('换回默认列车', 'Restore default train'));
      reset.disabled = !data.worn;
      const owned = cities.filter(c => c.level);
      return [
        box('page', box('brand', mark(true), box('title', h('strong', null, text('城市与地铁', 'City & Metro')), h('small', null, 'CITY & METRO')), h('small', null, '№ ALL')),
          box('preview', h('b', null, text('我的乘车证', 'My pass')), pass(data),
            h('p', null, text('点选一枚已收藏的城市徽章佩戴在乘车证上。精通后，徽章会自动镶金。', 'Choose one collected badge to wear. Mastered badges gain a gold rim.')), reset)),
        box('page', heading(text('已收藏', 'Collected'), owned.length + ' / ' + cities.length),
          owned.length ? box('owned', owned.map(c => wearButton(c, true))) :
            box('empty', badge(cities[0]), text('达成一项城市成就，收藏第一枚徽章。', 'Complete a city goal to earn your first badge.'),
              button('action', () => go('index'), text('浏览城市', 'Browse cities'))))
      ];
    }
    const pageCount = () => tab === 'city' ? cities.length : tab === 'general' ? Math.ceil(data.general.length / 4) :
      tab === 'index' ? Math.ceil(cities.length / (2 * indexSize)) : 1;
    function turn(step) {
      if (page + step >= 0 && page + step < pageCount()) go(tab, page + step);
    }
    function go(next, index = 0) {
      tab = next; page = index;
      dialog.dataset.view = tab;
      warning.hidden = !data.temporary;
      for (const b of tabs.children) b.setAttribute('aria-pressed', String(b.dataset.tab === (tab === 'city' ? 'index' : tab)));
      let sheets, label;
      if (tab === 'city') {
        const c = cities[page];
        label = text('城市', 'City');
        sheets = [cityPage(c), goals(text('城市成就', 'City goals'), c.level + ' / 2', c.goals, data.eligible)];
      } else if (tab === 'general') {
        label = text('通用', 'General');
        const list = data.general.slice(page * 4, page * 4 + 4);
        const mid = Math.ceil(list.length / 2);
        sheets = [list.slice(0, mid), list.slice(mid)].map(items =>
          goals(text('通用成就', 'General goals'), items[0].tier, items, data.eligible));
      } else if (tab === 'pass') {
        sheets = passPages();
      } else {
        label = text('城市索引', 'Index');
        sheets = [indexPage(page * indexSize * 2), indexPage((page * 2 + 1) * indexSize)];
      }
      spread.replaceChildren(...sheets);
      spread.scrollTop = 0;
      foot.hidden = tab === 'pass';
      if (!foot.hidden) {
        const prev = button('prev', () => turn(-1), '‹ ', text('上一页', 'Previous'));
        const nextBtn = button('next', () => turn(1), text('下一页', 'Next'), ' ›');
        prev.disabled = page === 0;
        nextBtn.disabled = page + 1 === pageCount();
        foot.replaceChildren(prev, h('span', { 'aria-live': 'polite' }, label, '　', pad(page + 1), ' / ', pad(pageCount())), nextBtn);
      }
      if (dialog.open && !dialog.contains(document.activeElement)) spread.focus({ preventScroll: true });
    }
    dialog.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); dialog.close(); }
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault(); turn(e.key === 'ArrowLeft' ? -1 : 1);
      }
    });
    let touch = null;
    spread.addEventListener('touchstart', e => { touch = e.touches.length === 1 ? e.touches[0] : null; }, { passive: true });
    spread.addEventListener('touchend', e => {
      if (!touch || !e.changedTouches.length) return;
      const dx = e.changedTouches[0].clientX - touch.clientX, dy = e.changedTouches[0].clientY - touch.clientY;
      touch = null;
      if (Math.abs(dx) > Math.max(65, Math.abs(dy) * 2) && tab !== 'pass') {
        if (e.cancelable) e.preventDefault();
        turn(dx < 0 ? 1 : -1);
      }
    }, { passive: false });
    dialog.addEventListener('close', () => {
      if (CM.AlbumUI.refresh === refresh) CM.AlbumUI.refresh = null;
      dialog.remove();
      onClose?.();
    }, { once: true });
    go(tab, page);
    document.body.appendChild(dialog);
    dialog.showModal();
    CM.AlbumUI.refresh = refresh;
    return dialog;
  }
  CM.AlbumUI = { open };
})(window.CM);
