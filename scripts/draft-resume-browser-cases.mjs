import assert from 'node:assert/strict';

// CM_DRAFT_ONLY=1. Use the runner's temporary profile, real save store and audio block.
function drawLine() {
  const {game:g, Metro:M, ui}=CM;
  const xs=[11.5,16.5,21.5];
  let y=6.5;
  while (y<g.city.H-4 && !xs.every(x=>M.checkSite(g.city,x,y,'underground').ok)) y++;
  if (y>=g.city.H-4) throw Error('No legal test sites');
  const result=g.edit(n=>{
    const id=M.newLine(n,'河西线');
    const stops=xs.map(x=>M.addStation(n,x,y,{type:'underground',size:'M'},g.city));
    for (let i=1;i<stops.length;i++) {
      const seg=M.addSegment(n,id,stops[i-1],stops[i],[],'underground');
      if (seg.error) throw Error(seg.error);
    }
    return {id,last:stops.at(-1)};
  });
  if (result.error) throw Error(result.error);
  // Design the unbuilt end of the line with the author's station editor.
  const design=CM.StationDesign.plan(g.draft.net,result.last,g.city);
  design.platforms[0].width=11;
  design.facilities.find(f=>f.kind==='gate').count++;
  const planned=CM.StationDesign.apply(g,result.last,design);
  if (planned.error || !g.draft.net.stations[result.last].design) throw Error(planned.error||'Expected station design');
  ui.startDraw(result.last,result.id);
  ui.clearToasts();
  return result.id;
}

function snapshot() {
  const g=CM.game;
  const structure=n=>({
    lines:Object.entries(n.lines).map(([id,l])=>[id,l.name]),
    stations:Object.entries(n.stations).map(([id,s])=>[id,s.x,s.y,s.type,s.size,s.design??null]),
    segments:Object.entries(n.segments).map(([id,s])=>[id,s.line,s.a,s.b,s.type,s.pts])
  });
  if (g.draft && !g.canConfirm().ok) throw Error(g.canConfirm().reason);
  return {id:g.id,funds:g.econ.funds,live:structure(g.net),
    draft:g.draft?structure(g.draft.net):null,cost:g.draftEval()?.total??0};
}

export async function checkDraftResume({evaluate:E,send,until,delay,screenshot}) {
  const run=(fn,...args)=>E('('+fn+')(...'+JSON.stringify(args)+')');
  const silent=async()=>assert.ok(await E("!CM.Settings.get('sound') && !CM.Sound.enabled && CM.Sound.ctx()===null"));
  const tap=async selector=>{
    await silent();
    const point=selector=>{
      const b=document.querySelector(selector);
      if (!b || b.disabled) return null;
      b.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
      const r=b.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
      return b.contains(document.elementFromPoint(x,y))?{x,y,id:0}:null;
    };
    await until('('+point+')('+JSON.stringify(selector)+')',10000);
    // The first hittable frame can still be part of the opening animation.
    await delay(350);
    const p=await run(point,selector);
    await Promise.all([
      send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[p]}),
      send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
    ]);
  };
  const ready=async()=>{
    await until('!!CM.game && !CM.isLoading() && !CM.game.pending && CM.game.model.trafficReady()',180000);
    await run(()=>{
      CM.ui.closeScreen();
      CM.ui.closePanel(true);
      CM.ui.clearToasts();
      CM.ui.clearCelebrations();
      CM.game.setSpeed(0);
      window.wasPlaying=true;
    });
    await silent();
  };
  const storedName=id=>run(async id=>{
    // Loading a particular slot must still return its original contents.
    const p=await CM.Save.load(CM.Save.latest().slotId);
    return p.draft?.net.lines[id]?.name;
  },id);
  const resume=async (expected,originalName)=>{
    await send('Page.reload',{ignoreCache:true});
    await delay(200);
    await until('!window.wasPlaying && !!window.CM?.ui && !!document.querySelector(".start-menu")',30000);
    if (originalName) assert.equal(await storedName(line),originalName);
    await tap('.start-menu .start-btn:nth-of-type(2)');
    await ready();
    assert.deepEqual(await run(snapshot),expected);
    if (expected.draft) await until('!!document.querySelector("#draftbar:not(.hidden) .batch-open")',10000);
    else await until('document.querySelector("#draftbar").classList.contains("hidden")',10000);
    // Let restored drafts finish saving and the toolbar finish positioning before the next touch.
    await until('CM.ui.isSaved() && !CM.ui.saving',15000);
    const frame=await E('CM.R.frame');
    await until('(CM.R.stats.idle || CM.R.frame>='+ (frame+2) +') && !CM.ui.blocking()',15000);
  };

  assert.deepEqual(await E('CM.Save.list()'),[],'Expected a fresh test profile');
  await send('Emulation.setDeviceMetricsOverride',{width:1024,height:768,deviceScaleFactor:1,mobile:true});
  await run(()=>{
    CM.Settings.set('sound',false);
    CM.Settings.set('autosave',true);
    CM.Settings.set('mapView','2d');
    CM.newGame({map:'tutorial',mode:'challenge',seed:20000101});
  });
  await ready();
  await until('CM.ui.isSaved() && !CM.ui.saving',15000);
  const initial=await run(snapshot);
  assert.equal(initial.draft,null);
  await E('CM.Tutorial.detach();true');
  await until('CM.R.stats.idle',20000);
  const line=await run(drawLine);
  const plan=await run(snapshot);
  assert.equal(plan.draft.segments.length,2);
  assert.ok(plan.cost>0);
  assert.deepEqual(plan.live,initial.live);
  assert.equal(plan.funds,initial.funds);
  await until('CM.ui.isSaved() && !CM.ui.saving',15000);
  assert.equal(await storedName(line),'河西线');
  await until('CM.game.draft.pred.state==="done" && CM.R.stats.idle',45000);
  assert.equal(await E('CM.ui.hbtns.menu.classList.contains("saving-dot")'),false);
  console.log('PASS draft edit after idle, autosave, traffic prediction and return to idle');

  await tap('#hudTop .actions > button:last-child');
  await tap('.dropdown > .dd-head ~ button:last-child');
  await until('!CM.game && !!document.querySelector(".start-menu")',15000);
  await resume(plan);
  await screenshot('draft-resumed');
  console.log('PASS draft survives return to menu, reload and Continue without construction or charges');

  // A suspended tab may never finish its asynchronous write. The patch is lost on reload.
  const editedName='河西延长线';
  await run((line,name)=>{
    CM.Save.save=()=>new Promise(()=>{});
    const result=CM.game.edit(n=>{n.lines[line].name=name;});
    if (result.error) throw Error(result.error);
  },line,editedName);
  plan.draft.lines.find(([id])=>id===line)[1]=editedName;
  await resume(plan,'河西线');
  console.log('PASS Continue recovers a draft edit even with a stalled full save');

  await run(()=>{CM.Save.save=()=>new Promise(()=>{});});
  await tap('#draftbar .btn.danger');
  await tap('#screen .modal-actions .danger.fill');
  await until('!CM.game.draft',5000);
  await resume(initial,editedName);
  console.log('PASS discarded draft stays discarded after refresh with a stalled full save');

  // Exercise the existing import and load paths with a save predating the optional field.
  const oldId=await run(async()=>{
    const env=CM.Save.envelope(CM.game),payload=JSON.parse(env.body);
    delete payload.draft;
    env.body=JSON.stringify(payload);
    env.checksum=CM.U.fnv(env.body);
    const legacy=await CM.Save.importText(JSON.stringify(env));
    CM.ui.loadSlot(legacy.slotId);
    return legacy.gameId;
  });
  await until('CM.game?.id==='+JSON.stringify(oldId),30000);
  await ready();
  assert.deepEqual(await run(snapshot),{...initial,id:oldId});
  console.log('PASS legacy save without a draft remains playable');

  await run(drawLine);
  const before=await run(snapshot);
  await tap('#draftbar .batch-open');
  await tap('#rightPanel .batch-item[data-segment="'+before.draft.segments[0][0]+'"]');
  await tap('#rightPanel .batch-confirm');
  await until('Object.keys(CM.game.net.segments).length===1 && CM.ui.isSaved() && !CM.ui.saving',15000);
  const partial=await run(snapshot);
  assert.equal(partial.live.stations.length,2);
  assert.deepEqual(partial.draft,before.draft);
  assert.ok(partial.funds<before.funds && partial.cost>0);
  await resume(partial);
  await tap('#draftbar [data-act="build.confirm"]');
  await until('!CM.game.draft',10000);
  const finished=await run(snapshot);
  assert.deepEqual(finished.live,before.draft);
  assert.ok(Math.abs(finished.funds-partial.funds+partial.cost)<1e-5);
  assert.ok(await E('CM.Economy.isConsistent(CM.game.econ)'));
  console.log('PASS staged construction, reload with v3.7 station design, finish and charge only remaining work');
}
