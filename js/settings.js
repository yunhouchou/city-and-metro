'use strict';
// 设置：主题、界面大小、色盲辅助、地图标注、交通动画、声音与三路音量、自动保存；本地保存并即时生效。
(function (CM) {
  const KEY = 'cm1.settings';
  // 按宽高分别缩放地图。均衡用精确的 2/3，让 3840 × 2160 对应 2560 × 1440。
  const scales = { '50%': 0.5, '67%': 2 / 3, '80%': 0.8, native: 1 };
  const renderPresets = {
    eco:      { scale: scales['50%'], gameFps: 30, menuFps: 15, gfx: 'standard', idlePause: true },
    balanced: { scale: scales['67%'], gameFps: 60, menuFps: 30, gfx: 'auto',     idlePause: true },
    hd:       { scale: scales['80%'], gameFps: 60, menuFps: 30, gfx: 'high',     idlePause: true },
    ultra:    { scale: scales.native, gameFps: 0,  menuFps: 60, gfx: 'high',     idlePause: true }
  };
  const preset = v => typeof v === 'string' && (v === 'custom' || Object.prototype.hasOwnProperty.call(renderPresets, v)) ? v : 'balanced';
  const customFields = {
    resolution: v => ['auto', ...Object.keys(scales), '1080p', '1440p', '4k'].includes(v) ? v : 'auto',
    gfx: v => ['auto', 'standard', 'high'].includes(v) ? v : 'auto',
    gameFps: v => [30, 60, 0].includes(v) ? v : 60,
    menuFps: v => [15, 30, 60].includes(v) ? v : 30,
    idlePause: v => v !== false
  };
  const statsMode = v => v === 'detail' ? v : v === true;
  const DEF = {
    mapView: '3d',    // 本机地图视角，独立于进度与地下视图
    language: 'zh-CN',    // 仅切换显示语言，不改地图、模拟与存档中的原文
    lighting: true,
    stationModels: true,
    immersive: false, // 城市中隐藏界面；键位和触屏按钮均可恢复。
    theme: 'auto',        // light | dark | auto（跟随系统）
    uiScale: 1,           // 界面大小
    labels: 'all',        // 地图标注：all 全部 | stations 仅车站 | none 关闭
    colorBlind: false,    // 色盲辅助配色及非颜色识别提示，只影响显示
    agents: true,         // 车辆、行人与列车动画
    gfx: 'auto', renderer: 'auto', renderPreset: 'balanced', resolution: 'auto', renderStats: false,
    gameFps: 60, menuFps: 30, idlePause: true, customReady: false,
    sound: true, volume: 0.6,   // 总开关与总音量
    trainVol: 0.7, ambVol: 0.6, // 列车音效、城市环境音（v2.0）
    autosave: true,
    hideSaveNote: false,
    nightFast: true, peakSlow: false, curveMode: 'smooth',
    grid: false, gridSnap: true,  // 视图工具及设置「游戏」页中的网格吸附
    gridUnit: 'km', scaleBar: true,
    keys: {},             // 自定义物理键位
    recentColors: [],      // 最近使用的自定义线路颜色
    lineTags: false, taskPins: false,
    buildAim: null,  // 未选择时根据触屏与窗口大小启用。显式选择在本机记住，建站、绘线共用。
    detail: 'simple',
    seenTips: [],
  };
  let cur = Object.assign({}, DEF);
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (s) {
      for (const k in DEF) if (s[k] !== undefined) cur[k] = s[k];
      // 升级时尊重原来选定的原生或固定分辨率。
      if (s.renderPreset === undefined && ['native','1080p','1440p','4k'].includes(s.resolution)) cur.renderPreset = 'custom';
      if (s.detail === undefined) cur.detail = 'pro';
      // 旧版的两个标注开关合并为一项
      if (s.labels === undefined && (s.stationLabels === false || s.mapLabels === false)) cur.labels = s.stationLabels === false ? 'none' : 'stations';
    } else {
      const t = localStorage.getItem('cm1.theme'); if (t === 'light' || t === 'dark') cur.theme = t;
      const so = JSON.parse(localStorage.getItem('cm1.sound') || 'null'); if (so) { cur.sound = so.enabled !== false; if (isFinite(so.volume)) cur.volume = so.volume; }
    }
  } catch (e) { /* 存储不可用时使用默认值 */ }
  for (const [k, validate] of Object.entries(customFields)) cur[k] = validate(cur[k]);
  cur.renderPreset = preset(cur.renderPreset);
  cur.customReady = cur.customReady === true || cur.renderPreset === 'custom' || cur.resolution !== 'auto';
  // 预设和自定义各自独立保存。渲染时复用当前配置，不在每帧组装新对象。
  function currentProfile() {
    if (cur.renderPreset !== 'custom') return renderPresets[cur.renderPreset];
    const { resolution, gameFps, menuFps, gfx, idlePause } = cur;
    return { scale: scales[resolution] ?? null, gameFps, menuFps, gfx, idlePause };
  }
  let profile = currentProfile();
  if (cur.mapView !== '2d') cur.mapView = '3d';
  if (cur.renderer !== 'webgl') cur.renderer = 'auto';
  cur.renderStats = statsMode(cur.renderStats);
  cur.colorBlind = cur.colorBlind === true;
  cur.immersive = cur.immersive === true;
  if (!['km', 'deg'].includes(cur.gridUnit)) cur.gridUnit = 'km';
  if (!['zh-CN', 'zh-TW', 'en'].includes(cur.language)) cur.language = 'zh-CN';
  const recent = function (v) { return Array.isArray(v) ? v.filter(function (c) { return typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c); }).map(function (c) { return c.toLowerCase(); }).filter(function (c, i, a) { return a.indexOf(c) === i; }).slice(0, 8) : []; };
  cur.recentColors = recent(cur.recentColors);
  if (!cur.keys || typeof cur.keys !== 'object' || Array.isArray(cur.keys)) cur.keys = {};
  const subs = [];
  function save() { try { localStorage.setItem(KEY, JSON.stringify(cur)); } catch (e) { /* ignore */ } }
  const mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  const mqRM = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const mqCompact = window.matchMedia ? window.matchMedia('(max-width: 760px), (max-width: 1024px) and (max-height: 520px) and (pointer: coarse)') : null;

  if (cur.detail !== 'simple' && cur.detail !== 'pro') cur.detail = 'pro';
  if (!Array.isArray(cur.seenTips)) cur.seenTips = [];
  const Settings = {
    DEF: DEF,
    renderPresets,
    renderProfile: () => profile,
    get: function (k) { return cur[k]; },
    // 手机采用更紧凑的基准；设置中保存的大小偏好不改写，几何定位共用实际缩放值。
    scale: function () { const value = Number(cur.uiScale), base = Number.isFinite(value) && value > 0 ? value : 1; return mqCompact && mqCompact.matches ? Math.max(0.75, base * 0.8) : base; },
    all: function () { return Object.assign({}, cur); },
    set: function (k, v) {
      if (k === 'language' && !['zh-CN', 'zh-TW', 'en'].includes(v)) v = 'zh-CN';
      if (k === 'renderPreset') v = preset(v);
      if (k === 'renderStats') v = statsMode(v);
      const field = Object.prototype.hasOwnProperty.call(customFields, k);
      if (field) v = customFields[k](v);
      if (k === 'mapView' && v !== '2d') v = '3d';
      if (k === 'renderer' && v !== 'webgl') v = 'auto';
      if (k === 'colorBlind' || k === 'immersive') v = v === true;
      if (k === 'recentColors') v = recent(v);
      if (k === 'detail') v = v === 'simple' ? 'simple' : 'pro';
      const manual = field && cur.renderPreset !== 'custom';
      if (!manual && cur[k] === v) return;
      // 第一次展开自定义时继承当前档，兼容旧版已选的场景细节。
      if (!cur.customReady && (manual || (k === 'renderPreset' && v === 'custom'))) {
        cur.resolution = Object.keys(scales).find(key => scales[key] === profile.scale);
        cur.gameFps = profile.gameFps;
        cur.menuFps = profile.menuFps;
        if (cur.gfx === 'auto') cur.gfx = profile.gfx;
        cur.idlePause = profile.idlePause;
        cur.customReady = true;
      }
      if (manual) cur.renderPreset = 'custom';
      cur[k] = v;
      if (field || k === 'renderPreset') profile = currentProfile();
      save();
      Settings.apply(k);
      if (manual) for (const f of subs) { try { f('renderPreset', cur.renderPreset); } catch (e) { console.error(e); } }
      for (const f of subs) { try { f(k, v); } catch (e) { console.error(e); } }
    },
    reset: function () {
      cur = Object.assign({}, DEF); profile = currentProfile(); save();
      Settings.apply();
      for (const k of Object.keys(DEF)) for (const f of subs) { try { f(k, cur[k]); } catch (e) { console.error(e); } }
    },
    on: function (fn) { subs.push(fn); },
    // 系统“减少动态效果”偏好（不再单独设置）
    reducedMotion: function () { return !!(mqRM && mqRM.matches); },
    resolvedTheme: function () { return cur.theme === 'auto' ? (mq && mq.matches ? 'dark' : 'light') : cur.theme; },
    apply: function (k) {
      const root = document.documentElement;
      if (!k || k === 'detail') root.dataset.detail = cur.detail;
      if (CM.I18n && (!k || k === 'language')) CM.I18n.apply(cur.language);
      if (!k || k === 'theme') { if (CM.setTheme) CM.setTheme(Settings.resolvedTheme()); else root.dataset.theme = Settings.resolvedTheme(); }
      if (CM.R && (!k || k === 'lighting')) { CM.R.clearImages(); CM.R.dropThemeStash(); CM.R.overviewStale = true; }
      if (!k || k === 'uiScale') root.style.setProperty('--uiz', String(Settings.scale()));
      if (!k || k === 'colorBlind') {
        root.dataset.colorBlind = String(cur.colorBlind);
        if (CM.R) { CM.R.heatKey = ''; CM.R.heatLayers.clear(); CM.R._cgBmp = null; CM.R.labelImage = null; }
        if (CM.Stats) CM.Stats.redraw();
        if (CM.NetMap) CM.NetMap.refresh(true);
      }
      if (k === 'theme' && cur.colorBlind && CM.NetMap) CM.NetMap.refresh(true);
      if (!k || k === 'sound' || k === 'volume') { if (CM.Sound) { CM.Sound.setEnabled(cur.sound); CM.Sound.setVolume(cur.volume); } }
      if (CM.Sound && (!k || k === 'trainVol')) CM.Sound.setTrainVolume(cur.trainVol);
      if (CM.Sound && (!k || k === 'ambVol')) CM.Sound.setAmbVolume(cur.ambVol);
      if (CM.R && (!k || k === 'labels' || k === 'agents')) { CM.R.labelsOn = cur.labels !== 'none'; CM.R.mapLabelsOn = cur.labels === 'all'; CM.R.agentsOn = cur.agents; }
      if (CM.R && (!k || k === 'lineTags')) CM.R.labelImage = null;
      if (!k || k === 'lighting') { root.dataset.lighting = cur.lighting === false ? 'off' : 'on';  }
    },
  };
  if (mq && mq.addEventListener) mq.addEventListener('change', function () { if (cur.theme === 'auto') Settings.apply('theme'); });
  if (mqCompact && mqCompact.addEventListener) mqCompact.addEventListener('change', function () { Settings.apply('uiScale'); if (CM.ui) { CM.ui.layoutHud(); CM.ui.renderToolbar(); } });
  CM.Settings = Settings;
})(window.CM);
