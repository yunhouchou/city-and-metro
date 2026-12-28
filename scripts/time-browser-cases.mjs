import assert from 'node:assert/strict';

// CM_TIME_ONLY=1. The browser runner uses a fresh, silent profile.
export async function checkTime({evaluate:E,send,until,delay,screenshot}) {
  const run=(fn,...args)=>E('('+fn+')(...'+JSON.stringify(args)+')');
  const size=async(width,height)=>{
    await send('Emulation.setDeviceMetricsOverride',{width,height,mobile:width<1500,deviceScaleFactor:1});
    await until('innerWidth==='+width);
    await delay(450);
  };
  async function tap(selector,label) {
    const point=await run((sel,text)=>{
      const b=[...document.querySelectorAll(sel)].find(el=>!text||el.textContent.trim()===text);
      if(!b||b.disabled) throw Error('Missing button '+sel+' '+text);
      const r=b.getBoundingClientRect(), x=r.x+r.width/2, y=r.y+r.height/2;
      if(!b.contains(document.elementFromPoint(x,y)))throw Error('Covered button '+sel+' '+text+' '+[x,y]);
      return {id:0,x,y};
    },selector,label);
    await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
    await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await delay(220);
  }
  const rate=()=>E('CM.game.visualRate()');
  const advance=async (months,expected,click)=>{
    const count=await E('window.jumps.length');
    await click();
    await until('window.jumps.length>'+count,90000);
    assert.deepEqual(await E('window.jumps.at(-1)'),[months,expected,true]);
    if(expected){
      assert.equal(await E('CM.ui.screen.classList.contains("hidden")'),true);
      const minute=await E('CM.game.clock.minute');
      await until('CM.game.clock.minute!=='+minute,5000);
      assert.equal(await rate(),expected);
    }
    console.log('PASS +'+months+' months at '+expected+'×');
  };
  await size(1024,768);
  await run(()=>{
    CM.Settings.set('autosave',false);
    CM.newGame({map:'tutorial',mode:'challenge',seed:20000101});
  });
  await until('!!CM.game && !CM.isLoading() && CM.game.model.trafficReady()',90000);
  await run(()=>{
    const g=CM.game,ui=CM.ui;
    CM.Tutorial.detach(); g.setSpeed(0);
    g.econ.income('grant',1000000);
    ui.closeScreen(); ui.closePanel(true); ui.clearToasts(); ui.clearCelebrations();
    window.jumps=[];
    g.on('jumpDone', r=>window.jumps.push([CM.U.ymIndex(...r.to)-CM.U.ymIndex(...r.from),g.visualRate(),!!r.after&&!r.failed]));
  });
  const fold=kind=>'#hudTop [aria-controls="time-options-'+kind+'"]';
  const expected=['1×','3×','8×','12×','16×','24×'];
  await tap(fold('speed'));
  assert.deepEqual(await E('[...document.querySelectorAll("#time-options-speed .sbtn:not(.peak)")].map(b=>b.textContent)'),expected.slice(2));
  await screenshot('tablet');
  await tap('#time-options-speed button','12×');
  assert.equal(await rate(),12);
  assert.equal(await E('CM.ui.timeOptions.speed.value.textContent'),'12×');
  await advance(1,12,()=>tap('#hudTop [data-act="jumpMonth"]'));
  await tap(fold('speed'));
  assert.equal(await E('document.querySelector("#time-options-speed [aria-checked=true]").textContent'),'12×');
  await tap('#time-options-speed button','16×');
  assert.equal(await rate(),16);
  await tap(fold('jump'));
  await advance(3,16,()=>tap('[data-act="jumpQuarter"]'));
  await screenshot('running');
  await tap('.daypill');
  await until('document.querySelector("#rightPanel .jump-report")?.getBoundingClientRect().right<=innerWidth',5000);
  await tap('#rightPanel .jump-report');
  assert.ok(await E('!!CM.ui.screen.querySelector(".jr")'));
  await run(()=>{CM.ui.closeScreen();CM.ui.closePanel(true);CM.ui.clearToasts();});
  await tap('#hudTop .pz');
  assert.equal(await rate(),0);
  await advance(1,0,()=>tap('#hudTop [data-act="jumpMonth"]'));
  await until('CM.R.stats.idle && !CM.ui._jp',20000);
  const parked=await E('CM.R.stats.counts');
  await delay(800);
  assert.deepEqual(await E('CM.R.stats.counts'),parked);
  console.log('PASS jump card disposed and paused map stopped');
  await tap('#hudTop .pz');
  assert.equal(await rate(),16);
  await run(()=>CM.ui.clearToasts());
  for(const [width,height,current] of [[768,1024,16],[390,844,12]]){
    await size(width,height);
    await tap('#hudTop .map-speed');
    assert.deepEqual(await E('[...document.querySelectorAll("#mapPopup .map-rate")].map(b=>b.textContent)'),expected);
    assert.equal(await E('document.querySelector("#mapPopup .map-rate.on").textContent'),current+'×');
    assert.ok(await E('[...document.querySelectorAll("#mapPopup .map-rate")].every(b=>b.offsetHeight>=44)'));
    await screenshot('portrait-'+width);
    const next=current===16?12:16;
    await tap('#mapPopup .map-rate',next+'×');
    assert.equal(await rate(),next);
    if(width===768){
      await tap('#hudTop .map-speed');
      await advance(12,12,()=>tap('#mapPopup button','推进 1 年'));
    }
    await run(()=>CM.ui.clearToasts());
  }
  await size(1920,960);
  assert.ok(await E('CM.ui.timeOptions.speed.inline && CM.ui.timeOptions.jump.inline && CM.ui.top.scrollWidth<=CM.ui.top.clientWidth+1'));
  assert.deepEqual(await E('[...document.querySelectorAll("#hudTop .speed [data-act^=speed]")].map(b=>b.textContent)'),expected);
  await screenshot('wide');
  for (const [digit,x] of [[4,24],[5,12],[6,16]]) {
    for (const type of ['keyDown','keyUp']) await send('Input.dispatchKeyEvent',{type,key:String(digit),code:'Digit'+digit,windowsVirtualKeyCode:48+digit});
    assert.equal(await rate(),x);
    assert.equal(await E('document.querySelector("#hudTop .speed .on[data-act^=speed]").textContent'),x+'×');
  }
  console.log('PASS tablet, phone, desktop, speed selection, keyboard and latest report');
}
