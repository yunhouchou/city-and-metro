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
    document: { documentElement: { dataset: {}, style: { setProperty() {} } } },
    matchMedia: query => ({ matches: touch && query === '(pointer: coarse)' }),
    localStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) },
  });
  ctx.window = ctx;
  for (const script of scripts) script.runInContext(ctx);
  return { ...ctx.CM, ctx, saved: () => JSON.parse(storage.get('cm1.settings')) };
}

const { FrameLimiter, Settings, saved } = screen();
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

const profiles = [
  ['eco', 0.5, 30, 15, 1920, 1080],
  ['balanced', 2 / 3, 60, 30, 2560, 1440],
  ['hd', 0.8, 60, 30, 3072, 1728],
  ['ultra', 1, 0, 60, 3840, 2160],
];
assert.equal(Settings.get('renderPreset'), 'balanced');
for (const [name, scale, gameFps, menuFps] of profiles) {
  Settings.set('renderPreset', name);
  assert.deepEqual({ ...Settings.renderProfile() }, { scale, gameFps, menuFps });
  assert.equal(screen(saved()).Settings.get('renderPreset'), name);
}
Settings.set('renderPreset', 'bogus');
assert.equal(Settings.get('renderPreset'), 'balanced');
assert.equal(screen({ resolution: 'auto' }).Settings.get('renderPreset'), 'balanced');
for (const [resolution, expected] of [['native', 1], ['1080p', 0.5], ['1440p', 2 / 3], ['4k', 1]]) {
  const { Settings: s, Renderer, saved } = screen({ resolution });
  assert.equal(s.get('renderPreset'), 'custom');
  assert.equal(s.renderProfile(), null);
  assert.equal(Renderer.prototype.renderRatio(2160, 3840, 0), expected);
  s.set('renderPreset', 'eco');
  assert.equal(Renderer.prototype.renderRatio(2160, 3840, 0), 0.5);
  s.set('resolution', resolution);
  assert.equal(screen(saved()).Settings.get('renderPreset'), 'custom');
  assert.equal(Renderer.prototype.renderRatio(2160, 3840, 0), expected);
}
console.log('PASS preset values and reload, legacy resolutions and manual override');

for (const dpr of [1, 2]) {
  const { ctx, Renderer, Settings, RenderCore } = screen({}, { dpr });
  const r = Object.assign(Object.create(Renderer.prototype), { cv: { style: {} }, dropThemeStash() {} });
  const core = new RenderCore();
  const cv = { style: {} };
  const view = { cv, maxSide: 4096, r: { setDrawingBufferSize(w, h, ratio) {
    cv.width = Math.floor(w * ratio); cv.height = Math.floor(h * ratio);
  } } };
  for (const [width, height] of [[3840, 2160], [2160, 3840]]) {
    ctx.innerWidth = width / dpr; ctx.innerHeight = height / dpr;
    for (const [name, scale, , , w, h] of profiles) {
      Settings.set('renderPreset', name);
      r.resize();
      assert.equal(r.mapDpr, dpr * scale);
      assert.deepEqual([r.cv.width, r.cv.height], [width, height], 'Native overlays');
      core.resize(view, r, 2);
      assert.deepEqual([cv.width, cv.height], width > height ? [w, h] : [h, w]);
      assert.deepEqual(cv.style, { width: ctx.innerWidth + 'px', height: ctx.innerHeight + 'px' });
    }
  }
}
const mobile = screen({ renderPreset: 'ultra' }, { dpr: 3, touch: true }).Renderer.prototype;
for (const overlay of [true, false]) {
  const ratio = mobile.renderRatio(1024, 1366, 0, overlay);
  assert.ok(Math.abs(ratio ** 2 * 1024 * 1366 - 3.7e6) < 1e-6);
  assert.equal(mobile.renderRatio(1366, 1024, 0, overlay), ratio);
  assert.equal(mobile.renderRatio(400, 2000, 0, overlay), 4096 / 2000);
}
console.log('PASS 4K and Retina backing buffers, native overlays, portrait and mobile safety caps');
