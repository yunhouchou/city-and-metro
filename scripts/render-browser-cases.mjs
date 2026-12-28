import assert from 'node:assert/strict';

// CM_RENDER_ONLY=1, optionally with CM_GPU_TEST=1 for WebGL and 3D.
export async function checkRender({evaluate:E,send,until,delay,screenshot}) {
  const run=(fn,...args)=>E('('+fn+')(...'+JSON.stringify(args)+')');
  const gpu=!!process.env.CM_GPU_TEST;
  const size=async(width,height,deviceScaleFactor=1)=>{
    await send('Emulation.setDeviceMetricsOverride',{width,height,mobile:width<1500,deviceScaleFactor});
    await until('innerWidth==='+width);
    await delay(400);
  };
  async function tap(selector) {
    await run(sel=>document.querySelector(sel).scrollIntoView({block:'center',behavior:'instant'}),selector);
    await delay(150);
    const point=await run(sel=>{
      const el=document.querySelector(sel),r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
      if(!el.contains(document.elementFromPoint(x,y)))throw Error('Covered button '+sel);
      return {id:0,x,y};
    },selector);
    await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
    await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await delay(230);
  }
  const current=()=>E("CM.Settings.get('renderPreset')");
  const checkCards=async name=>{
    await delay(450);
    const cards=await run(()=>[...document.querySelectorAll('.render-presets button')].map(b=>[
      b.dataset.preset,b.getAttribute('aria-pressed'),b.scrollWidth<=b.clientWidth+1,b.clientHeight>=44
    ]));
    await screenshot(name);
    const selected=await current();
    assert.deepEqual(cards,['eco','balanced','hd','ultra','custom'].map(id=>[id,String(selected===id),true,true]));
  };
  assert.equal(await current(),'balanced');
  await until('!document.getElementById("boot")',20000);
  await E('CM.ui.showSettings("display");true');
  await checkCards('phone');
  await tap('[data-preset=eco]');
  assert.equal(await current(),'eco');
  const menu=await run(async()=>{
    const ctx=document.querySelector('.mbg-fx').getContext('2d'),clear=ctx.clearRect;
    const cam=document.querySelector('.mbg-cam').getAnimations().find(a=>a.animationName==='mbg-cam');
    let frames=0;
    ctx.clearRect=function(...args){frames++;return clear.apply(this,args);};
    const start=performance.now(), before=cam?.currentTime;
    await new Promise(resolve=>setTimeout(resolve,1200));
    ctx.clearRect=clear;
    return [frames*1000/(performance.now()-start),cam?.playState,cam?.currentTime>before];
  });
  console.log('Menu',menu);
  assert.ok(menu[0]>0 && menu[0]<=16.5);
  assert.deepEqual(menu.slice(1),['paused',true]);
  await size(1024,768);
  await E('CM.ui.showSettings("display");true');
  await checkCards('tablet');
  assert.equal(await E('document.querySelector("[data-setting=resolution]")===null'),true);
  await tap('[data-preset=custom]');
  assert.equal(await current(),'custom');
  assert.deepEqual(await E('CM.Settings.renderProfile()'),{scale:.5,gfx:'standard',gameFps:30,menuFps:15,idlePause:true});
  await tap('[data-setting=resolution] button:nth-child(6)');
  assert.equal(await E("CM.Settings.get('resolution')"),'1080p');
  assert.equal(await E('CM.Settings.renderProfile().gameFps'),30);
  await tap('[data-setting=gfx] button:nth-child(3)');
  await tap('[data-setting=gameFps] button:nth-child(2)');
  await tap('[data-setting=menuFps] button:nth-child(3)');
  await screenshot('custom');
  await tap('[data-setting=idlePause]');
  assert.deepEqual(await E('CM.Settings.renderProfile()'),{scale:null,gfx:'high',gameFps:60,menuFps:60,idlePause:false});
  await tap('[data-setting=renderStats] button:nth-child(3)');
  assert.equal(await E("CM.Settings.get('renderStats')"),'detail');
  await tap('[data-preset=hd]');
  assert.equal(await current(),'hd');
  assert.equal(await E('document.querySelectorAll("[data-setting=resolution] button.on").length'),0);
  await size(1600,900);
  await E('CM.Settings.set("language","en");CM.ui.showSettings("display");true');
  await checkCards('desktop');
  await E('CM.Settings.set("language","zh-CN");true');
  await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  await until('CM.Settings.reducedMotion() && !document.querySelector(".mbg-cam").getAnimations().length',5000);
  // Wait for the media-query change event and its final static menu draw, even on a slow GPU.
  await run(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))));
  assert.equal(await run(async()=>{
    const ctx=document.querySelector('.mbg-fx').getContext('2d'),clear=ctx.clearRect;
    let frames=0;
    ctx.clearRect=function(...args){frames++;return clear.apply(this,args);};
    await new Promise(resolve=>setTimeout(resolve,450));
    ctx.clearRect=clear;
    return frames;
  }),0);
  await send('Page.reload',{ignoreCache:true});
  await delay(500);
  await until('!!window.CM?.ui && !!document.querySelector(".start-menu") && !document.getElementById("boot")',30000);
  assert.equal(await current(),'hd');
  console.log('PASS menu, responsive presets, manual override and reload');
  assert.equal(await E("CM.Settings.get('renderStats')"),'detail');
  await E("CM.Settings.set('renderPreset','custom');true");
  assert.deepEqual(await E('CM.Settings.renderProfile()'),{scale:null,gfx:'high',gameFps:60,menuFps:60,idlePause:false});
  await E("CM.Settings.set('renderPreset','hd');true");
  const dpr=gpu?1:2;
  await size(900,600,dpr);
  await E("CM.Settings.set('autosave',false); CM.newGame({map:'tutorial',mode:'challenge',seed:20000101});true");
  await until('!!CM.game && !CM.isLoading() && CM.game.model.trafficReady()',90000);
  await E('CM.Tutorial.detach();CM.ui.closeScreen();CM.ui.closePanel(true);CM.game.setSpeed(0);CM.ui.clearToasts();CM.ui.clearCelebrations();true');
  const set=async(id,w,h)=>{
    await run(n=>CM.Settings.set('renderPreset',n),id);
    await until('CM.R.stats.width==='+w*dpr+' && CM.R.stats.height==='+h*dpr,15000);
    const info=await run(()=>{
      const r=CM.R,pt=r.unproject(480,320),px=r.P(pt.x,pt.y);
      return [r.cv.width,r.cv.height,!!r.v3?.shown,Math.hypot(px.x-480,px.y-320)<0.05];
    });
    assert.deepEqual(info,[900*dpr,600*dpr,gpu,true]);
    console.log('PASS',id,w*dpr,h*dpr,'native overlay and picking');
  };
  await set('eco',450,300);
  assert.equal(await E('CM.R.detail.tier'),1);
  await set('balanced',600,400);
  await set('hd',720,480);
  assert.equal(await E('CM.R.detail.tier'),0);
  await set('ultra',900,600);
  if(gpu){
    await E("CM.Settings.set('mapView','3d');true");
    await until('CM.R.is3D() && CM.R.cam.t===1 && CM.R.v3.shown',30000);
    await set('balanced',600,400);
    await rest();
    await screenshot('3d');
    const snapshot=await E('CM.R.stats.counts');
    assert.ok(snapshot.scene>0 && snapshot.gl>0);
    if (process.env.CM_SOFT_WEBGPU) assert.ok(snapshot.gpu>0,'Expected at least one software WebGPU submission');
    console.log('3D counts',JSON.stringify(snapshot));
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:423,y:333});
    await until('CM.R.stats.counts.overlay>'+snapshot.overlay,5000);
    await rest();
    assert.deepEqual(await E('[CM.R.stats.counts.scene,CM.R.stats.counts.gl,CM.R.stats.counts.gpu]'),[snapshot.scene,snapshot.gl,snapshot.gpu]);
    console.log('PASS hover redraw without GL or GPU resubmission');
    await E("CM.Settings.set('mapView','2d');true");
    await until('!CM.R.is3D()',30000);
  }
  await set('eco',450,300);
  await E('CM.game.ensureDraft();true');
  async function rest(){
    await until('CM.R.stats.idle && !CM.R.tiles?.ovBusy && !CM.R.overviewChanged',20000).catch(async e=>{
      console.log(await run(()=>{
        const r=CM.R,g=CM.game;
        return {speed:g.speed,dirty:g.city.dirty.size,pending:!!g.pending,live:!!g.draft?.liveSnap,warm:r.warmUntil,
          tiles:r.stats.pendingVisible,cam:r.cam,fx:r.fx.length,hl:!!r.hl,job:!!r.overviewJob,moving:r.interacting,
          follow:CM.Follow.active(),tutorial:CM.Tutorial.active(),flow:CM.ui.roadFlow?.animate};
      }));
      throw e;
    });
    const n=await E('CM.R.frame'),start=await E('CM.R.stats.counts');
    await delay(700);
    assert.equal(await E('CM.R.frame'),n);
    assert.deepEqual(await E('CM.R.stats.counts'),start);
    assert.equal(await E('document.documentElement.classList.contains("cm-map-idle") && document.querySelector("#renderMeter").innerText.includes("0 FPS")'),true);
    return n;
  }
  const frame=await rest();
  await screenshot('idle');
  await E("CM.Settings.set('labels','none');true");
  await until('CM.R.stats.idle && CM.R.labA===0 && CM.R.mapLabA===0',10000);
  await E("CM.Settings.set('labels','all');true");
  await until('CM.R.stats.idle && CM.R.labA===1 && CM.R.mapLabA===1',10000);
  await E("CM.ui.setLayer('pop');true");
  await until('CM.R.stats.idle && CM.R.layerFade===1',10000);
  await E("CM.ui.setLayer('none');true");
  await until('CM.R.stats.idle && CM.R.layerFade===0',10000);
  await E('CM.ui.openNetMap();true');
  await until('CM.NetMap.isOpen() && CM.R.stats.idle',10000);
  const behind=await E('CM.R.frame');
  await E('CM.NetMap.close();true');
  await until('!CM.NetMap.isOpen() && CM.R.frame>'+behind+' && CM.R.stats.idle',10000);
  console.log('PASS labels and layer changes from sleep');
  const z=await E('CM.R.cam.zoom');
  await send('Input.dispatchMouseEvent',{type:'mouseWheel',x:460,y:320,deltaY:-150,deltaX:0});
  await until('CM.R.frame>'+frame+' && CM.R.cam.zoom!=='+z,5000);
  await rest();
  const cx=await E('CM.R.cam.cx');
  for(const [type,x] of [['touchStart',450],['touchMove',475],['touchMove',510],['touchEnd',0]]){
    await send('Input.dispatchTouchEvent',{type,touchPoints:x?[{id:0,x,y:310}]:[]});
    await delay(80);
  }
  await until('CM.R.cam.cx!=='+cx,5000);
  await rest();
  await set('balanced',600,400);
  console.log('PASS static draft, paused idle, zoom, touch pan and preset wake-up');
  await E("CM.Settings.set('resolution','67%'); CM.Settings.set('idlePause',false);true");
  await delay(1100);
  const active=await E('CM.R.frame');
  await until('CM.R.frame>'+active,5000);
  await E("CM.Settings.set('idlePause',true);true");
  await rest();
  await E('CM.Settings.set("renderPreset","eco");CM.ui.setSpeed(1);true');
  const playing=await run(async()=>{
    const n=CM.R.frame,minute=CM.game.clock.minute,t=performance.now();
    await new Promise(resolve=>setTimeout(resolve,1500));
    return [(CM.R.frame-n)*1000/(performance.now()-t),CM.game.clock.minute!==minute];
  });
  console.log('Game',playing);
  assert.ok(playing[0]>0&&playing[0]<=31.5&&playing[1]);
  if(!gpu){
    await E('CM.game.setSpeed(0);CM.Settings.set("renderPreset","balanced");true');
    await send('Emulation.setTouchEmulationEnabled',{enabled:false});
    await size(1920,1080,2);
    await until('CM.R.stats.width===2560 && CM.R.stats.height===1440',15000);
    assert.deepEqual(await E('[CM.R.cv.width,CM.R.cv.height]'),[3840,2160]);
    console.log('PASS 4K desktop with 1440p map and native overlay');
  }
}
