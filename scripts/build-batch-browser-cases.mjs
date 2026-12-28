import assert from 'node:assert/strict';

// CM_BUILD_BATCH_ONLY=1, optional CM_MOBILE_OUTPUT=<directory>.
// Each orientation starts with a new city and real construction costs.
function setup() {
  CM.Settings.set('sound', false);
  CM.Settings.set('autosave', false);
  CM.Settings.set('mapView', '2d');
  // New-game setup would otherwise save directly even with autosave off.
  CM.ui.doAutosave = async () => ({ok:true});
}

function prepareCity() {
  const {game:g, Metro:M, ui} = CM;
  CM.Tutorial.detach();
  ui.closeScreen();
  ui.closePanel(true);
  ui.clearToasts();
  ui.clearCelebrations();
  g.setSpeed(0);
  if (g.econ.isFree()) throw Error('Expected challenge economy');
  // v3.7 protects balances. Keep this synthetic budget in the real ledger.
  g.econ.income('grant',1000000);
  const rows = [];
  for (let y=6.5; y<g.city.H-4 && rows.length<2; y++) {
    if (rows.some(v => Math.abs(v-y)<4)) continue;
    if ([11.5,16.5,21.5].every(x=>M.checkSite(g.city,x,y,'underground').ok)) rows.push(y);
  }
  if (rows.length!==2) throw Error('No legal test sites');
  CM.R.flyTo(16.5,(rows[0]+rows[1])/2,21,.001);
  const result=g.edit(n=>{
    const line=(y,name)=>{
      const id=M.newLine(n,name);
      const stops=[11.5,16.5,21.5].map(x=>M.addStation(n,x,y,{type:'underground',size:'M'},g.city));
      const tracks=stops.slice(1).map((stop,i)=>{
        const segment=M.addSegment(n,id,stops[i],stop,[],'underground');
        if (segment.error) throw Error(segment.error);
        return segment.id;
      });
      return {id,name,stops,tracks};
    };
    return {original:line(rows[0],'河西线'),task:line(rows[1],'东城线')};
  });
  if (result.error) throw Error(result.error);
  const can=g.canConfirm();
  if (!can.ok) throw Error(can.reason);
  ui.startDraw(result.task.stops[2],result.task.id);
  ui.clearToasts();
  return result;
}

// Price the selected geometry as a separate, ordinary draft. Include the
// trains required for this stage, without changing the live draft or funds.
function quote({id,stops,tracks},count) {
  const g=CM.game, M=CM.Metro, n=M.clone(g.net), full=g.draft.net;
  n.nextId=full.nextId;
  n.lines[id]=M.clone(full.lines[id]);
  for (const sid of stops.slice(0,count+1)) n.stations[sid]=M.clone(full.stations[sid]);
  for (const seg of tracks.slice(0,count)) n.segments[seg]=M.clone(full.segments[seg]);
  const isolated=Object.create(g);
  isolated.draft={net:n,base:M.netBase(g.net),ver:1};
  const ev=isolated.draftEval();
  if (ev.conflicts.length) throw Error('Invalid reference draft');
  return ev.total;
}

function status() {
  const g=CM.game, d=g.draft?.net, ev=g.draftEval();
  if (!CM.Economy.isConsistent(g.econ)) throw Error('Balance and ledger disagree');
  const structure=net=>{
    const bad=CM.Metro.validate(net);
    if (bad) throw Error(bad);
    return {
      lines:Object.values(net.lines).map(l=>l.name).sort(),
      stops:Object.keys(net.stations).sort(),tracks:Object.keys(net.segments).sort()
    };
  };
  return {
    funds:g.econ.funds, live:structure(g.net), plan:d?structure(d):null,
    remaining:ev?.total, removed:ev?.changes.del.length
  };
}

export async function checkBuildBatch({evaluate:E,send,until,screenshot}) {
  const run=(fn,...args)=>E('('+fn+')(...'+JSON.stringify(args)+')');
  const silent=async()=>assert.ok(await E("!CM.Settings.get('autosave') && !CM.Settings.get('sound') && !CM.Sound.enabled && CM.Sound.ctx() === null"));
  const settle=async()=>{
    const frame=await E('CM.R.frame');
    await until('(CM.R.stats.idle || CM.R.frame>='+ (frame+2) +') && !CM.R.cam.fly && !CM.ui.blocking()',30000);
  };
  // Send in order without waiting on the (potentially slow) software renderer between events.
  const touch=pt=>Promise.all([
    send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[pt]}),
    send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
  ]);
  const tap=async selector=>{
    await settle();
    await silent();
    const p=await run(selector=>{
      const b=document.querySelector(selector);
      if (!b || b.disabled) throw Error('Unavailable '+selector);
      b.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
      const r=b.getBoundingClientRect(), x=r.x+r.width/2, y=r.y+r.height/2;
      if (!b.contains(document.elementFromPoint(x,y))) throw Error('Covered '+selector+' at '+x+','+y);
      return {x,y,id:0};
    },selector);
    await touch(p);
  };
  const checkPaid=(before,cost,after)=>{
    assert.ok(cost>0 && Math.abs(before.funds-cost-after.funds)<1e-5,
      'Expected charge '+cost+', paid '+(before.funds-after.funds));
  };
  const commit=async (control,shot,expectedSegments)=>{
    await tap('#draftbar .batch-open');
    await until('CM.ui.topIs(["batch"]) && !CM.ui.right.classList.contains("closed") && CM.ui.right.getBoundingClientRect().right <= innerWidth + 1',10000);
    if (expectedSegments === 3 && await E('innerWidth>innerHeight')) {
      // Exercise the actual map hit-test in landscape, and the same section's list row in portrait.
      await silent();
      const pt=await run(selector=>{
        const {game:g,R}=CM, n=g.draft.net, id=document.querySelector('#rightPanel '+selector).dataset.segment;
        const s=n.segments[id], a=n.stations[s.a], b=n.stations[s.b];
        const {x,y}=R.P((a.x+b.x)/2,(a.y+b.y)/2,R.trackH(s.type));
        if (document.elementFromPoint(x,y)!==R.cv || R.pickSegment(x,y,12)!==id) throw Error('Unreachable segment '+id);
        return {x,y,id:0};
      },control);
      await touch(pt);
    } else await tap('#rightPanel '+control);
    await until('document.querySelector("#rightPanel .batch-confirm")?.disabled===false',10000);
    await settle();
    await screenshot(shot);
    await tap('#rightPanel .batch-confirm');
    await until('Object.keys(CM.game.net.segments).length==='+expectedSegments,10000);
    await run(()=>{CM.ui.clearToasts(); CM.ui.clearCelebrations();});
    console.log('PASS',shot,'selection applied');
    return run(status);
  };
  await run(setup);
  await silent();
  for (const [width,height] of [[1024,768],[820,1180]]) {
    const label='build-batch-'+width+'x'+height;
    await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:true});
    await run(()=>{
      if (CM.game) CM.endGame();
      CM.newGame({map:'tutorial',mode:'challenge',tutorial:true,seed:20000101});
    });
    await until('!!CM.game && !CM.isLoading() && !CM.game.pending && CM.game.model.trafficReady()',180000);
    const {original,task}=await run(prepareCity);
    const taskCost=await run(quote,task,2);
    // Portrait also exercises the common case where only the urgent line
    // fits today's budget. The batch action must remain available.
    if (height>width) {
      await run(cost=>{
        const e=CM.game.econ;
        e.spend('ops',e.funds-(Math.ceil(cost)+1));
        CM.ui.renderDraftbar();
      },taskCost);
      assert.equal(await E('CM.game.canConfirm().ok'),false);
    }
    const initial=await run(status);
    assert.deepEqual(initial.live.lines,[]);
    assert.deepEqual(initial.plan.lines,[original.name,task.name].sort());
    assert.equal(initial.plan.stops.length,6);
    assert.equal(initial.plan.tracks.length,4);
    await settle();
    await screenshot(label+'-drawing');

    const built=await commit('.batch-line[data-line="'+task.id+'"]',label+'-line',2);
    checkPaid(initial,taskCost,built);
    assert.deepEqual(built.live,{lines:[task.name],stops:[...task.stops].sort(),tracks:[...task.tracks].sort()});
    assert.deepEqual(built.plan,initial.plan);
    assert.equal(built.removed,0);

    if (height>width) await run(()=>{
      CM.game.econ.income('grant',500000);
      CM.ui.renderDraftbar();
    });
    const funded=await run(status);
    const sectionCost=await run(quote,original,1);
    const partial=await commit('.batch-item[data-segment="'+original.tracks[0]+'"]',label+'-segment',3);
    checkPaid(funded,sectionCost,partial);
    assert.deepEqual(partial.live.lines,initial.plan.lines);
    assert.deepEqual(partial.live.stops,[...task.stops,...original.stops.slice(0,2)].sort());
    assert.deepEqual(partial.live.tracks,[...task.tracks,original.tracks[0]].sort());
    assert.deepEqual(partial.plan,initial.plan);
    assert.equal(partial.removed,0);

    await tap('#draftbar [data-act="build.confirm"]');
    await until('!CM.game.draft',10000);
    const done=await run(status);
    checkPaid(partial,partial.remaining,done);
    assert.deepEqual(done.live,initial.plan);
    await silent();
    console.log('PASS',label,'line, single segment, remaining draft, charges and station dependencies');
  }
}
