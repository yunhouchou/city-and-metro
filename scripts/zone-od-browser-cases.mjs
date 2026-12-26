import assert from 'node:assert/strict';

// CM_ZONE_OD_ONLY=1, optional CM_ZONE_OD_CITY=bj and CM_MOBILE_OUTPUT=<directory>.
// Pick on the actual canvas, including in perspective, without making any OD queries.
function visibleOrigin() {
  const {game:g, R, ui} = CM, m = g.model;
  const trips = m.resultsFor(m.dayType).per[m.weights(g.clock.minute).p0].zTrips;
  let best = null, score = 0;
  for (let z = 0; z < m.Z; z++) {
    if (z === ui.zoneOD?.z || !(trips[z] > score)) continue;
    const p = R.P(m.zCx[z], m.zCy[z], 0), x = Math.round(p.x), y = Math.round(p.y);
    if (x < 15 || y < 15 || x > R.w-15 || y > R.h-15 || document.elementFromPoint(x,y) !== R.cv) continue;
    const w = R.unproject(x,y,0), c = g.city.cellAt(w.x,w.y);
    if (c < 0 || g.city.zoneOf(c) !== z) continue;
    best = {z,x,y};
    score = trips[z];
  }
  if (!best) throw Error('No unobstructed origin with trips');
  return best;
}

function installProbe() {
  CM.Settings.set('sound', false);
  CM.Settings.set('autosave', false);
  // New-game initialization also invokes doAutosave directly.
  CM.ui.doAutosave = async () => ({ok:true});
  const probe = window.odProbe = {queries:0, global:0, local:0};
  const api = CM.ZoneOD, {drawDesire, drawZoneOD} = CM.R;
  if (!api?.query || !drawZoneOD) throw Error('Zone OD code was not loaded');
  CM.ZoneOD = {...api, query(...args) {
    probe.queries++;
    return api.query(...args);
  }};
  CM.R.drawDesire = function(...args) {
    probe.global++;
    return drawDesire.apply(this,args);
  };
  CM.R.drawZoneOD = function(ctx, data) {
    probe.local++;
    probe.z = data.z;
    probe.mode = data.mode;
    return drawZoneOD.call(this,ctx,data);
  };
}

// Force UI refreshes on either side of a time-period boundary while paused.
function periodRefreshes() {
  const {clock,model} = CM.game, minute = clock.minute, count = odProbe.queries;
  const key = CM.ZoneOD.key(model,minute);
  const other = [480,720,1020,1260].find(m => CM.ZoneOD.key(model,m) !== key);
  if (other == null) throw Error('No alternative travel period');
  try {
    clock.minute = other;
    CM.ui.tick(0,true);
    CM.ui.tick(0,true);
  } finally {
    clock.minute = minute;
    CM.ui.tick(0,true);
  }
  return odProbe.queries - count;
}

export async function checkZoneOD({evaluate:E, send, until, delay, screenshot}) {
  const run = (fn, ...args) => E('('+fn+')(...'+JSON.stringify(args)+')');
  const silent = async () => assert.ok(await E("!CM.Settings.get('autosave') && !CM.Settings.get('sound') && !CM.Sound.enabled && CM.Sound.ctx() === null"));
  await run(installProbe);
  await silent();
  const tap = async ({x,y}) => {
    await silent();
    await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:0}]});
    await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  };
  const press = async selector => {
    await tap(await run(sel => {
      const el = document.querySelector('#rightPanel '+sel);
      if (!el || el.disabled) throw Error('Missing or disabled '+sel);
      el.scrollIntoView({block:'nearest',behavior:'instant'});
      const r = el.getBoundingClientRect(), x = r.x+r.width/2, y = r.y+r.height/2;
      if (!el.contains(document.elementFromPoint(x,y))) throw Error('Covered '+sel);
      return {x,y};
    }, selector));
  };
  const settle = async () => {
    const frame = await E('CM.R.frame');
    await until('CM.R.frame >= '+(frame+3)+' && !CM.R.cam.fly', 30000);
  };
  const active = async (z, mode) => {
    await until('CM.ui.zoneOD?.ready && CM.ui.zoneOD.z === '+z+' && CM.ui.zoneOD.mode === '+JSON.stringify(mode), 10000);
    const before = await E('({...odProbe})');
    await settle();
    const {data, probe, rows, selected, empty, hidden} = await run(() => ({
      data:CM.ui.zoneOD, probe:odProbe, hidden:CM.ui.legendCard.classList.contains('hidden'),
      rows:Array.from(document.querySelectorAll('.zone-od-row'), el=>Number(el.dataset.zone)),
      selected:document.querySelector('.zone-od button[data-mode][aria-pressed=true]')?.dataset.mode,
      empty:!!document.querySelector('.zone-od-empty')
    }));
    assert.ok(hidden && probe.local > before.local && probe.z === z && probe.mode === mode, 'Only draw the selected origin');
    assert.equal(probe.global, before.global, 'City arrows drawn over OD');
    assert.equal(probe.queries, before.queries, 'Recomputed on a render frame');
    assert.equal(selected, mode);
    assert.deepEqual(rows, data.items.map(d=>d.z));
    assert.equal(empty, !rows.length);
    assert.ok(rows.length <= 5 && new Set(rows).size === rows.length && !rows.includes(z));
    assert.ok(data.total >= 0 && (data.total > 0) === !!rows.length);
    for (const [i,d] of data.items.entries()) {
      assert.ok(d.value > 0 && (!i || d.value <= data.items[i-1].value));
      assert.ok(Math.abs(d.share - d.value/data.total) < 1e-6);
    }
    return data;
  };
  const restored = async () => {
    await until("CM.ui.zoneOD === null && CM.ui.layer === 'flow' && CM.R.layer === 'flow' && !CM.ui.legendCard.classList.contains('hidden')",10000);
    const before = await E('({...odProbe})');
    assert.equal(await run(periodRefreshes),0,'OD query after leaving on period change');
    await delay(550);
    await settle();
    const after = await E('({...odProbe})');
    assert.ok(after.global > before.global, 'City arrows did not resume');
    assert.equal(after.local, before.local, 'Zone arrows remained after leaving');
    assert.equal(after.queries, before.queries, 'OD query after leaving');
    await silent();
  };
  for (const map of new Set(['tutorial',process.env.CM_ZONE_OD_CITY].filter(Boolean))) {
    await run(map => {
      if (CM.game) CM.endGame();
      CM.newGame({map, mode:'free', tutorial:map==='tutorial', seed:20000101});
    }, map);
    await until("!!CM.game && !CM.isLoading() && !CM.game.pending && CM.game.model.trafficReady()",240000);
    await run(() => {
      CM.Tutorial.detach();
      CM.game.setSpeed(0);
      CM.ui.closePanel(true);
      CM.ui.closeScreen();
      CM.ui.clearToasts();
      CM.ui.clearCelebrations();
      CM.tools.setTool('select');
      CM.ui.setLayer('flow');
    });
    const views = [['2d',1024,768],['3d',820,1180]];
    if (process.env.CM_ZONE_OD_PHONE) views.push(['2d',390,844]);
    for (const [view,width,height] of views) {
      await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:true});
      await run(v=>CM.Settings.set('mapView',v), view);
      await until('!CM.ui.blocking() && CM.R.w === '+width+' && CM.R.h === '+height+' && CM.R.is3D() === '+(view==='3d'),30000);
      await settle();
      const label = 'zone-od-'+map+'-'+view+'-'+width+'x'+height;
      const count = await E('odProbe.queries'), first = await run(visibleOrigin);
      await tap(first);
      await until("CM.ui.stack.at(-1)?.kind === 'zone' && CM.ui.stack.at(-1).id === "+first.z+" && !!document.querySelector('#rightPanel .zone-od-open')",10000);
      await settle();
      assert.equal(await E('odProbe.queries'),count,'Overview queried OD');
      await press('.zone-od-open');
      const data = await active(first.z,'all');
      assert.ok(data.items.length, 'Expected outbound trips');
      await delay(550);
      await screenshot(label);
      await press('.zone-od-row');
      await until('CM.ui.zoneOD.focusZ === '+data.items[0].z,10000);
      await settle();
      await press('.zone-od-fit');
      await until('CM.ui.zoneOD.focusZ === null',10000);
      await settle();
      assert.equal(await E('odProbe.queries'),count+1,'Extra queries on refresh or focus');
      assert.equal(await run(periodRefreshes),2,'Expected a single refresh per time-period change');
      for (const mode of ['metro','all','car']) {
        await press('.zone-od button[data-mode="'+mode+'"]');
        const result = await active(first.z,mode);
        assert.ok(result.total <= data.total + 1e-6);
      }
      const next = await run(visibleOrigin);
      await tap(next);
      await active(next.z,'car');
      await press('.zone-od-back');
      await restored();
      await press('.zone-od-open');
      await active(next.z,'all');
      await press('.p-head button[data-key="Esc"]');
      await restored();
      assert.ok(await E("CM.ui.right.classList.contains('closed') && !CM.ui.stack.length"));
      console.log('PASS',label,{origin:first.z, destinations:data.items.length, next:next.z});
    }
  }
}
