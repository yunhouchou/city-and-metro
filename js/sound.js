'use strict';
// 界面、施工和经营反馈共用 D 大调五声音阶。列车和城市另走两条总线，持续声部由 soundscape.js 管理。
(function (CM) {
  const S = CM.Settings;
  const pref = { enabled: S ? S.get('sound') : true, volume: S ? S.get('volume') : 0.6, trainVol: S ? S.get('trainVol') : 0.7, ambVol: S ? S.get('ambVol') : 0.6 };
  let ac, master, noiseBuf, ambFilter;
  const buses = {}, active = new Set(), last = Object.create(null);
  let clickTimer, lastAction = -Infinity, lastReward = -Infinity;
  let activated = false, away = false, pending = null, previousSession = null;
  const RECOVERY_MS = 2000;
  let clock = null;
  const nav = window.navigator || {};
  // iPad 的「桌面网站」模式会使用 Mac 的设备标识。
  const appleTouch = /iPad|iPhone|iPod/.test(nav.userAgent) ||
    (nav.maxTouchPoints > 1 && /Mac/.test(nav.platform || nav.userAgent));
  const audible = () => pref.enabled && pref.volume > 0 && !document.hidden && !away;

  function mediaSession(on) {
    // 只在苹果触屏设备上使用媒体音量。静音或离开游戏时交还会话。
    if (!appleTouch) return;
    try {
      const session = nav.audioSession;
      if (!session) return;
      if (on && ['auto', 'ambient'].includes(session.type)) {
        const previous = session.type;
        session.type = 'playback';
        if (previousSession === null) previousSession = previous;
      } else if (!on && previousSession !== null) {
        if (session.type === 'playback') session.type = previousSession;
        previousSession = null;
      }
    } catch (_) { /* 旧版 Safari 或内嵌浏览器仍可使用 Web Audio。 */ }
  }

  // Safari 的 state 可能仍为 running。只计算前台且开声时，音频时钟连续停住的时间。
  // 沿用帧循环、用户手势和设置页的采样，不在后台轮询或创建音频上下文。
  function stalled() {
    const t = ac.currentTime, now = performance.now();
    if (!clock) clock = { time: t, at: now, moved: false };
    if (t !== clock.time) {
      clock.time = t;
      clock.at = now;
      clock.moved = true;
    }
    return now - clock.at >= RECOVERY_MS;
  }

  function dispose() {
    silence();
    if (ac) {
      ac.onstatechange = null;
      if (ac.state !== 'closed') ac.close().catch(function () {});
    }
    ac = master = noiseBuf = ambFilter = null;
    for (const key of Object.keys(buses)) delete buses[key];
    mediaSession(false);
  }

  function flushFeedback() {
    if (!pending || !Sound.ctx()) return;
    const { name, expires } = pending;
    pending = null;
    if (performance.now() < expires) feedback(name);
  }

  function ensure(gesture = false) {
    if (!audible() || !(activated || nav.userActivation?.isActive)) return null;
    activated = true;
    if (ac && ac.state === 'closed') dispose();
    const fresh = !ac;
    if (!ac) {
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        mediaSession(true);
        ac = new AC();
        const ctx = ac;
        ctx.onstatechange = () => {
          if (ctx !== ac || !audible()) return;
          if (ctx.state === 'closed') pending = null;
          else flushFeedback();
        };
        const comp = ac.createDynamicsCompressor();
        comp.threshold.value = -18; comp.knee.value = 14; comp.ratio.value = 3;
        comp.attack.value = 0.006; comp.release.value = 0.21;
        master = ac.createGain(); master.gain.value = pref.volume;
        master.connect(comp); comp.connect(ac.destination);
        ambFilter = ac.createBiquadFilter(); ambFilter.frequency.value = 9500; ambFilter.Q.value = 0.55;
        ambFilter.connect(master);
        for (const name of ['sfx', 'train', 'amb']) {
          const b = buses[name] = ac.createGain();
          // 操作、建设与经营提示提高约 5 dB，仍经过总音量、连建衰减和压缩器。
          b.gain.value = name === 'sfx' ? 1.8 : pref[name + 'Vol'];
          b.connect(name === 'amb' ? ambFilter : master);
        }
        // 轻微的短房间反射，仅用于界面声。两侧不同延迟，连续点击时不拖长尾音。
        for (const side of [-1, 1]) {
          const delay = ac.createDelay(0.1), shade = ac.createBiquadFilter(), send = ac.createGain();
          delay.delayTime.value = side < 0 ? 0.039 : 0.057;
          shade.frequency.value = 1650; send.gain.value = 0.075;
          buses.sfx.connect(delay); delay.connect(shade); shade.connect(send);
          send.connect(panner(master, side * 0.65));
        }
        noiseBuf = ac.createBuffer(1, ac.sampleRate * 4, ac.sampleRate);
        const d = noiseBuf.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      } catch (e) { dispose(); return null; }
    } else if (gesture) mediaSession(true);
    if (!clock) stalled();
    const ctx = ac;
    const paused = ctx.state === 'suspended' || ctx.state === 'interrupted';
    // WebKit 可能一直不兑现先前的 resume()，新手势不能等待旧 Promise。
    if (paused) ctx.resume().then(() => {
      if (ctx === ac) flushFeedback();
    }).catch(function () { /* 下一次手势可重试或重建。 */ });
    if (gesture && (fresh || paused)) {
      // 在同一次触摸回调中启动一帧零值采样。不能推迟到计时器或 await 后。
      try {
        const warmup = ac.createBufferSource();
        warmup.buffer = ac.createBuffer(1, 1, ac.sampleRate);
        warmup.connect(ac.destination);
        warmup.onended = () => warmup.disconnect();
        warmup.start(0);
      } catch (_) { /* resume 仍然有效 */ }
    }
    return ac;
  }

  function panner(dest, pan) {
    if (!pan || !ac.createStereoPanner) return dest;
    const p = ac.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan)); p.connect(dest);
    return p;
  }

  // 0 = D4，负级数用于低音。每一类操作独立沿旋律走，避免连续操作同音重复。
  const scale = [0, 2, 4, 7, 9];
  function hz(n) { return 293.665 * Math.pow(2, Math.floor(n / 5) + scale[(n % 5 + 5) % 5] / 12); }
  const indices = Object.create(null);
  function next(key, notes) {
    const i = indices[key] || 0;
    indices[key] = (i + 1) % notes.length;
    return notes[i];
  }
  // 起音（秒），泛音的倍频、相对强度和衰减时长。高频先退，保留圆润的基音。
  const voices = {
    felt:  [0.009, [2, 0.23, 0.58], [3, 0.06, 0.28]],
    wood:  [0.003, [2.76, 0.24, 0.36], [4.1, 0.07, 0.22]],
    tine:  [0.006, [2.01, 0.21, 0.68], [3.98, 0.09, 0.37]],
    bell:  [0.007, [2.71, 0.16, 0.51], [4.07, 0.08, 0.29]],
    pluck: [0.004, [2, 0.32, 0.45], [3, 0.18, 0.32]],
    round: [0.014, [1.5, 0.11, 0.63], [2, 0.08, 0.55]],
    pad:   [0.075, [1.003, 0.35, 0.95], [2, 0.12, 0.68]],
  };

  // 一次反馈下的所有声源一起淡出，最后一个结束时只释放一次并通知动态声部。
  class Phrase {
    constructor(bus, pan, onEnded) {
      this.bus = bus; this.onEnded = onEnded;
      this.start = ac.currentTime + 0.005;
      this.sources = new Set();
      this.out = ac.createGain();
      this.dest = panner(buses[bus], pan);
      this.out.connect(this.dest);
      active.add(this);
    }
    finish() {
      if (!active.delete(this)) return;
      this.out.disconnect();
      if (this.dest !== buses[this.bus]) this.dest.disconnect();
      if (this.onEnded) this.onEnded();
    }
    stop(now) {
      if (!active.has(this) || (this.stopping && !now)) return;
      this.stopping = true;
      const t = ac.currentTime, end = t + (now ? 0 : 0.032);
      this.out.gain.setValueAtTime(this.out.gain.value, t);
      this.out.gain.linearRampToValueAtTime(0, end);
      for (const src of this.sources) src.stop(end);
      if (now) this.finish();
    }
    // 旋律用指数衰减，气流、制动和远处交通用较长的渐弱。
    emit(src, filter, at, dur, level, attack, pan) {
      const t = this.start + at, env = ac.createGain(), dest = panner(this.out, pan);
      const peak = t + Math.min(attack, dur * 0.55);
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(level, peak);
      if (filter || attack >= 0.055) env.gain.linearRampToValueAtTime(level * 0.3, peak + (t + dur - peak) * 0.62);
      env.gain.exponentialRampToValueAtTime(level * 0.004, t + dur);
      env.gain.linearRampToValueAtTime(0, t + dur + 0.004);
      if (filter) src.connect(filter);
      (filter || src).connect(env); env.connect(dest);
      this.sources.add(src);
      src.onended = () => {
        src.disconnect(); env.disconnect();
        if (filter) filter.disconnect();
        if (dest !== this.out) dest.disconnect();
        this.sources.delete(src);
        if (!this.sources.size) this.finish();
      };
      if (filter) src.start(t, Math.random() * noiseBuf.duration);
      else src.start(t);
      src.stop(t + dur + 0.006);
    }
    tone(f, at, dur, level, attack, end, pan) {
      const o = ac.createOscillator();
      o.frequency.setValueAtTime(f, this.start + at);
      if (end) o.frequency.exponentialRampToValueAtTime(end, this.start + at + dur * 0.78);
      this.emit(o, null, at, dur, level, attack, pan);
    }
    air(f, end, at, dur, level, attack, pan) {
      const src = ac.createBufferSource(), fl = ac.createBiquadFilter();
      src.buffer = noiseBuf; src.loop = true;
      fl.type = 'bandpass'; fl.Q.value = 0.9;
      fl.frequency.setValueAtTime(f, this.start + at);
      fl.frequency.exponentialRampToValueAtTime(end, this.start + at + dur);
      this.emit(src, fl, at, dur, level, attack, pan);
    }
    note(voice, step, at, dur, level, pan) {
      const v = voices[voice], f = hz(step), amp = level * Math.min(1, Math.sqrt(440 / f));
      this.tone(f, at, dur, amp, v[0], null, pan);
      for (let i = 1; i < v.length; i++) {
        const [ratio, gain, length] = v[i];
        if (ratio * f < 3600) this.tone(f * ratio, at, dur * length, amp * gain, v[0], null, pan);
      }
    }
    line(voice, notes, gap, dur, level, at = 0) {
      notes.forEach((n, i) => this.note(voice, n, at + i * gap, dur, level * (i === notes.length - 1 ? 1 : 0.85)));
    }
  }

  // 音色、相对音级、音间距、尾长、力度。常用按钮轻短，互逆操作使用相反的音程方向。
  const patterns = {
    click: ['wood', [1], 0, 0.095, 0.042],
    tap: ['pluck', [0], 0, 0.13, 0.049],
    tab: ['felt', [0, 2], 0.045, 0.17, 0.047],
    soft: ['felt', [2], 0, 0.15, 0.032],
    open: ['felt', [-2, 1], 0.065, 0.29, 0.057],
    close: ['felt', [1, -2], 0.058, 0.22, 0.046],
    toggle: ['wood', [0, 3], 0.036, 0.155, 0.05],
    appOpen: ['tine', [-2, 0, 3], 0.068, 0.33, 0.053],
    appClose: ['tine', [3, 0, -2], 0.058, 0.225, 0.046],
    socialOpen: ['round', [0, 2, 5], 0.056, 0.29, 0.061],
    socialClose: ['round', [4, 2, 0], 0.047, 0.24, 0.05],
    like: ['round', [3, 5], 0.058, 0.24, 0.065],
    repost: ['pluck', [2, 0, 3], 0.05, 0.26, 0.047],
    follow: ['tine', [1, 3, 6], 0.08, 0.34, 0.053],
    tool: ['wood', [-2, 0], 0.038, 0.18, 0.059],
    undo: ['pluck', [2, -1], 0.058, 0.21, 0.059],
    redo: ['pluck', [-1, 2], 0.058, 0.21, 0.059],
    trainBuy: ['felt', [-5, -2, 0, 3], 0.071, 0.38, 0.065],
    trainMove: ['wood', [-2, 0, 1], 0.093, 0.21, 0.058],
    trainSell: ['tine', [3, 1, -2], 0.08, 0.31, 0.052],
    speedUp: ['round', [-3, -1, 2], 0.072, 0.28, 0.059],
    speedDown: ['round', [2, -1, -3], 0.072, 0.28, 0.059],
    service: ['tine', [0, 3, 5], 0.092, 0.43, 0.058],
    serviceDel: ['tine', [5, 3, 0], 0.076, 0.31, 0.048],
    develop: ['pluck', [-3, 0, 2, 4], 0.09, 0.45, 0.054],
    decor: ['bell', [0, 3, 5], 0.064, 0.42, 0.043],
    contract: ['felt', [-3, -1, 2, 5], 0.075, 0.39, 0.065],
    coin: ['bell', [3, 6], 0.064, 0.34, 0.045],
    opsAlert: ['wood', [1, 1, -2], 0.14, 0.36, 0.075],
    opsFix: ['pluck', [-2, 1, 3], 0.088, 0.32, 0.063],
    good: ['felt', [0, 3], 0.075, 0.34, 0.058],
    error: ['wood', [0, -3], 0.105, 0.34, 0.092],
    warn: ['pluck', [2, 1], 0.108, 0.31, 0.074],
    notify: ['tine', [2], 0, 0.4, 0.048],
    chime: ['tine', [-2, 2, 3], 0.113, 0.59, 0.057],
    unlock: ['bell', [0, 2, 3, 5], 0.095, 0.55, 0.053],
    fanfare: ['pluck', [-2, 0, 3, 2, 5], 0.12, 0.64, 0.069],
    celebrate: ['tine', [0, 3, 5, 7, 6, 5], 0.124, 0.68, 0.06],
    fail: ['felt', [2, 0, -1, -3, -6], 0.235, 1.1, 0.075],
    month: ['felt', [0], 0, 0.27, 0.024],
    pause: ['round', [1, -2], 0.062, 0.22, 0.06],
    play: ['round', [-2, 1], 0.06, 0.25, 0.06],
  };
  const rewards = new Set(['unlock', 'fanfare', 'celebrate']);
  const generic = new Set(['good', 'notify', 'warn']);
  const SFX = {
    swoosh(p) { p.air(420, 1650, 0, 0.26, 0.12, 0.054); p.note('round', next('view', [-2, 0, 1, 0]), 0.04, 0.29, 0.042); },
    whoosh(p) { p.air(210, 1450, 0, 0.6, 0.13, 0.17); p.line('felt', [-5, -2, 1, 3], 0.102, 0.38, 0.047); },
    discard(p) { p.air(1350, 210, 0, 0.28, 0.12, 0.028); p.line('wood', [0, -2, -5], 0.052, 0.2, 0.057); },
    demolish(p) { p.air(950, 135, 0, 0.42, 0.18, 0.022); p.tone(156, 0, 0.32, 0.09, 0.008, 66); p.note('wood', -3, 0.089, 0.26, 0.052); },
  };
  for (const [key, [voice, notes, gap, dur, level]] of Object.entries(patterns)) {
    SFX[key] = function (p) {
      const shift = rewards.has(key) || key === 'fail' ? 0 : next(key, [0, 1, 0, 2, 1, -1]);
      p.line(voice, notes.map(n => n + shift), gap, dur, level);
      if (rewards.has(key) || key === 'fail') {
        const root = key === 'fail' ? -6 : -5;
        p.note('pad', root, 0.01, 1.35, 0.029);
        p.note('pad', root + 3, 0.16, 1.18, 0.022);
      }
    };
  }

  // 站点与轨道各走一条旋律。地铁用低音木槌，电车用铜铃，轻轨用拨弦，胶轮用柔和的电子音。
  for (const [suffix, voice, base, finish] of [
    ['', 'wood', -2, [-5, -2, 0, 2, 5]], ['_tram', 'bell', 1, [0, 3, 2, 5]],
    ['_lrv', 'pluck', -1, [-3, 0, 2, 4, 5]], ['_apm', 'round', 0, [-2, 1, 3, 6]],
  ]) {
    SFX['place' + suffix] = function (p) {
      const n = base + next('place', [0, 1, 2, 4, 3, 1, 3, 2]);
      p.tone(155, 0, 0.185, 0.062, 0.005, 92);
      p.note(voice, n, 0.018, 0.37, 0.08);
      p.note('felt', n + 3, 0.046, 0.27, 0.026);
    };
    SFX['lay' + suffix] = function (p) {
      const n = base + next('lay', [0, 2, 1, 3, 4, 2, 3, 1]);
      p.air(780, 320, 0, 0.14, 0.084, 0.007);
      p.note(voice, n, 0, 0.2, 0.056);
      p.note(voice, n + 2, 0.066, 0.235, 0.043);
    };
    SFX['build' + suffix] = function (p) {
      p.note('pad', -5, 0, 1.1, 0.037);
      p.line(voice, finish, 0.104, 0.56, 0.067);
      p.note('tine', 3, 0.42, 0.72, 0.04);
    };
  }

  // 车门为一对呼应的下行 / 上行两音，制动与起步用阀门气流和电机滑音让出旋律空间。
  const CUE = {
    doorOpen(p) {
      const n = next('doorOpen', [5, 4, 5, 6]);
      p.air(1600, 530, 0, 0.31, 0.083, 0.044);
      p.line('tine', [n, n - 2], 0.113, 0.33, 0.059, 0.026);
    },
    doorClose(p) {
      const n = next('doorClose', [2, 1, 2, 3]);
      p.line('felt', [n, n + 3], 0.089, 0.285, 0.07);
      p.air(850, 265, 0.132, 0.155, 0.105, 0.015);
    },
    brake(p) { p.air(1850, 340, 0, 0.47, 0.11, 0.061); p.tone(386, 0, 0.24, 0.021, 0.038, 212); },
    depart(p) { p.air(235, 890, 0, 0.77, 0.088, 0.14); p.tone(92, 0.028, 0.76, 0.027, 0.18, 220); },
    bird(p) {
      const f = hz(next('bird', [6, 8, 5, 7])) * 2;
      p.tone(f, 0, 0.155, 0.013, 0.038, f * 1.38);
      p.tone(f * 1.27, 0.165, 0.19, 0.011, 0.046, f * 0.86);
      if (Math.random() < 0.4) p.tone(f, 0.43, 0.135, 0.01, 0.031, f * 1.18);
    },
    insect(p) {
      const f = 2290 + 320 * Math.random();
      for (let i = 0; i < 3; i++) p.tone(f, i * 0.083, 0.069, 0.0045, 0.021, f * 1.04);
    },
    horn(p) {
      const f = next('horn', [350, 294, 330]);
      p.tone(f, 0, 0.26, 0.021, 0.07, f * 0.96); p.tone(f * 1.24, 0.012, 0.23, 0.013, 0.056);
    },
    ship(p) { p.tone(98, 0, 2.35, 0.046, 0.33, 96); p.tone(147, 0.07, 1.98, 0.025, 0.36, 144); },
    bikeBell(p) { p.line('bell', [8, 9], 0.085, 0.48, 0.027); },
    jetPass(p) { p.air(260, 90, 0, 5.4, 0.29, 2.1); p.air(1850, 510, 0.26, 4.7, 0.077, 1.48); p.tone(275, 0.1, 4, 0.013, 1.78, 135); },
    paChime(p) { p.line('round', [0, 2, 3, 5], 0.21, 0.59, 0.037); },
    stationChime(p) { p.line('tine', [3, 5, 2, 0], 0.168, 0.58, 0.042); },
    trainHorn(p) { p.tone(220, 0, 1.13, 0.031, 0.104, 207); p.tone(329, 0.035, 0.95, 0.022, 0.128, 309); },
    templeBell(p) { p.note('bell', -5, 0, 3.7, 0.049); p.tone(148, 0.08, 2.89, 0.018, 0.13); },
    churchBell(p) { p.line('bell', [-2, 0, -2], 0.76, 2.24, 0.039); },
    dog(p) {
      for (const at of [0, 0.265]) {
        p.air(720, 380, at, 0.22, 0.105, 0.024);
        p.tone(385 - at * 150, at, 0.196, 0.023, 0.047, 166);
      }
    },
    shopChime(p) { p.line('bell', [5, 3], 0.18, 0.6, 0.033); },
    carPass(p) { p.air(560, 210, 0, 1.86, 0.18, 0.72); p.air(1360, 540, 0.21, 1.34, 0.061, 0.49); },
    scooter(p) { p.air(490, 285, 0, 1.53, 0.13, 0.64); p.tone(247, 0, 1.39, 0.019, 0.56, 147); p.tone(488, 0.04, 1.13, 0.009, 0.5, 294); },
    clank(p) { p.air(1480, 360, 0, 0.23, 0.118, 0.008); p.note('bell', -1, 0, 0.63, 0.032); p.note('wood', -4, 0.12, 0.23, 0.044); },
    reverseBeep(p) { for (const at of [0, 0.48]) p.tone(659, at, 0.236, 0.019, 0.066); },
  };

  function playPhrase(fn, bus, pan, onEnded, gain = 1) {
    const p = new Phrase(bus, pan, onEnded);
    p.out.gain.value = gain;
    try { fn(p); } catch (e) { p.onEnded = null; p.stop(true); return null; }
    return p;
  }

  function silence() {
    clearTimeout(clickTimer);
    clock = null;
    pending = null;
    for (const p of active) {
      if (ac.state === 'closed') p.finish();
      else p.stop(true);
    }
  }
  function unlock(event) {
    if (event.isTrusted === false || event.repeat || document.hidden || away) return;
    if (event.type === 'pointerdown' && event.pointerType !== 'mouse') return;
    activated = true;
    // 试听按钮的 click 会主动重建，捕获阶段不要重复创建。
    if (!audible() || event.target?.closest?.('[data-audio-retry]')) return;
    if (appleTouch && ac && stalled()) dispose();
    if (appleTouch || !ac || ac.state !== 'running') ensure(true);
  }
  for (const type of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) {
    window.addEventListener(type, unlock, { capture: true, passive: true });
  }
  function pauseAudio() {
    silence();
    const ctx = ac;
    if (ctx && ctx.state !== 'closed') ctx.suspend().then(() => {
      // 快速切回游戏或重新开声时，异步挂起可能比前台事件更晚完成。
      if (ctx === ac && audible() && ctx.state === 'suspended') foreground();
    }).catch(function () {});
    mediaSession(false);
  }
  function foreground() {
    if (!ac || !audible()) return;
    mediaSession(true);
    ensure();
  }
  document.addEventListener('visibilitychange', () => document.hidden ? pauseAudio() : foreground());
  window.addEventListener('pagehide', () => { away = true; pauseAudio(); });
  window.addEventListener('pageshow', () => { away = false; foreground(); });

  function feedback(name, preview = false) {
    if (!Sound.ctx()) {
      const now = performance.now();
      if (audible() && ac && (preview || !pending?.preview || now >= pending.expires)) {
        pending = { name, preview, expires: now + (preview ? RECOVERY_MS : 500) };
      }
      return;
    }
    const now = performance.now();
    if (now - last[name] < 52) return;
    if (name === 'click' && now - lastAction < 50) return;
    if (generic.has(name) && now - lastAction < 160) return;
    if (rewards.has(name)) {
      if (now - lastReward < 420) return;
      lastReward = now;
    }
    // 快速连建时保留每次落点，压低叠加的尾音。提示框不再叠一遍通用确认音。
    const playing = Array.from(active).filter(p => p.bus === 'sfx' && !p.stopping);
    if (playing.length >= 6) playing[0].stop();
    const gain = 1 / Math.sqrt(1 + playing.length * 0.44);
    if (name !== 'click' && !generic.has(name)) lastAction = now;
    last[name] = now;
    playPhrase(SFX[name], 'sfx', 0, null, gain);
  }

  function smooth(node, value) {
    if (node) node.gain.setTargetAtTime(value, ac.currentTime, 0.016);
  }
  const Sound = {
    get enabled() { return pref.enabled; },
    get volume() { return pref.volume; },
    play: function (name) {
      if (!audible() || !Object.prototype.hasOwnProperty.call(SFX, name)) return;
      if (!ac && !(nav.userActivation?.isActive && ensure(true))) return;
      // 文档在捕获阶段先收到普通点击，给具体操作优先权。
      clearTimeout(clickTimer);
      if (name === 'click') clickTimer = setTimeout(() => feedback(name), 18);
      else feedback(name);
    },
    // 某些 iPad 从后台切回后仍报告 running，但音频时钟已经停止。
    retry: function () {
      if (!audible()) return false;
      dispose();
      activated = true;
      if (!ensure(true)) return false;
      lastAction = last.good = -Infinity;
      feedback('good', true);
      return true;
    },
    ctx: function () {
      if (!audible() || !ac || ac.state !== 'running') return null;
      return appleTouch && stalled() ? null : ac;
    },
    status: function () {
      if (!pref.enabled || !pref.volume) return 'muted';
      if (document.hidden || away) return 'hidden';
      if (!ac) return activated ? 'unavailable' : 'idle';
      if (ac.state === 'closed') return 'closed';
      if (stalled()) return ac.state === 'running' ? 'stalled' : ac.state;
      return ac.state === 'running' && clock.moved ? 'running' : 'starting';
    },
    bus: function (name) { return buses[name] || buses.sfx; },
    noiseBuffer: function () { return noiseBuf; },
    cue: function (name, bus, pan, onEnded) {
      if (!Sound.ctx() || !Object.prototype.hasOwnProperty.call(CUE, name) || !pref[bus + 'Vol']) return false;
      return !!playPhrase(CUE[name], bus, pan, onEnded);
    },
    stopCues: function (immediate, bus) {
      for (const p of active) if (p.bus !== 'sfx' && (!bus || p.bus === bus)) p.stop(immediate);
    },
    setAmbFilter: function (hz) { if (ambFilter) ambFilter.frequency.setTargetAtTime(hz, ac.currentTime, 0.2); },
    setEnabled: function (on) {
      if (pref.enabled === !!on) return;
      pref.enabled = !!on;
      if (on) ensure(true); else pauseAudio();
      smooth(master, on ? pref.volume : 0);
    },
    setVolume: function (v) {
      const muted = !pref.volume;
      pref.volume = Math.max(0, Math.min(1, v));
      if (!pref.volume) pauseAudio();
      else if (muted) ensure(true);
      if (pref.enabled) smooth(master, pref.volume);
    },
    setTrainVolume: function (v) { pref.trainVol = Math.max(0, Math.min(1, v)); smooth(buses.train, pref.trainVol); },
    setAmbVolume: function (v) { pref.ambVol = Math.max(0, Math.min(1, v)); smooth(buses.amb, pref.ambVol); },
  };
  CM.Sound = Sound;
})(window.CM);
