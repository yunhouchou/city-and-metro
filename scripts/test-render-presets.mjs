import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

// Run the actual renderer methods against synthetic screens and in-memory preferences.
const scripts = await Promise.all(['util', 'config', 'render-core', 'settings', 'render'].map(async name => {
  const filename = 'js/' + name + '.js';
  return new vm.Script(await readFile(new URL('../' + filename, import.meta.url), 'utf8'), { filename });
}));
function screen(prefs, { dpr = 1, touch = false } = {}) {
  const storage = new Map();
  if (prefs) storage.set('cm1.settings', JSON.stringify(prefs));
  const ctx = vm.createContext({
    devicePixelRatio: dpr,
    navigator: { deviceMemory: 8 },
    document: { documentElement: { dataset: {}, style: { setProperty() {} } } },
    matchMedia: query => ({ matches: touch && query === '(pointer: coarse)' }),
    localStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) },
  });
  ctx.window = ctx;
  for (const script of scripts) script.runInContext(ctx);
  return { ...ctx.CM, ctx, saved: () => JSON.parse(storage.get('cm1.settings')) };
}

const { FrameLimiter } = screen();
for (const hz of [60, 120, 144, 160]) {
  for (const target of [15, 30, 60, 0]) {
    const limiter = new FrameLimiter();
    const frames = [];
    for (let i = 0; i < hz * 10; i++) {
      const t = i * 1000 / hz;
      if (limiter.due(t, target)) frames.push(t);
    }
    const rate = target || hz;
    assert.equal(frames.length, rate * 10, hz + ' Hz, cap ' + target);
    // At non-integral refresh ratios, retain the fractional interval across frames.
    frames.forEach((t, i) => assert.ok(Math.abs(t - i * 1000 / rate) < 1000 / hz + 0.51));
  }
}
const limiter = new FrameLimiter();
assert.ok(limiter.due(0, 15) && !limiter.due(6, 15));
assert.ok(limiter.due(12, 60) && !limiter.due(20, 60));
assert.ok(limiter.due(30, 60) && limiter.due(36, 0) && limiter.due(42, 0));
assert.ok(limiter.due(48, 30) && !limiter.due(60, 30));
assert.ok(limiter.due(5020, 30) && !limiter.due(5026, 30) && !limiter.due(5050, 30));
assert.ok(limiter.due(5054, 30));
limiter.reset();
assert.ok(limiter.due(5055, 30));
console.log('PASS 15/30/60 FPS and uncapped on 60/120/144/160 Hz, switching and long stalls');

const quality = (scale, gameFps, menuFps, gfx) => ({ scale, gameFps, menuFps, gfx, idlePause: true });
const profiles = [
  { name: 'eco', resolution: '50%', w: 1920, h: 1080, expected: quality(0.5, 30, 15, 'standard') },
  { name: 'balanced', resolution: '67%', w: 2560, h: 1440, expected: quality(2 / 3, 60, 30, 'auto') },
  { name: 'hd', resolution: '80%', w: 3072, h: 1728, expected: quality(0.8, 60, 30, 'high') },
  { name: 'ultra', resolution: 'native', w: 3840, h: 2160, expected: quality(1, 0, 60, 'high') },
];
const checkProfile = (s, expected) => assert.deepEqual({ ...s.renderProfile() }, expected);
assert.equal(screen().Settings.get('renderPreset'), 'balanced');
for (const { name, resolution, expected } of profiles) {
  // Upgrade a saved preset from before custom frame rates were available.
  const { Settings: s, saved } = screen({ renderPreset: name, resolution: 'auto', gfx: 'auto' });
  checkProfile(s, expected);
  s.set('renderPreset', 'custom');
  assert.equal(s.get('resolution'), resolution);
  checkProfile(s, expected);
  const restored = screen(saved()).Settings;
  assert.equal(restored.get('renderPreset'), 'custom');
  checkProfile(restored, expected);
  // A direct edit must also inherit the untouched controls, including 0 (unlimited).
  const direct = screen({ renderPreset: name }).Settings;
  direct.set('idlePause', false);
  assert.equal(direct.get('renderPreset'), 'custom');
  checkProfile(direct, { ...expected, idlePause: false });
}
assert.equal(screen({ resolution: 'auto' }).Settings.get('renderPreset'), 'balanced');
for (const [resolution, expected] of [['native', 1], ['1080p', 0.5], ['1440p', 2 / 3], ['4k', 1]]) {
  const { Settings: s, Renderer, saved } = screen({ resolution, gfx: 'high', renderStats: true });
  assert.equal(s.get('renderPreset'), 'custom');
  assert.equal(s.get('renderStats'), true);
  checkProfile(s, quality(resolution === 'native' ? 1 : null, 60, 30, 'high'));
  assert.equal(Renderer.prototype.renderRatio(2160, 3840, 0), expected);
  s.set('renderPreset', 'eco');
  assert.equal(Renderer.prototype.renderRatio(2160, 3840, 0), 0.5);
  s.set('resolution', resolution);
  assert.equal(screen(saved()).Settings.get('renderPreset'), 'custom');
  assert.equal(Renderer.prototype.renderRatio(2160, 3840, 0), expected);
}
const legacy = screen({ renderPreset: 'eco', resolution: 'auto', gfx: 'high' }).Settings;
legacy.set('renderPreset', 'custom');
assert.equal(legacy.renderProfile().gfx, 'high');
console.log('PASS preset migration, first custom edit, inherited frame limits and legacy manual settings');

{
  const { Settings: s, saved } = screen();
  for (const [key, value] of Object.entries({ resolution: '80%', gameFps: 0, menuFps: 15, gfx: 'standard', idlePause: false })) {
    s.set(key, value);
  }
  const custom = { scale: 0.8, gameFps: 0, menuFps: 15, gfx: 'standard', idlePause: false };
  checkProfile(s, custom);
  for (const { name, expected } of profiles) {
    s.set('renderPreset', name);
    checkProfile(s, expected);
    const restored = screen(saved()).Settings;
    assert.equal(restored.get('renderPreset'), name);
    restored.set('renderPreset', 'custom');
    checkProfile(restored, custom);
  }
  for (const mode of [true, 'detail', false, 'detail']) {
    s.set('renderStats', mode);
    const restored = screen(saved()).Settings;
    assert.equal(restored.get('renderStats'), mode);
    assert.equal(restored.get('renderPreset'), 'ultra');
    restored.set('renderPreset', 'custom');
    checkProfile(restored, custom);
  }
  s.set('renderPreset', 'bogus');
  assert.equal(s.get('renderPreset'), 'balanced');
  s.reset();
  assert.equal(s.get('renderStats'), false);
  s.set('renderPreset', 'custom');
  checkProfile(s, quality(2 / 3, 60, 30, 'auto'));
}
const invalid = screen({ renderPreset: 'custom', resolution: '0%', gfx: 'unknown', gameFps: -30, menuFps: 0, idlePause: null, renderStats: 'false' }).Settings;
assert.equal(invalid.get('renderStats'), false);
checkProfile(invalid, quality(null, 60, 30, 'auto'));
console.log('PASS custom settings survive preset changes, stats modes, reload, validation and reset');

const makeRenderer = Renderer => new Renderer({ style: {}, getContext: () => ({}) });
{
  const { Renderer, Settings: s } = screen();
  const r = makeRenderer(Renderer);
  const load = (ms, frames) => {
    r.noteFrameTime(ms);
    for (let i = 0; i < frames; i++) r.adaptDetail(1 / 60);
    assert.equal(r.stats.detailTier, r.detail.tier);
    return r.detail.tier;
  };
  s.set('gfx', 'standard');
  assert.equal(load(1, 180), 1);
  assert.equal(load(50, 90), 1);
  s.set('gfx', 'high');
  assert.equal(load(50, 90), 0);
  s.set('gfx', 'auto');
  assert.equal(load(50, 90), 2);
  assert.equal(load(1, 180), 0);
  assert.equal(s.renderProfile().scale, 2 / 3);
  const counts = r.stats.counts;
  for (const layer of ['map', 'base', 'scene', 'buildings', 'metro', 'actors', 'labels', 'overlay', 'gl', 'gpu']) {
    assert.equal(counts[layer], 0, 'Detail selection must not count as a draw: ' + layer);
  }
  assert.notEqual(counts, makeRenderer(Renderer).stats.counts);
}
console.log('PASS standard and high detail stay fixed, auto adapts and layer meters start independently');

for (const dpr of [1, 2]) {
  const { ctx, Renderer, Settings, RenderCore } = screen({}, { dpr });
  const r = makeRenderer(Renderer);
  const core = new RenderCore();
  const cv = { style: {} };
  const view = { cv, maxSide: 4096, r: { setDrawingBufferSize(w, h, ratio) {
    cv.width = Math.floor(w * ratio); cv.height = Math.floor(h * ratio);
  } } };
  for (const [width, height] of [[3840, 2160], [2160, 3840]]) {
    ctx.innerWidth = width / dpr; ctx.innerHeight = height / dpr;
    for (const { name, resolution, expected, w, h } of profiles) {
      for (const [setting, choice] of [['renderPreset', name], ['resolution', resolution]]) {
        Settings.set(setting, choice);
        r.resize();
        assert.equal(r.mapDpr, dpr * expected.scale);
        assert.deepEqual([r.cv.width, r.cv.height], [width, height], 'Native overlays');
        core.resize(view, r, 2);
        assert.deepEqual([cv.width, cv.height], width > height ? [w, h] : [h, w]);
        assert.deepEqual(cv.style, { width: ctx.innerWidth + 'px', height: ctx.innerHeight + 'px' });
      }
    }
  }
}
{
  const { Renderer, Settings: s } = screen({}, { dpr: 1.5 });
  const r = makeRenderer(Renderer);
  for (const [mode, ratio] of [['1080p', 1], ['1440p', 4 / 3], ['4k', 2], ['native', 1.5], ['67%', 1]]) {
    s.set('resolution', mode);
    assert.equal(r.renderRatio(1920, 1080, 2), ratio);
    assert.equal(r.renderRatio(1920, 1080, 2, true), 1.5, 'Manual resolution only scales the map');
  }
  s.set('resolution', 'auto');
  for (const [tier, factor] of [1, 0.85, 0.7].entries()) {
    assert.equal(r.renderRatio(1920, 1080, tier), 1.5 * factor);
    assert.equal(r.renderRatio(1920, 1080, tier, true), 1.5);
  }
}
const mobile = screen({ renderPreset: 'ultra' }, { dpr: 3, touch: true }).Renderer.prototype;
for (const overlay of [true, false]) {
  const ratio = mobile.renderRatio(1024, 1366, 0, overlay);
  assert.ok(Math.abs(ratio ** 2 * 1024 * 1366 - 3.7e6) < 1e-6);
  assert.equal(mobile.renderRatio(1366, 1024, 0, overlay), ratio);
  assert.equal(mobile.renderRatio(400, 2000, 0, overlay), 4096 / 2000);
}
console.log('PASS 4K, Retina and fractional DPR, manual and auto resolution, native overlays and mobile safety caps');
