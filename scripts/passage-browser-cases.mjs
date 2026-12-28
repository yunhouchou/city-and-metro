import assert from 'node:assert/strict';

// Two short lines ending 375 m apart. Only the test runner's temporary profile is used.
function setup() {
  const {game:g,ui,Metro:M}=CM;
  CM.Tutorial.detach();
  ui.closeScreen(); ui.closePanel(true); g.setSpeed(0);
  g.econ.income('reward', 1000000);
  const xs=[11.25,15.25,16.75,21.25],type='underground';
  let y=6.5;
  while (y<g.city.H-5 && !xs.every(x=>M.checkSite(g.city,x,y,type).ok)) y++;
  if (y>=g.city.H-5) throw Error('Missing sites');
  const result=g.edit(n=>{
    const ids=xs.map(x=>M.addStation(n,x,y,{size:'M',type},g.city));
    for (const i of [0,2]) M.addSegment(n,M.newLine(n),ids[i],ids[i+1],[],type);
    return {ids};
  });
  const built=g.confirmDraft();
  if (!built.ok) throw Error(built.reason);
  ui.clearToasts(); ui.clearCelebrations();
  CM.R.flyTo(16.25,y,36,.001);
  return result.ids;
}

// Exercise the 3D shortcut on unbuilt stations at the actual Gongbei crossing.
function setupGongbei() {
  const {game:g,ui,Metro:M}=CM;
  ui.closeScreen(); ui.closePanel(true); g.setSpeed(0);
  g.econ.income('grant',1000000);
  const port=CM.DATA.juris.ports.find(p=>p.id==='gongbei');
  const type='underground';
  const result=g.edit(n=>{
    const add=(x,y)=>M.addStation(n,x,y,{size:'M',type},g.city);
    const stops=[port.a,port.b].map(([x,y],i)=>{
      const id=add(x,y);
      n.stations[id].name=i?'拱北':'关闸';
      const seg=M.addSegment(n,M.newLine(n),id,add(x,y+(i?-4:4)),[],type);
      if (seg.error) throw Error(seg.error);
      return id;
    });
    return {stops};
  });
  if(result.error) throw Error(result.error);
  ui.clearToasts(); ui.clearCelebrations(); ui.tools.setTool('select');
  CM.R.flyTo((port.a[0]+port.b[0])/2,(port.a[1]+port.b[1])/2,65,.001);
  return result.stops;
}

export async function checkPassage({evaluate:E,send,until,delay,screenshot}){
  const run=(fn,...args)=>E('('+fn+')(...'+JSON.stringify(args)+')');
  async function tap(selector,id) {
    await delay(240);
    const pt=await run((selector,id)=>{
      const r=CM.R, g=CM.game, s=id && (g.draft||g).net.stations[id];
      const b=s?r.cv:document.querySelector(selector);
      if(!b || b.disabled) throw Error('Missing '+selector);
      const rect=b.getBoundingClientRect();
      const p=s?r.P(s.x,s.y,r.trackH(s.type)):{x:rect.left+rect.width/2,y:rect.top+rect.height/2};
      if(!b.contains(document.elementFromPoint(p.x,p.y))) throw Error('Covered '+(id||selector));
      return {id:0,x:p.x,y:p.y};
    },selector,id);
    await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[pt]});
    await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await delay(300);
  }
  await send('Emulation.setDeviceMetricsOverride',{width:1024,height:768,deviceScaleFactor:1,mobile:true});
  const gongbei=!!process.env.CM_GPU_TEST;
  await run(use3d=>{
    CM.Settings.set('autosave',true);
    if(use3d) CM.Settings.set('mapView','3d');
    CM.newGame({map:use3d?'mz':'tutorial',mode:'challenge',seed:20000101});
  },gongbei);
  await until('!!CM.game && !CM.isLoading() && CM.game.model.trafficReady()',120000);
  if(gongbei) await until('CM.R.is3D() && CM.R.v3.shown && CM.R.cam.t===1',30000);
  const [a,b]=gongbei?await run(setupGongbei):(await run(setup)).slice(1,3);
  await until('!CM.R.cam.fly && CM.game.model.trafficReady() && CM.ui.isSaved() && !CM.ui.blocking()',45000);
  await tap(null,a);
  const button='#objBar [aria-label="修换乘通道"]';
  await until('!!document.querySelector(\''+button+'\')',5000);
  await screenshot('passage-shortcut');
  const icons=await run(selector=>{
    const shortcut=document.querySelector(selector);
    const detail=[...document.querySelectorAll('#rightPanel button')].find(btn=>btn.textContent.trim()==='修换乘通道');
    return [shortcut,detail].map(btn=>{
      const path=btn?.querySelector('svg path');
      const rect=path?.getBoundingClientRect();
      return !!rect && rect.width>5 && rect.height>5 && getComputedStyle(path).stroke!=='none';
    });
  },button);
  assert.deepEqual(icons,[true,true],'Missing shortcut or station detail icon');
  await tap(button);
  await until('CM.ui.tools.stationMode==="link" && CM.ui.tools.linkFrom==='+JSON.stringify(a),4000);
  assert.ok(await E('!!document.querySelector("#toolopts .to-hint svg path")'),'Missing passage tool icon');
  console.log('PASS transfer icons in shortcut, station details and tool hint');
  await screenshot('passage-pick');
  const funds=await E('CM.game.econ.funds');
  await until('document.querySelector("#objBar").classList.contains("hidden")',10000);
  await tap(null,b);
  await until('CM.game.draft && Object.keys(CM.game.draft.net.links||{}).length===1',10000);
  assert.equal(await E('CM.game.econ.funds'),funds);
  await screenshot('passage-planned');
  if(gongbei){
    const info=await run(()=>{
      const g=CM.game, net=g.draft.net;
      return {links:Object.values(net.links).map(l=>[l.a,l.b]),conflicts:g.draftEval().conflicts.map(c=>c.msg)};
    });
    console.log('Gongbei 3D draft',info);
    assert.deepEqual(info.links,[[a,b]]);
    assert.deepEqual(info.conflicts,[]);
    console.log('PASS 3D transfer between two planned stations in Macao–Zhuhai');
    return;
  }
  await run(()=>{CM.ui.closePanel(true); CM.ui.tools.setTool('select');});
  const price=await E('CM.game.draftEval().total');
  assert.ok(price>0);
  await tap('#draftbar .batch-open');
  await tap('#rightPanel .batch-item[data-link]');
  await screenshot('passage-batch');
  await tap('#rightPanel .batch-confirm');
  await until('!CM.game.draft && CM.ui.isSaved() && !CM.ui.saving',15000);
  const check=async()=>{
    assert.ok(Math.abs((await E('CM.game.econ.funds'))-funds+price)<1e-5);
    assert.deepEqual(await E('CM.game.compiled.links.map(l=>[l.sa,l.sb,l.lenM])'),[[a,b,375]]);
    assert.ok(await E('CM.Metro.isXfer(CM.game.compiled,CM.game.compiled.links[0].a)'));
  };
  await check();
  await send('Page.reload',{ignoreCache:true});
  await until('!!window.CM?.ui && !!document.querySelector(".start-menu")',30000);
  await tap('.start-menu .start-btn:nth-of-type(2)');
  await until('!!CM.game && !CM.isLoading() && CM.game.model.trafficReady()',90000);
  await check();
  console.log('PASS build transfer via shortcut, charge once and restore');
}
