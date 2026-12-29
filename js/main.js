'use strict';
// 启动与主循环
(function (CM) {
  const CFG = CM.CFG;
  const canvas = document.getElementById('map');
  const R = new CM.Renderer(canvas);
  const ui = new CM.UI(R);
  const tools = new CM.Tools(R, ui);
  ui.tools = tools;
  if (CM.Quick) CM.Quick.init(ui);
  CM.R = R; CM.ui = ui; CM.tools = tools;
  CM.Follow.init(ui);
  CM.agents = new CM.Agents();
  CM.game = null;

  // 平滑切换（v2.1）：把当前画面复制到覆盖层上，新画面在快照下面以放宽的预算一次画清（最多约 1.2 秒，
  // 不再露出模糊的低分辨率块）；就绪后快照淡出，reveal（如界面换色）在同一帧开始，两者用同样的时长与缓动。
  // 调用方在 crossfade 返回后再切换地图（主题、开始界面背景），快照取的是切换前的画面
  let fadeT = null, waiting = null;
  function applyReveal(reveal) {
    if (!reveal) return;
    const root = document.documentElement;
    root.classList.add('theme-fade'); clearTimeout(fadeT);
    reveal();
    fadeT = setTimeout(function () { root.classList.remove('theme-fade'); }, 650);
  }
  function crossfade(reveal) {
    if (waiting) {   // 上一次切换还在快照下准备：沿用那张快照（画布上已是未画完的新画面），合并 reveal
      const prev = waiting.reveal;
      waiting.reveal = !reveal ? prev : (prev ? function () { prev(); reveal(); } : reveal);
      waiting.t0 = performance.now(); waiting.f0 = R.frame; R.warm(1200);
      return;
    }
    let snap = null;
    if (!CM.Settings.reducedMotion() && R.frame && canvas.width && canvas.height) {
      snap = document.createElement('canvas');
      snap.width = canvas.width; snap.height = canvas.height; snap.className = 'map-snap';
      try { snap.getContext('2d').drawImage(canvas, 0, 0); } catch (e) { snap = null; }
    }
    if (!snap) { if (reveal) reveal(); return; }
    canvas.insertAdjacentElement('afterend', snap);
    const job = waiting = { reveal: reveal, t0: performance.now(), f0: R.frame };
    R.warm(1200);
    const wait = function () {
      // 等画面内的缓存准备好再收起快照。
      const ready = !R.game || (R.frame > job.f0 + 1 && R.sharpReady());
      if (!ready && performance.now() - job.t0 < 1200) { requestAnimationFrame(wait); return; }
      waiting = null; R.warmUntil = 0;
      applyReveal(job.reveal);
      requestAnimationFrame(function () { snap.classList.add('out'); });
      setTimeout(function () { snap.remove(); }, 800);
    };
    requestAnimationFrame(wait);
  }
  CM.crossfade = crossfade;
  // 浅色 / 深色主题：界面（CSS 变量）与地图（渲染主题）同步切换；选择由「设置」保存。
  // 地图先在旧画面快照下画好新主题，再与界面颜色一起过渡
  let themeTransition = null, themeRequest = 0, lastThemePoint = null;
  window.addEventListener('pointerdown', function (e) { lastThemePoint = { x: e.clientX, y: e.clientY, at: performance.now() }; }, true);
  CM.setTheme = function (name) {
    name = name === 'dark' ? 'dark' : 'light';
    const reveal = function () {
      document.documentElement.dataset.theme = name;
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.setAttribute('content', name === 'dark' ? '#111925' : '#eaf1f7');
      if (CM.Settings.get('colorBlind')) {
        CM.Settings.apply('colorBlind');
        ui._toKey = ''; ui.renderToolOpts(); ui.rerenderPage();
        ui.renderDock();
      }
      if (CM.Stats && CM.Stats.isOpen()) CM.Stats.redraw();
    };
    const root = document.documentElement, request = ++themeRequest;
    if (themeTransition) { try { themeTransition.skipTransition(); } catch (e) { /* 已完成 */ } }
    if (root.dataset.theme === name && R.themeName === name) { reveal(); return; }
    if (typeof document.startViewTransition === 'function' && !CM.Settings.reducedMotion() && (!R.game || R.frame > 0) && !document.hidden && !waiting) {
      const p = lastThemePoint && performance.now() - lastThemePoint.at < 1500 ? lastThemePoint : { x: R.w - 40, y: 40 };
      root.style.setProperty('--vt-x', p.x + 'px'); root.style.setProperty('--vt-y', p.y + 'px');
      root.style.setProperty('--vt-r', (Math.ceil(Math.hypot(Math.max(p.x, R.w - p.x), Math.max(p.y, R.h - p.y))) + 2) + 'px');
      root.classList.remove('theme-fade'); root.classList.add('vt-theme');
      try {
        const transition = themeTransition = document.startViewTransition(async function () {
          if (request !== themeRequest) return;
          if (R.themeName !== name) R.setTheme(name);
          reveal();
          if (!R.game) return;
          R.warm(800);
          const before = R.frame;
          const until = performance.now() + 800;
          while (request === themeRequest && R.game && (R.frame === before || !R.sharpReady()) && !document.hidden && performance.now() < until) {
            await new Promise(function (resolve) { setTimeout(resolve, 0); });
            if (request === themeRequest) R.render(0, ui);
          }
          if (request === themeRequest) R.warmUntil = 0;
        });
        const done = function () { if (themeTransition === transition) { themeTransition = null; root.classList.remove('vt-theme'); } };
        transition.finished.then(done, done); transition.ready.catch(function () { /* 快速切换时可跳过 */ });
        setTimeout(function () { if (themeTransition === transition) { try { transition.skipTransition(); } catch (e) {} done(); } }, 2200);
        return;
      } catch (e) { themeTransition = null; root.classList.remove('vt-theme'); }
    }
    if (R.themeName !== name && R.game) { crossfade(reveal); R.setTheme(name); }
    else if (R.themeName !== name) { R.setTheme(name); applyReveal(reveal); }
    else applyReveal(reveal);
  };
  CM.Settings.apply();

  const menuBg = document.getElementById('menubg');
  function showMenuBg(on) {
    menuBg.classList.toggle('off', !on);
    CM.MenuBg.run(on);
  }
  function fail(e, what) {
    console.error(e);
    ui.openScreen(CM.U.h('div', { class: 'card' }, CM.U.h('h2', null, what + '失败'), CM.U.h('div', { class: 'callout bad' }, String(e && e.message || e)),
      CM.U.h('div', { class: 'modal-actions' }, CM.U.h('button', { class: 'btn primary', onclick: function () { if (CM.game) ui.closeScreen(); else ui.showStart(); } }, '确定'))));
  }
  function geoLoadError(error, mapId, retry, isNew) {
    const h = CM.U.h;
    console.warn(error.message, error.file);
    const back = function () {
      if (CM.game) ui.closeScreen();
      else if (isNew) ui.showMapSelect(mapId);
      else ui.showSaveManager(false, mapId);
    };
    ui.openScreen(h('div', { class: 'card' }, ui.cardHead('error', 'b-red', '无法载入地图'),
      ui.callout('bad', 'error', error.message),
      h('p', { class: 'note' }, '请检查网络连接后重试。若游戏刚更新，可以刷新页面后再进入。'),
      h('div', { class: 'modal-actions' },
        h('button', { class: 'btn', onclick: back }, '返回'),
        h('button', { class: 'btn primary', onclick: retry }, '重试载入'))), back);
  }
  function start(g, isNew, source) {
    if (CM.Soundscape) CM.Soundscape.reset();
    if (CM.Follow) CM.Follow.stop(true);
    if (CM.Tutorial) CM.Tutorial.detach();
    if (CM.game && CM.game !== g) {
      if (CM.game.model) CM.game.model.retired = true;   // 旧进度的交通求解不再占用工作线程
      if (ui.save.key && !ui.isSaved()) CM.Save.clearDraft(CM.game.id, ui.save.key);
    }
    const pendingDraft = source?.__resumeDraft;
    const recovered = pendingDraft === null || (pendingDraft !== undefined && g.restoreDraftSnapshot(pendingDraft));
    if (pendingDraft === null) g.draft = null;
    CM.Economy.bindGame(g);
    CM.game = g;
    for (const event of ['draft', 'draftLive', 'network', 'prediction', 'trafficImpact', 'speed', 'jump', 'jumpDone', 'month', 'tasksUpdated', 'finance', 'fleet', 'settlementRollback']) {
      g.on(event, () => { if (CM.game === g) wakeMap(event); });
    }
    if (CM.Fleet) CM.Fleet.ensure(g, isNew);   // 车队（v2.5）：新局的既有线路与旧存档按当前运营所需建立车队，并接入模拟
    R.closeSceneError();
    R.setGame(g);
    CM.releaseGeos();
    showMenuBg(false);
    CM.agents.reset();
    tools.tool = 'select'; tools.chain = null; tools.bends = []; tools.pointMode = ''; tools.lineChoice = 'new';
    tools.newLineColor = null; tools.newLineSpeed = null; tools.newLineSys = null; tools.stationMode = 'station'; tools.linkFrom = null; tools.linkWidth = 'std'; tools.platForm = null; tools.clearMeasure();
    tools.drag = tools.ptr = tools.cursor = tools.hover = tools.hint = tools.snapPt = tools.mouse = tools.portalHover = null;
    tools.lineLock = false; tools.keys.clear(); tools.keyMods = {};
    tools.resetTouches();
    ui.setTooltip(null); R.cv.style.cursor = '';
    ui.attachGame(g);
    // 新开局随后要显示简报：载入卡片直接换成简报，不先关掉界面层（v2.3：以前会露出一帧游戏界面再盖上，看起来闪一下）
    const briefNext = isNew && !g.tutorial && CM.DATA.briefing && ui.showBriefing;
    if (!briefNext) ui.closeScreen();
    const mp = CM.curMap(), cam = mp.cam || { cx: CFG.W / 2, cy: CFG.H / 2, zoom: 18 };
    R.cam.cx = cam.cx; R.cam.cy = cam.cy; R.cam.zoom = R.cam.tz = cam.zoom; R.cam.view = R.cam.t = R.use3D() && CM.Settings.get('mapView') === '3d' ? 1 : 0; R.cam.under = R.cam.tu = 0; R.cam.anchor = null; R.cam.fly = null;
    R.cam.yaw = R.cam.tyaw = 0;
    R.resetView3D(); R.cam.pitch = R.cam.tpitch;
    ui.updateViewButton();
    R.computeTransform();
    g.setSpeed(0);
    if (!isNew) {
      ui.markSaved(g, Date.now(), null, source?.__slot);
      if (recovered) ui.draftChanged();
    }
    if (g.tutorial && CM.Tutorial) {
      if (isNew) ui.doAutosave();
      CM.Tutorial.attach(ui, g);
    } else if (isNew) {
      ui.doAutosave();
      // 开局简报：这座城市当时的交通格局（东京为接管银座线），由玩家自行选择是否进入城市发展
      const tip = function () { ui.toast('游戏已暂停：先规划线路，再按' + (CM.Keys.hint('pause') ? ' ' + CM.Keys.hint('pause') + ' 或' : '') + ' ▶ 开始。', 'info', { label: '怎么玩？', fn: function () { ui.openPage('guide', 'start', { root: true }); } }); };
      if (CM.DATA.briefing && ui.showBriefing) ui.showBriefing(tip); else tip();
    } else {
      if (g.draft) ui.toast(CM.Settings.get('language') === 'en' ? 'Construction draft restored. You can keep editing.' : '已恢复建设草案，可以继续编辑。', 'good');
      else ui.toast('存档已载入（' + g.clock.y + '年' + g.clock.m + '月），' + (CM.Keys.hint('pause') ? '按 ' + CM.Keys.hint('pause') + ' 继续' : '点 ▶ 继续'), 'good');
    }
    if (!recovered && (g.draftRestoreFailed || pendingDraft !== undefined)) ui.toast('草案数据异常，已保留正式线网及可用的存档内容。', 'warn');
    // 旧存档升级（升级前的原存档已由 Save.load 另存为备份）：提示并保存升级后的进度
    if (!isNew && g.upgradeNote) {
      // 读入的旧快照与内存中的升级结果不同；备份失败时尤其不能把尚未落盘的升级标为「已保存」。
      ui.markUnsaved();
      ui.toast(g.upgradeNote, g.backupFailed ? 'warn' : 'info'); g.upgradeNote = null;
      if (!g.backupFailed) ui.doAutosave();
    }
    ui.renderToolbar();
    CM.Album.attach(g);
    albumDaily = g.model.settled ? g.model.daily : null;
    if (!R.cam.view && CM.Settings.get('mapView') === '3d') R.fallback2D(true);
  }
  // 驱动开局 / 读档生成器：等待工作线程时让出主线程，普通步骤按短时间片推进。
  // 地图配置切换后暂停旧进度的模拟与绘制；失败时恢复旧地图、货币及进度。
  CM.loadProgress = function (p, label) {
    const job = loading;
    if (job && (p > job.reported || label !== job.reportedLabel)) {
      job.waitAt = null; job.reported = p; job.reportedLabel = label;
    }
    ui.loadProgress(p, label);
  };
  let loading = null;
  const LOAD_WAIT_LIMIT = 60000;
  CM.isLoading = function () { return loading !== null; };
  function cancelLoad() {
    const job = loading;
    if (!job) return;
    loading = null;
    wakeMap('scene');
    clearTimeout(job.timer);
    if (CM.CarPool && CM.CarPool.onReq === job.resume) CM.CarPool.onReq = null;
    try { if (job.gen) job.gen.return(); }
    finally {
      if (job.releaseGeo) job.releaseGeo();
      if (!CM.game) CM.MenuBg.run(true);
    }
  }
  function runLoad(mapId, message, makeGen, isNew, what, source) {
    if (loading) return;   // 包括尚未开始的延时任务，防止快速重复点击启动两次载入
    mapId = CM.MAPS[mapId] ? mapId : 'gz';
    const prev = CM.game;
    const job = loading = { gen: null, timer: null, waitAt: null, reported: -1, reportedLabel: null, mapId: CM.mapId, prevRetired: prev && prev.model && prev.model.retired };
    if (prev && prev.model) prev.model.retired = true;
    if (CM.CarPool) CM.CarPool.onReq = null;
    ui.showLoading(message, isNew ? (message.includes('推演') ? 'pre' : 'new') : 'load', mapId);
    if (!CM.geoReady(mapId)) CM.loadProgress(0.02, '正在下载地图数据…');
    const end = function () {
      clearTimeout(job.timer);
      if (CM.CarPool && CM.CarPool.onReq === job.resume) CM.CarPool.onReq = null;
      if (job.releaseGeo) job.releaseGeo();
      loading = null;
      wakeMap('scene');
    };
    const step = function () {
      if (loading !== job) return;
      clearTimeout(job.timer);
      try {
        if (job.geoError) throw job.geoError;
        if (!job.gen) {
          CM.useMap(mapId);
          if (!prev) CM.MenuBg.run(false);
          // 地图生成时并行启动需求线程，避免第一张需求表等线程冷启动。
          if (mapId !== 'tutorial') CM.DemandPool.ready();
          job.gen = makeGen();
        }
        const t0 = performance.now();
        for (;;) {
          const r = job.gen.next();
          if (r.done) {
            job.gen = null;
            if (CM.CarPool && CM.CarPool.onReq === job.resume) CM.CarPool.onReq = null;
            ui.finishLoading(function () {
              if (loading !== job) { if (r.value.model) r.value.model.retired = true; return; }
              const release = job.releaseGeo; job.releaseGeo = null; end();
              try { start(r.value, isNew, source); } finally { release?.(); }
            });
            return;
          }
          if (r.value === CM.SIM_WAIT) {
            if (job.waitAt === null) job.waitAt = performance.now();
            if (performance.now() - job.waitAt >= LOAD_WAIT_LIMIT) {
              const error = new Error('恢复交通计算长时间未响应，已停止本次载入。');
              error.code = 'LOAD_TIMEOUT'; throw error;
            }
            if (CM.CarPool) CM.CarPool.onReq = job.resume;
            job.timer = setTimeout(step, 100);   // 后台标签页或异常环境下仍可继续检查回退状态
            return;
          }
          job.waitAt = null;
          if (performance.now() - t0 >= (budget.small ? 5 : 8)) { job.timer = setTimeout(step, 0); return; }
        }
      } catch (e) {
        try { if (job.gen) job.gen.return(); } catch (closeError) { console.error(closeError); }
        end();
        if (!prev) CM.MenuBg.run(true);
        if (e && e.code === 'LOAD_TIMEOUT') for (const pool of [CM.SkimPool, CM.OdPool, CM.CarPool, CM.DemandPool]) if (pool) pool.fail('载入计算长时间未响应');
        if (prev) CM.useMap(job.mapId);
        else CM.useMenuMap();
        CM.releaseGeos();
        if (prev && CM.game === prev) {
          if (prev.model) prev.model.retired = job.prevRetired;
          if (CM.applyMoneyEra) CM.applyMoneyEra(prev.clock.y, prev.clock.m);
        }
        if (e?.code === 'GEO_LOAD') geoLoadError(e, mapId, function () { runLoad(mapId, message, makeGen, isNew, what, source); }, isNew);
        else if (what === '载入存档') ui.showLoadError(e, ui._loadingSlotId); else fail(e, what);
      }
    };
    job.resume = function () { if (loading === job) { clearTimeout(job.timer); job.timer = setTimeout(step, 0); } };
    const queue = function () { if (loading === job) job.timer = setTimeout(step, Math.max(60, (ui._zoomUntil || 0) - performance.now())); };
    CM.holdGeo(mapId).then(function () {
      if (loading !== job) { CM.unholdGeo(mapId); return; }
      job.releaseGeo = () => { job.releaseGeo = null; CM.unholdGeo(mapId); };
      queue();
    }, function (error) {
      job.geoError = error;
      queue();
    });
  }
  // opts.map：地图（默认广州）；opts.tutorial：新手教程
  CM.newGame = function (opts) {
    ui._slotLoadRequest = null;
    ui._loadingSlotId = null;
    if (CM.Soundscape) CM.Soundscape.reset();
    const mp = CM.MAPS[opts.map] || CM.MAPS.gz;
    runLoad(mp.id, opts.startYear > mp.cfg.START.y ? '从 ' + mp.cfg.START.y + ' 年推演到 ' + opts.startYear + ' 年的' + mp.data.city : '正在生成 ' + mp.cfg.START.y + ' 年的' + mp.data.city + '，并计算居民出行…', function () { return CM.Game.createGen(opts); }, true, '创建新游戏');
  };
  CM.loadGame = function (data) {
    if (CM.Soundscape) CM.Soundscape.reset();
    runLoad((data.meta && data.meta.map) || 'gz', '正在载入存档并恢复城市与交通状态…', function () { return CM.Game.restoreGen(data); }, false, '载入存档', data);
  };
  let workerReleaseTimer;
  function releaseIdleWorkers() {
    if (CM.game || loading) return;
    const settled = [CM.CarPool, CM.OdPool, CM.SkimPool, CM.DemandPool].map(function (pool) { return !pool || pool.release(); });
    if (settled.includes(false)) workerReleaseTimer = setTimeout(releaseIdleWorkers, 500);
  }
  CM.endGame = function () {
    clearTimeout(ui._autoT); clearTimeout(ui._draftT);
    ui._slotLoadRequest = null;
    cancelLoad();
    if (CM.CarPool) CM.CarPool.onReq = null;
    if (CM.Soundscape) CM.Soundscape.reset();
    ui.clearCelebrations(); ui.clearToasts(); ui._nav = null;
    if (CM.game && CM.game.model) CM.game.model.retired = true;   // 返回主菜单：放弃旧进度尚未发出的交通计算
    CM.game = null;
    albumDaily = null;
    exitIdle();
    ui._todoCnt = null;
    ui._opsYm = ui._opsDaily = ui._revenueLegend = ui._bgLegend = ui._totCity = ui.voSeen = null;
    if (CM.Voices) CM.Voices.cache = null;
    if (CM.CityLink) CM.CityLink.clear();
    if (CM.Follow) CM.Follow.stop(true);
    if (CM.Tutorial) CM.Tutorial.detach();
    CM.useMenuMap();
    CM.releaseGeos();
    ui.closeSearch();
    if (CM.NetMap) CM.NetMap.close();
    if (CM.Stats && CM.Stats.isOpen()) CM.Stats.close();
    ui.closePanel(true);
    ui.showHUD(false);
    ui.setTooltip(null);
    CM.agents.reset();
    showMenuBg(true);
    // 清掉游戏里的视图状态：分析图层、选中与高亮、建设工具、相机飞行与缩放锚点、地下视图、特效
    ui.layer = 'none'; R.layer = 'none'; R.heatKey = ''; R.layerFade = 0;
    ui.selection = null; ui.highlightLine = null; ui.multi = null;
    tools.tool = 'select'; tools.chain = null; tools.bends = []; tools.pointMode = ''; tools.drag = null; tools.ptr = null; tools.hover = null; tools.keys.clear(); tools.resetTouches();
    R.cv.style.cursor = '';
    R.closeSceneError(); R.setGame(null);
    R.fx = [];
    R.render(0, ui);
    clearTimeout(workerReleaseTimer);
    workerReleaseTimer = setTimeout(releaseIdleWorkers, 500);
  };

  let last = performance.now(), lastTimePaint = -Infinity;
  const budget = CM.frameBudget = new CM.FrameBudget();
  const paintLimit = new CM.FrameLimiter();
  const stats = R.stats, counts = stats.counts, intervals = [];
  counts.raf = counts.hud = 0;
  let sampleStart = 0, previousPaint = 0, baseline = null;
  let uiDt = 0, inputAt = 0, gestureAt = -Infinity, agentDt = 0;
  let frameId = 0, idleTimer = 0, dirty = false, hoverOnly = false;
  let albumDaily = null;
  function sample(t, reset) {
    // 仅在实际绘制或进入休眠时更新一次统计，不为刷新计数器启动定时绘制。
    const elapsed = t - sampleStart;
    if (!reset && elapsed < 1000) return;
    stats.rates = {};
    if (baseline && !reset) {
      for (const k in counts) {
        const rate = (counts[k] - baseline[k]) * 1000 / elapsed;
        stats.rates[k] = rate < 1 ? Math.round(rate * 10) / 10 : Math.round(rate);
      }
    }
    stats.fps = stats.rates.map || 0;
    intervals.sort((a, b) => a - b);
    stats.p95Ms = intervals[Math.ceil(intervals.length * .95) - 1] || 0;
    intervals.length = 0;
    baseline = { ...counts };
    sampleStart = t;
    ui.updateRenderStats();
  }
  function recordPaint(t) {
    const canvas = R.v3?.shown ? R.v3.cv : R.flatMap || R.cv;
    const reset = !baseline || canvas.width !== stats.width || canvas.height !== stats.height;
    stats.backend = R.v3?.shown ? (R.p3 && R.v3.gpu?.ready && R.v3.gpu.frames ? 'WebGPU + WebGL 2' : 'WebGL 2') : '2D';
    stats.width = canvas.width; stats.height = canvas.height;
    if (!reset) intervals.push(t - previousPaint);
    previousPaint = t;
    sample(t, reset);
  }
  function requestFrame() {
    if (!frameId && !document.hidden && CM.game) frameId = requestAnimationFrame(frame);
  }
  function exitIdle() {
    clearTimeout(idleTimer); idleTimer = 0;
    if (!stats.idle) return;
    stats.idle = false;
    document.documentElement.classList.remove('cm-map-idle');
    last = performance.now(); lastTimePaint = -Infinity;
    paintLimit.reset(); baseline = null;
    uiDt = agentDt = 0;
  }
  // 事件只登记一次重绘请求。等待限帧时保留请求，后续的完整绘制优先于悬停预览。
  function wakeMap(reason) {
    if (!CM.game) return;
    if (stats.idle || !dirty) stats.lastWake = reason;
    hoverOnly = reason === 'hover' && (!dirty || hoverOnly);
    dirty = true;
    inputAt = performance.now();
    exitIdle();
    requestFrame();
  }
  R.requestPaint = wakeMap;
  function resetFrameClock() {
    budget.reset(); last = performance.now();
    paintLimit.reset(); lastTimePaint = -Infinity; baseline = null;
    uiDt = agentDt = 0; gestureAt = -Infinity; R.lastFrameMs = null;
    if (document.hidden) {
      cancelAnimationFrame(frameId); frameId = 0;
      clearTimeout(idleTimer); idleTimer = 0;
      if (budget.touch && CM.game) {
        R.dropThemeStash(); R.evict((R.cacheLimit?.() ?? CFG.perf.cacheMaxPx) * .5, R.frame);
        CM.Analysis?.release?.(R);
      }
    } else wakeMap('visible');
  }
  document.addEventListener('visibilitychange', resetFrameClock);
  window.addEventListener('pageshow', resetFrameClock);
  CM.Settings.on(() => wakeMap('settings'));
  for (const ev of ['pointermove','pointerdown','pointerup','pointercancel','lostpointercapture','click','dblclick','wheel','keydown','keyup','input','change','resize','orientationchange','blur']) {
    window.addEventListener(ev, function (e) {
      if (!CM.game) return;
      const hover = ev === 'pointermove' && !e.buttons && !tools.ptr && !tools.pinch;
      if (hover && e.target !== canvas && !tools.cursor && !tools.hover) return;
      wakeMap(hover ? 'hover' : ev);
      if (ev === 'pointerdown' || ev === 'wheel' || ev === 'keydown' || (ev === 'pointermove' && e.buttons)) gestureAt = inputAt;
      if (ev === 'pointerdown' || ev === 'keydown') ui.lastActionAt = inputAt;
    }, { capture: true, passive: true });
  }
  window.visualViewport?.addEventListener('resize', () => wakeMap('resize'));
  document.fonts?.addEventListener?.('loadingdone', () => wakeMap('labels'));
  // 返回仍需连续绘制的具体原因。后台交通求解、静止的草案、跟车和道路流图层本身不要求重绘。
  function paintReason(g) {
    if (g.jumping) return 'jump';
    if (g.pending) return 'settlement';
    if (g.speed > 0) return 'running';
    if (!CM.Settings.renderProfile().idlePause) return 'disabled';
    const c = R.cam;
    if (tools.keys.size || tools.pinch || tools.ptr?.plat) return 'gesture';
    if (c.fly || c.t !== c.view || c.under !== c.tu || Math.abs(c.tz - c.zoom) > .001 ||
        Math.abs(c.yaw - c.tyaw) > .0001 || Math.abs(c.pitch - c.tpitch) > .001 || R.interacting) return 'camera';
    if (R.overviewChanged || stats.pendingVisible || g.city.dirty.size || R.overviewJob) return 'tiles';
    if (R.p3 && R.v3?.modelsPending) return 'models';
    if (waiting || R.warmUntil) return 'scene';
    if (R.layerFade !== (R.layer === 'none' ? 0 : 1) || R.labA !== (R.labelsOn ? 1 : 0) ||
        R.mapLabA !== (R.mapLabelsOn === false ? 0 : 1)) return 'layer';
    if (R.labelImage?.more) return 'labels';
    if (R.fx.length || R.hl) return 'highlight';
    return '';
  }
  function solving(g) {
    return !g.settlementError && !g._settlementTrafficNeedsRebuild && (!g.model.settled || !!g.model.predJob);
  }
  // 休眠期间无需 rAF。只维护延迟预测、存档、缓存回收，以及未发送事件的后台变化。
  function maintain() {
    idleTimer = 0;
    const g = CM.game;
    if (!g || document.hidden || !stats.idle) return;
    const now = performance.now();
    try {
      ui.maintainPaused(g, now);
      g.model.trimIdle(now);
    } catch (e) { console.error(e); }
    if (!stats.idle) return;
    const covered = CM.StationStudio?.active?.() || CM.NetMap?.isOpen();
    const reason = covered ? '' : paintReason(g);
    if (reason || solving(g)) return wakeMap(reason || 'traffic');
    scheduleMaintenance(g);
  }
  function scheduleMaintenance(g) {
    const d = g.draft;
    const due = d && d.autoVer !== d.ver && ui.lastDraftChange && !tools.drag &&
      (d.pred.state === 'idle' || d.pred.state === 'stale');
    idleTimer = setTimeout(maintain, due ? Math.min(1000, Math.max(20, ui.lastDraftChange + 1201 - performance.now())) : 1000);
  }
  function sleepMap(g, t) {
    // 一次性同步周期比休眠等待时间长的提示，避免计算已结束却仍显示“更新中”。
    ui.updateBanner(); ui.renderDraftbar();
    stats.idle = true;
    stats.reason = '';
    document.documentElement.classList.add('cm-map-idle');
    sample(t, true);
    scheduleMaintenance(g);
  }
  function frame(t) {
    frameId = 0;
    const g = CM.game;
    if (!g || document.hidden || loading || R.scenePaused || R.contextLost) return;
    counts.raf++;
    const workStarted = performance.now();
    R.frameWorkStart = workStarted;
    const dt = Math.min(.1, Math.max(0, (t - last) / 1000));
    last = t;
    if (CM.StationStudio?.active?.()) {
      budget.begin(t, gestureAt, false);
      try { g.update(0); } catch (e) { console.error(e); }
      agentDt = uiDt = 0;
      if (!frameId && !solving(g) && t - inputAt >= 600) sleepMap(g, t);
      else requestFrame();
      return;
    }
    budget.begin(t, gestureAt, !!(R.interacting || tools.ptr || tools.pinch || tools.keys.size || R.cam.fly));
    const wasSettled = g.model.settled, daily = g.model.daily;
    try { g.update(dt); } catch (e) { console.error(e); }
    const simulated = performance.now() - workStarted;
    if (!g.speed && ((!wasSettled && g.model.settled) || daily !== g.model.daily)) wakeMap('traffic');
    // 工作线程也可能在两帧间交回客流。只在已发布的日均结果发生变化时检查一次。
    if (g.model.settled && !g.jumping && !g.pending && albumDaily !== g.model.daily) {
      albumDaily = g.model.daily;
      CM.Album.update(g);
    }
    agentDt += dt;
    if (g.speed || dirty || R.interacting || agentDt >= .08) {
      try { CM.agents.update(Math.min(agentDt,.1), g, R); } catch (e) { console.error(e); }
      agentDt = 0;
    }
    try { CM.Follow.tick(dt); } catch (e) { console.error(e); }
    try { CM.Tutorial.tick(dt); } catch (e) { console.error(e); }
    try { tools.tick(dt); } catch (e) { console.error(e); }
    // 跳月、结算和线路图保持原有绘制预算。限帧只影响画面，不影响游戏时间步。
    const overlay = CM.NetMap?.isOpen();
    const paintInterval = g.jumping ? CFG.perf.jumpRenderMs : g.pending && !budget.active ? CFG.perf.settlementRenderMs : 0;
    const hold = overlay || (paintInterval && t - lastTimePaint < paintInterval);
    const reason = paintReason(g);
    stats.reason = reason || (dirty ? stats.lastWake : solving(g) ? 'traffic' : 'waiting');
    const paint = !hold && (reason || dirty) && paintLimit.due(t, CM.Settings.renderProfile().gameFps);
    if (paint) {
      const elapsed = !Number.isFinite(lastTimePaint) ? dt : Math.min(.1, (t - lastTimePaint) / 1000);
      // 静止后的纯悬停只更新上层画布，保留已经显示的 WebGL/WebGPU 底图。
      const reuse = hoverOnly && !reason && !CM.Follow.active() && !tools.drag && !g.draft?.liveSnap;
      lastTimePaint = t;
      dirty = hoverOnly = false;
      try { R.render(elapsed, ui, dt, reuse); if (!R.scenePaused && !R.contextLost) recordPaint(t); }
      catch (e) { if (R.is3D()) R.fail3D(e); else R.suspendScene(e); }
    }
    uiDt += dt;
    const uiInterval = R.interacting ? .05 : (!paint && !g.speed && !g.pending && !g.jumping ? .08 : 0);
    if (uiDt >= uiInterval) {
      try { CM.Soundscape.tick(uiDt); } catch (e) { console.error(e); }
      try { ui.tick(uiDt); } catch (e) { console.error(e); }
      uiDt = 0;
    }
    if (paint) {
      const ms = performance.now() - workStarted;
      if (!g.pending && !g.jumping) budget.finish(ms, simulated);
      R.noteFrameTime(ms);
    }
    const quiet = overlay ? !g.speed && !g.jumping && !g.pending : !reason && !dirty;
    if (quiet && !solving(g) && !CM.Tutorial.active() && t - inputAt >= 600 && !frameId) sleepMap(g,t);
    else requestFrame();
  }
  // 月结可能跨多帧。阻止修改存档状态的界面操作插入尚未提交的账目。
  for (const ev of ['click', 'input', 'change', 'submit', 'keydown']) {
    document.addEventListener(ev, function (event) {
      const g = CM.game;
      if (!g?.pending || loading) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (g.speed <= 0) return;
      // 暂停只影响下一个时钟步，不打断已经开始的结算。
      const target = event.target;
      const timeButton = ui.tbtns.pause.contains(target);
      const keyboardPause = ev === 'keydown' && !event.repeat && !event.isComposing && event.keyCode !== 229 &&
        (timeButton && (event.key === 'Enter' || event.key === ' ') ||
          (!target.closest?.('input, textarea, select') && !target.isContentEditable && CM.Keys.match(event) === 'pause'));
      if ((ev === 'click' && timeButton) || keyboardPause) ui.setSpeed(0);
    }, true);
  }
  // Safari 可能在切入后台后直接挂起页面。先暂存已完成的草案，再尝试写完整存档。
  function saveOnExit(event) {
    if (loading || ui._slotLoadRequest || !CM.game || ui.isSaved()) return;
    ui.checkpointDraft();
    if (event.type === 'beforeunload' || CM.Settings.get('autosave')) ui.doAutosave();
  }
  document.addEventListener('visibilitychange', function (event) { if (document.hidden) saveOnExit(event); });
  window.addEventListener('pagehide', saveOnExit);
  window.addEventListener('beforeunload', saveOnExit);
  window.addEventListener('resize', function () { R.resize(); });

  R.resize();
  R.cam.zoom = R.cam.tz = 17; R.cam.view = 1; R.cam.t = 1;
  showMenuBg(true);
  const startMenu = function () {
    ui.showStart();
    window.dispatchEvent(new Event('metro-ready'));
  };
  CM.Save.init().then(startMenu, startMenu).catch(e => {
    console.error(e); window.dispatchEvent(new Event('metro-failed'));
  });
})(window.CM);
