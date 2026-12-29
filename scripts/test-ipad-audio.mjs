// Run with node --test scripts/test-ipad-audio.mjs. No browser, files or real speakers are used for playback.
// This tests Web Audio scheduling and lifecycle. Only an actual iPad can verify speaker output.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { setImmediate as settle } from 'node:timers/promises';
import vm from 'node:vm';

const scripts = await Promise.all(['settings.js', 'sound.js'].map(async filename =>
  new vm.Script(await readFile(new URL('../js/' + filename, import.meta.url), 'utf8'), { filename })));

function events() {
  const listeners = new Map();
  return {
    addEventListener(type, fn, opts) {
      if (!listeners.has(type)) listeners.set(type, new Map());
      listeners.get(type).set(fn, opts?.once);
    },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
    emit(type, info = {}) {
      const ev = { type, isTrusted: true, target: this, currentTarget: this, ...info };
      for (const [fn, once] of [...(listeners.get(type) || [])]) {
        if (once) this.removeEventListener(type, fn);
        fn.call(this, ev);
      }
      this['on' + type]?.(ev);
    },
  };
}

function browser({ api = 'AudioContext', sound = true, desktop = false, audioSession = { type: 'auto' } } = {}) {
  // Keep wall time independent of the audio clock. WebKit can report running
  // while the latter stays frozen at a nonzero value.
  let now = 100, timerId = 0, latest;
  const timers = new Map(), nextContext = {};
  const performance = { now: () => now };
  function setTimeout(fn, ms = 0) {
    timers.set(++timerId, { fn, at: now + Math.max(ms, 1) });
    return timerId;
  }
  function clearTimeout(id) { timers.delete(id); }
  async function advance(ms) {
    const end = now + ms;
    await settle();
    while (true) {
      const [id, timer] = [...timers].sort((a, b) => a[1].at - b[1].at)[0] || [];
      const to = Math.min(end, timer?.at ?? end);
      if (latest?.state === 'running' && !latest.frozen) latest.currentTime += (to - now) / 1000;
      now = to;
      if (timer?.at !== now) break;
      timers.delete(id);
      timer.fn();
      await settle();
    }
  }
  const document = { ...events(), hidden: false, visibilityState: 'visible',
    documentElement: { dataset: {}, style: { setProperty() {} } } };
  const userActivation = { isActive: false, hasBeenActive: false };
  const window = {
    ...events(), document, CM: {}, performance, console, setTimeout, clearTimeout, queueMicrotask,
    navigator: { platform: 'MacIntel', maxTouchPoints: desktop ? 0 : 5, userActivation, audioSession,
      userAgent: desktop ? 'Mozilla/5.0 Chrome/130.0' : 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15' },
    localStorage: { getItem: key => key === 'cm1.settings' ? JSON.stringify({ sound }) : null, setItem() {} },
  };
  window.window = window;
  function param() {
    return { value: 1, setValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {},
      linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} };
  }
  const node = () => ({ connect(to) { return to; }, disconnect() {} });
  let notes = 0, contexts = 0;
  class Context {
    constructor() {
      contexts++;
      latest = this;
      Object.assign(this, events(), { state: 'suspended', currentTime: 0, sampleRate: 44100,
        destination: node(), pending: [] }, nextContext);
      for (const key of Object.keys(nextContext)) delete nextContext[key];
    }
    change(state) {
      if (this.state === state) return;
      this.state = state;
      queueMicrotask(() => this.emit('statechange'));
    }
    resume() {
      if (this.state === 'closed') return Promise.reject(new Error('closed'));
      if (this.resumeMode === 'reject') return Promise.reject(new Error('resume blocked'));
      if (this.resumeMode === 'interrupted') {
        this.change('interrupted');
        return Promise.resolve();
      }
      // A blocked resume() can remain pending until a fresh gesture-based attempt.
      if (this.resumeMode === 'pending' || (!userActivation.isActive && this.state !== 'running')) {
        return new Promise(resolve => this.pending.push(resolve));
      }
      this.restore();
      return Promise.resolve();
    }
    restore() {
      this.resumeMode = null;
      this.change('running');
      for (const resolve of this.pending.splice(0)) resolve();
    }
    async suspend() { this.change('suspended'); }
    async close() { this.change('closed'); }
    createGain() { return { ...node(), gain: param() }; }
    createDynamicsCompressor() { return { ...node(), threshold: param(), knee: param(), ratio: param(), attack: param(), release: param() }; }
    createBiquadFilter() { return { ...node(), frequency: param(), Q: param() }; }
    createDelay() { return { ...node(), delayTime: param() }; }
    createStereoPanner() { return { ...node(), pan: param() }; }
    createBuffer(channels, length, rate) {
      const data = Array.from({ length: channels }, () => new Float32Array(length));
      return { length, sampleRate: rate, duration: length / rate, getChannelData: i => data[i] };
    }
    createBufferSource() { return { ...node(), start() {}, stop() {} }; }
    createOscillator() {
      const ctx = this;
      return { ...node(), frequency: param(), start() { if (ctx.state === 'running') notes++; }, stop() {} };
    }
  }
  if (api) window[api] = Context;
  vm.createContext(window);
  for (const script of scripts) script.runInContext(window);
  const { Settings, Sound } = window.CM;
  Settings.apply(); // main.js applies saved settings before the first user interaction.
  return {
    Sound, Settings, notes: () => notes, contexts: () => contexts, audioSession, window,
    nextContext, latest: () => latest, advance,
    async gesture(type, action) {
      userActivation.isActive = desktop || type !== 'pointerdown';
      userActivation.hasBeenActive ||= userActivation.isActive;
      try {
        const info = { pointerType: desktop ? 'mouse' : 'touch', target: document, isPrimary: true, button: 0 };
        window.emit(type, info);
        document.emit(type, info);
        action?.();
      } finally { userActivation.isActive = false; }
      await settle();
    },
    async visibility(hidden) {
      document.hidden = hidden;
      document.visibilityState = hidden ? 'hidden' : 'visible';
      document.emit('visibilitychange');
      window.emit('visibilitychange', { target: document });
      await settle();
    },
  };
}

for (const type of ['touchend', 'pointerup']) {
  test('touch unlock via ' + type + ' when pointerdown is insufficient', async () => {
    const { Sound, gesture, notes } = browser({ api: type === 'touchend' ? 'webkitAudioContext' : 'AudioContext' });
    await gesture('pointerdown');
    assert.ok(!Sound.ctx());
    await gesture(type);
    assert.equal(Sound.ctx()?.state, 'running');
    const before = notes();
    Sound.play('tap');
    assert.ok(notes() > before);
    assert.ok(Sound.cue('doorOpen', 'train', 0));
    assert.ok(Sound.cue('stationChime', 'amb', 0));
  });
}

for (const cause of ['interrupted', 'background']) {
  test('recover after ' + cause + ' when a new gesture is required', async () => {
    const { Sound, gesture, visibility } = browser();
    await gesture('keydown');
    const ctx = Sound.ctx();
    assert.ok(ctx);
    if (cause === 'interrupted') {
      ctx.change('interrupted');
      await settle();
    } else {
      await visibility(true);
      assert.ok(!Sound.ctx());
      assert.equal(Sound.cue('bird', 'amb', 0), false);
      await visibility(false);
    }
    await gesture('pointerdown');
    await gesture('touchend');
    assert.equal(Sound.ctx()?.state, 'running');
    assert.ok(Sound.cue('doorClose', 'train', 0));
  });
}

test('respect saved mute, re-enable, zero volume and explicit mute', async () => {
  const { Sound, Settings, gesture, notes, visibility } = browser({ sound: false });
  await gesture('touchend');
  assert.equal(Sound.enabled, false);
  assert.ok(!Sound.ctx());
  await gesture('click', () => { Settings.set('sound', true); Sound.play('toggle'); });
  assert.ok(Sound.ctx());
  assert.ok(notes() > 0);
  Settings.set('volume', 0);
  await gesture('touchend');
  assert.ok(!Sound.ctx());
  assert.equal(Sound.cue('doorOpen', 'train', 0), false);
  await gesture('click', () => Settings.set('volume', 0.6));
  assert.ok(Sound.ctx());
  Settings.set('sound', false);
  await visibility(true);
  await visibility(false);
  await gesture('touchend');
  assert.ok(!Sound.ctx());
});

test('desktop button click still schedules feedback', async () => {
  const { Sound, gesture, notes, advance } = browser({ desktop: true });
  await gesture('pointerdown');
  const before = notes();
  await gesture('click', () => Sound.play('click'));
  await advance(40);
  assert.ok(notes() > before);
});

test('no Web Audio API degrades silently', async () => {
  const { Sound, gesture, visibility } = browser({ api: null });
  await gesture('touchend');
  Sound.play('tap');
  await visibility(true);
  await visibility(false);
  assert.ok(!Sound.ctx());
  assert.equal(Sound.status(), 'unavailable');
  assert.equal(Sound.cue('stationChime', 'amb', 0), false);
  assert.equal(Sound.retry(), false);
});

test('no startup before a trusted input, no duplicated context for a single tap', async () => {
  const { window, Sound, contexts, gesture, audioSession } = browser();
  Sound.play('good');
  window.emit('click', { isTrusted: false });
  assert.equal(contexts(), 0);
  assert.equal(audioSession.type, 'auto');
  for (const type of ['pointerdown', 'pointerup', 'touchend', 'click']) await gesture(type);
  assert.equal(contexts(), 1);
  assert.equal(audioSession.type, 'playback');
});

test('iPad media session is released on mute and page hide, reacquired on return', async () => {
  const { window, Settings, Sound, gesture, audioSession } = browser();
  await gesture('touchend');
  window.emit('pagehide');
  await settle();
  assert.equal(audioSession.type, 'auto');
  assert.equal(Sound.ctx(), null);
  assert.equal(Sound.status(), 'hidden');
  window.emit('pageshow');
  await gesture('touchend');
  assert.equal(audioSession.type, 'playback');
  Settings.set('sound', false);
  assert.equal(audioSession.type, 'auto');
  assert.equal(Sound.retry(), false);
  await gesture('click', () => Settings.set('sound', true));
  assert.equal(audioSession.type, 'playback');
  Settings.set('volume', 0);
  assert.equal(audioSession.type, 'auto');
  assert.equal(Sound.retry(), false);
});

test('a touch reclaims playback after a system reset without replacing a healthy context', async () => {
  const { Sound, Settings, gesture, audioSession, advance } = browser({ audioSession: { type: 'ambient' } });
  await gesture('touchend');
  const original = Sound.ctx();
  assert.equal(audioSession.type, 'playback');
  audioSession.type = 'auto';
  await advance(500);
  await gesture('touchend');
  assert.equal(audioSession.type, 'playback');
  assert.equal(Sound.ctx(), original);
  Settings.set('sound', false);
  assert.equal(audioSession.type, 'ambient');
});

test('unsupported or restricted media session does not block audio', async () => {
  for (const options of [{ audioSession: null }, { audioSession: Object.freeze({type:'auto'}) }, { desktop: true }]) {
    const { Sound, gesture, audioSession } = browser(options);
    await gesture('click');
    assert.ok(Sound.ctx());
    if (audioSession) assert.equal(audioSession.type, 'auto');
  }
});

test('new gesture replaces a closed context, manual retry replaces a stuck running one and previews sound', async () => {
  const { Sound, gesture, notes, contexts } = browser();
  await gesture('touchend');
  await Sound.ctx().close();
  await gesture('touchend');
  const old = Sound.ctx();
  assert.ok(old);
  assert.equal(contexts(), 2);
  const n = notes();
  await gesture('click', () => assert.ok(Sound.retry()));
  assert.equal(old.state, 'closed');
  assert.notEqual(Sound.ctx(), old);
  assert.equal(contexts(), 3);
  assert.ok(notes() > n);
  assert.ok(Sound.cue('doorOpen', 'train', 0));
});

test('status follows clock progress, a nonzero freeze and automatic recovery', async () => {
  const { Sound, gesture, advance, latest, contexts } = browser();
  assert.equal(Sound.status(), 'idle');
  await gesture('touchend');
  assert.equal(Sound.status(), 'starting');
  await advance(500);
  assert.equal(Sound.status(), 'running');
  const first = latest();
  assert.ok(first.currentTime > 0);
  first.frozen = true;
  await advance(2000);
  assert.equal(first.state, 'running');
  assert.equal(Sound.status(), 'stalled');
  assert.equal(Sound.ctx(), null);
  assert.equal(contexts(), 1, 'reading status does not rebuild audio');
  await gesture('touchend');
  assert.equal(contexts(), 2);
  assert.equal(Sound.status(), 'starting');
  await advance(500);
  assert.equal(Sound.status(), 'running');
  await latest().close();
  assert.equal(Sound.status(), 'closed');
});

test('a progressing audio clock survives idle time and a background round trip', async () => {
  const { Sound, contexts, gesture, visibility, advance } = browser();
  await gesture('touchend');
  const first = Sound.ctx();
  await advance(4000);
  await gesture('click');
  await visibility(true);
  await advance(10000);
  await visibility(false);
  await gesture('touchend');
  const before = first.currentTime;
  await advance(4000);
  await gesture('click');
  assert.ok(first.currentTime > before);
  assert.equal(Sound.ctx(), first);
  assert.equal(contexts(), 1);
});

for (const failure of ['frozen at startup', 'frozen after background', 'pending', 'reject', 'interrupted']) {
  test('next trusted tap replaces one stuck context: ' + failure, async () => {
    const { Sound, contexts, gesture, visibility, advance, nextContext, latest, window } = browser();
    if (failure === 'frozen at startup') Object.assign(nextContext, { currentTime: 0.25, frozen: true });
    else if (failure !== 'frozen after background') nextContext.resumeMode = failure;
    await gesture('touchend');
    const stuck = latest();
    if (failure === 'frozen after background') {
      await advance(3000);
      await visibility(true);
      stuck.frozen = true;
      await visibility(false);
      await gesture('touchend');
    }
    const before = stuck.currentTime;
    await advance(3000);
    assert.equal(stuck.currentTime, before);
    if (stuck.frozen) {
      assert.equal(stuck.state, 'running');
      assert.ok(before > 0);
      assert.equal(Sound.status(), 'stalled');
    } else {
      assert.equal(Sound.status(), failure === 'interrupted' ? 'interrupted' : 'suspended');
    }
    window.emit('click', { isTrusted: false });
    await gesture('pointerdown');
    assert.equal(contexts(), 1, 'no recovery without a trusted activation');
    await gesture('pointerup');
    assert.equal(contexts(), 2, 'rebuild on the first eligible event');
    await gesture('touchend');
    await gesture('click');
    assert.equal(contexts(), 2, 'do not rebuild twice for the same tap');
    assert.equal(stuck.state, 'closed');
    assert.equal(Sound.ctx()?.state, 'running');
  });
}

for (const cause of ['mute', 'zero volume', 'hidden']) {
  test('no automatic rebuild during ' + cause, async () => {
    const { Sound, Settings, contexts, gesture, visibility, nextContext, advance } = browser();
    Object.assign(nextContext, { currentTime: 0.25, frozen: true });
    await gesture('touchend');
    await advance(3000);
    if (cause === 'hidden') await visibility(true);
    else if (cause === 'mute') Settings.set('sound', false);
    else Settings.set('volume', 0);
    await advance(3000);
    await gesture('touchend');
    assert.equal(contexts(), 1);
    assert.equal(Sound.ctx(), null);
    assert.equal(Sound.status(), cause === 'hidden' ? 'hidden' : 'muted');
    assert.equal(Sound.retry(), false);
  });
}

async function pendingRetry() {
  const page = browser();
  await page.gesture('touchend');
  page.nextContext.resumeMode = 'pending';
  await page.gesture('click', () => assert.ok(page.Sound.retry()));
  assert.equal(page.latest().state, 'suspended');
  assert.equal(page.notes(), 0);
  return page;
}

for (const delay of [700, 1500]) {
  test('manual retry preserves its preview through a ' + delay + ' ms startup', async () => {
    const { advance, latest, notes } = await pendingRetry();
    await advance(delay);
    latest().restore();
    await settle();
    assert.ok(notes() > 0);
    const count = notes();
    latest().emit('statechange');
    assert.equal(notes(), count, 'only one preview per retry');
  });
}

for (const cause of ['mute', 'hidden', 'closed']) {
  test('a delayed preview is discarded after ' + cause, async () => {
    const { Settings, gesture, visibility, advance, latest, notes } = await pendingRetry();
    const old = latest();
    await advance(100);
    if (cause === 'closed') await old.close();
    else if (cause === 'hidden') await visibility(true);
    else Settings.set('sound', false);
    await advance(600);
    if (cause === 'hidden') await visibility(false);
    if (cause !== 'closed') old.resumeMode = null;
    await gesture('touchend', () => Settings.set('sound', true));
    assert.equal(latest().state, 'running');
    assert.equal(notes(), 0);
  });
}

for (const delay of [450, 550]) {
  test('ordinary feedback still expires at 500 ms: ' + delay + ' ms', async () => {
    const { Sound, gesture, advance, nextContext, latest, notes } = browser();
    nextContext.resumeMode = 'pending';
    await gesture('touchend', () => Sound.play('good'));
    await advance(delay);
    latest().restore();
    await settle();
    assert.equal(notes() > 0, delay < 500);
  });
}
