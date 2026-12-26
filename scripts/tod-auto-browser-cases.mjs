import assert from 'node:assert/strict';

// Isolated touch tests for the two entry points and live policy editor.
function city() {
  const {ui,game:g,Metro:M}=CM;
  CM.Tutorial.detach();
  ui.closeScreen(); ui.closePanel(true);
  g.setSpeed(0);
  g.econ.funds=1000000;
  const type='underground', xs=[11.5,16.5,21.5];
  let y=6.5;
  while (y<g.city.H-4 && !xs.every(x=>M.checkSite(g.city,x,y,type).ok)) y++;
  const edit=g.edit(n=>{
    const l=M.newLine(n,'东城线');
    const ids=xs.map(x=>M.addStation(n,x,y,{type,size:'M'},g.city));
    for(let i=1;i<ids.length;i++) M.addSegment(n,l,ids[i-1],ids[i],[],type);
    return {ids};
  });
  if (edit.error || !g.confirmDraft().ok) throw Error('Test line failed');
  g.model.solveNow(1);
  g.econ.funds=100000;
  g.econ.bonds.push({id:'test',kind:'local',amount:10000,rate:0.01,term:3,paidYears:2,ym0:g.ym()-35,issued:[1997,2]});
  ui.clearToasts(); ui.clearCelebrations();
}

export async function checkTodAuto({evaluate:E,send,until,screenshot}) {
  const run=(fn,...args)=>E('('+fn+')(...'+JSON.stringify(args)+')');
  const tap=async selector=>{
    await until('!!document.querySelector('+JSON.stringify(selector)+')');
    await run(sel=>document.querySelector(sel).scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'}),selector);
    await until('('+function(sel){
      const b=document.querySelector(sel), r=b?.getBoundingClientRect();
      return b && !b.disabled && b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
    }+')('+JSON.stringify(selector)+')',5000);
    assert.ok(await E("!CM.Settings.get('sound') && !CM.Sound.enabled && CM.Sound.ctx() === null && !CM.Settings.get('autosave')"));
    const p=await run(selector=>{
      const b=document.querySelector(selector);
      if (b.disabled) throw Error('Disabled '+selector);
      const r=b.getBoundingClientRect(), x=r.x+r.width/2, y=r.y+r.height/2;
      if (!b.contains(document.elementFromPoint(x,y))) throw Error('Covered '+selector+' by '+document.elementFromPoint(x,y)?.className);
      return {x,y,id:0};
    },selector);
    await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[p]});
    await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  };
  const field=async (key,value)=>{
    const selector='[data-ta="'+key+'"]';
    await tap(selector);
    await run(sel=>{
      const el=document.querySelector(sel);
      if(el!==document.activeElement) throw Error('Focus '+sel);
      el.select();
    },selector);
    await send('Input.insertText',{text:String(value)});
    assert.equal(await run(sel=>document.querySelector(sel).value,selector),String(value));
  };
  await E("CM.Settings.set('sound',false);CM.Settings.set('autosave',false);CM.Settings.set('mapView','2d');CM.ui.doAutosave=async()=>({ok:true});true");
  for(const [width,height] of [[1024,768],[820,1180]]) {
    await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:true});
    await run(()=>{
      if(CM.game) CM.endGame();
      CM.newGame({map:'tutorial',mode:'challenge',tutorial:true,seed:20000101});
    });
    await until('CM.game && !CM.isLoading() && !CM.game.pending && CM.game.model.trafficReady()',120000);
    await run(city);
    await until('!CM.game.model.dailyStale && CM.game.model.trafficReady() && CM.game.model.settled');
    await run(wide=>{
      const g=CM.game, sd=g.model.stDaily;
      sd.inn.set([10000,20000,40000]); sd.out.fill(0); sd.xfer.fill(0);
      if(wide) CM.ui.openPage('finance','ov',{root:true});
      else CM.ui.openOpsApp('finance');
    },width>height);
    await tap(width>height?'.tod-auto-link':'[data-fin-tab="auto"]');
    await until('!!document.querySelector(".ta-apply")');
    assert.deepEqual(await E('Array.from(document.querySelectorAll(".ta-form input"),i=>i.valueAsNumber)'),[6,6,6,1]);
    await field('level-1',4.5);
    await run(()=>CM.ui.opsApp.refresh());
    assert.equal(await E('document.querySelector(".ta-form input").valueAsNumber'),4.5);
    await tap('.ta-reset');
    await tap('.ta-debt button');
    assert.equal(await E('document.querySelector(".ta-reserve input").valueAsNumber'),1.01);
    await field('reserve',-1);
    assert.ok(await E('document.querySelector(".ta-apply").disabled'));
    await field('reserve',10);
    assert.ok(await E('document.querySelector(".ta-result").textContent.includes("暂缓")'));
    await field('reserve',2.5);
    await field('level-3',0);
    assert.ok(await E('document.querySelector(".ta-result").textContent.includes("3 站")'));
    assert.equal(await E('CM.game.econ.funds'),100000);
    assert.ok(await E('Array.from(document.querySelectorAll(".tod-auto,.ta-form,.ta-result")).every(el=>el.scrollWidth<=el.clientWidth+1)'));
    await screenshot('tod-auto-'+width);
    await tap('.ta-apply');
    await until('CM.game.econ.todAuto.enabled===true');
    assert.deepEqual(await E('CM.game.econ.todAuto'),{enabled:true,years:[6,6,0],reserve:25000});
    assert.equal(await E('CM.game.econ.funds'),100000);
    await run(()=>{ CM.TOD.runAuto(CM.game); CM.ui.opsApp.refresh(); CM.ui.clearToasts(); });
    assert.deepEqual(await E('Object.values(CM.game.net.stations).map(s=>s.tod)'),[1,2,2]);
    assert.ok(await E('document.querySelector(".ta-report").textContent.includes("3 站")'));
    await tap('.ta-secondary');
    await until('!CM.game.econ.todAuto.enabled');
    await tap('[data-fin-tab="stations"]');
    await tap('[data-fin-tab="auto"]');
    assert.deepEqual(await E('Array.from(document.querySelectorAll(".ta-form input"),i=>i.valueAsNumber)'),[6,6,0,2.5]);
    await run(()=>CM.ui.opsApp.close(null,true));
    console.log('PASS auto investment editor, preview, reserve and disable · '+width+'x'+height);
  }
}
