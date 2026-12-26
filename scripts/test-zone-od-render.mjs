// Run with node --test scripts/test-zone-od-render.mjs. No DOM, game session or sound engine.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const CM = { CFG: { CELL_M: 250, W: 240, H: 240, ZONE: 4, perf: {} }, Settings: { get() {} } };
const scope = vm.createContext({ CM, performance });
scope.window = scope;
for (const file of ['util.js', 'render.js']) {
  vm.runInContext(await readFile(new URL('../js/' + file, import.meta.url), 'utf8'), scope, { filename: file });
}

const snapshot = (mode = 'all') => ({
  mode, z: 10 * 60 + 10, x: 42, y: 42,
  items: Array.from({ length: 6 }, (_, i) => ({ z: 611 + i, x: 46 + i * 4, y: 42, value: 100 - 10 * i })),
});

function setup() {
  const curves = [], labels = [], circles = [], strokes = [], lines = [];
  let depth = 0, cityArrows = 0;
  const ctx = {
    setTransform() {}, fillRect() {}, drawImage() {}, beginPath() {}, closePath() {}, setLineDash() {}, fill() {},
    save() { depth++; }, restore() { depth--; },
    moveTo() {}, lineTo(x, y) { lines.push([x, y]); },
    quadraticCurveTo(...points) { curves.push(points); },
    stroke() { strokes.push([this.strokeStyle, this.lineWidth, this.globalAlpha]); },
    fillText(s, x, y) { labels.push({ s, x, y }); }, arc(x, y, r) { circles.push([x, y, r]); },
  };
  const R = Object.assign(Object.create(CM.Renderer.prototype), {
    ctx, cv: {}, dpr: 2, w: 800, h: 500, z: 10, ox: -20, oy: -170, hs: 0, M: [1, 0, 0, 1], det: 1,
    game: { city: {}, get model() { assert.fail('drawing must not request OD data'); } },
    cam: { cx: 42, cy: 42, zoom: 10, t: 0, under: 0, yaw: 0, pitch: 52 },
    frame: 0, time: 0, layer: 'flow', layerFade: 1, _glow: false, stats: {}, fx: [],
    core: { beginFrame() {}, allowance() { return 0; } }, drawDesire() { cityArrows++; },
  });
  for (const key of ['adaptDetail', 'resize', 'updateCamera', 'markDirty', 'drawFlatTiles', 'buildHeat', 'drawScenicZones',
    'drawHeritage', 'drawDemolitions', 'drawMetro', 'drawPortals', 'drawLabels', 'evict']) R[key] = () => {};
  return { R, ctx, curves, labels, circles, strokes, lines, depth: () => depth, cityArrows: () => cityArrows };
}

test('single-zone view replaces city arrows, draws at most five and restores the previous layer on close', () => {
  const { R, curves, labels, lines, depth, cityArrows } = setup();
  const zoneOD = snapshot();
  R.render(0.016, { zoneOD });
  assert.equal(cityArrows(), 0);
  assert.equal(curves.length, 5);
  assert.deepEqual(curves.map(c => c[2]).sort((a, b) => a - b), [440, 480, 520, 560, 600]);
  assert.deepEqual(labels.map(p => +p.s).sort(), [1, 2, 3, 4, 5]);
  assert.deepEqual(lines.slice(0, 4), [[380, 230], [420, 230], [420, 270], [380, 270]]);
  R.render(0.016, { zoneOD: { ...zoneOD, items: [] } });
  assert.equal(cityArrows(), 0);
  R.render(0.016, { zoneOD: null });
  assert.equal(cityArrows(), 1);
  assert.equal(curves.length, 5);
  assert.equal(depth(), 0);
});

test('crowded endpoints keep distinct ranks and highlight the focused row for each mode', () => {
  for (const [mode, color] of [['all', '#087F80'], ['car', '#C35318'], ['metro', '#245DCE']]) {
    const { R, ctx, labels, circles, strokes } = setup();
    R.z = 2; R.ox = 316; R.oy = 166;
    R.drawZoneOD(ctx, { ...snapshot(mode), focusZ: 614 });
    assert.equal(labels.length, 5);
    for (const a of labels) for (const b of labels) {
      if (a !== b) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= 26);
    }
    const focused = labels.find(p => p.s === '4');
    assert.ok(circles.some(([x, y, r]) => r === 14 && x === focused.x && y === focused.y - 0.5));
    assert.ok(strokes.some(([c, , alpha]) => c === color && alpha < 1));
  }
});

test('perspective projection clips off-screen arrows and never labels a false destination', () => {
  const { R, ctx, curves, labels } = setup();
  R.p3 = [0.04, 0, 0, 0, 0, 0, 0, 0, 0, -0.04, 0, -0.015, -1.68, 1.68, 0, 1.63];
  R.hw3 = 400; R.hh3 = 250; R.h3 = 1;
  const od = snapshot('metro');
  od.items = [od.items[0], { z: 2400, x: 42, y: 162, value: 45 }];
  R.drawZoneOD(ctx, od);
  assert.equal(curves.length, 2);
  assert.deepEqual(labels.map(p => p.s), ['1']);
  assert.ok(Math.abs(labels[0].x - R.P(46, 42, 0).x) < 1e-5);
  assert.ok(curves.flat().every(n => Number.isFinite(n) && Math.abs(n) < 1000));
});
