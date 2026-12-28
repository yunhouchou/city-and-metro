import assert from 'node:assert/strict';

// Check the unmodified game loop against independent browser measurements.
export async function checkIdle({evaluate,send,until,delay,screenshot}){
  const gpu=!!process.env.CM_GPU_TEST;
  await send('Emulation.setDeviceMetricsOverride',{height:640,width:1040,deviceScaleFactor:1,mobile:false});
  await send('Emulation.setTouchEmulationEnabled',{enabled:false});
  await until('!document.getElementById("boot")',20000);
  const run=(fn,...args)=>evaluate("("+fn+")(..."+JSON.stringify(args)+")");
  await run(use3d=>{
    CM.Settings.set('autosave',false);
    CM.Settings.set('mapView',use3d?'3d':'2d');
    CM.Settings.set('detail','pro');
    CM.Settings.set('renderPreset','balanced');
    CM.Settings.set('renderStats','detail');
    CM.newGame({map:'gz',mode:'free',seed:19900101});
  },gpu);
  await until('CM.game?.mapId==="gz"&&!CM.isLoading()&&CM.game.model.trafficReady()',180000);
  await run(()=>{
    CM.game.setSpeed(0);
    CM.ui.closeScreen();CM.ui.closePanel(true);CM.ui.clearToasts();CM.ui.clearCelebrations();
    const counts=window.measured={};
    function track(target,name,key){
      if(!target?.[name])return;
      const fn=target[name]; target[name]=function(...args){
        counts[key]=(counts[key]||0)+1;
        return fn.apply(this,args);
      };
    }
    track(CM.game,'update','updates');track(CM.ui,'tick','ui');
    track(CM.R,'render','map');track(CM.R.v3?.r,'render','three');
    track(window.GPUQueue?.prototype,'submit','gpu');
    track(CM.R.ctx,'clearRect','overlay');track(window,'requestAnimationFrame','raf');
    const mo=new MutationObserver(records=>{
      for (const m of records) {
        const el=m.target, key='DOM '+(el.id || String(el.className || el.nodeName).slice(0,40))+' '+(m.attributeName || m.type);
        counts[key]=(counts[key]||0)+1;
      }
    });
    mo.observe(document.body,{attributes:true,childList:true,subtree:true,characterData:true});
  });
  const sample=async(ms)=>run(async(ms)=>{
    const r=CM.R,counts=window.measured,b=performance.now(),f=r.frame;
    for(const k in counts)delete counts[k];
    await new Promise(resolve=>setTimeout(resolve,ms));
    return {ms:Math.round(performance.now()-b),frames:r.frame-f,idle:r.stats.idle,backend:r.stats.backend,three:r.is3D(),
      pending:r.stats.pendingVisible,models:r.v3?.modelsPending,reason:r.stats.reason,counts,
      anim:document.getAnimations().filter(a=>a.playState==='running').map(a=>a.animationName || a.transitionProperty).slice(0,12)};
  },ms);
  async function rest(){
    await until('!!CM.R.stats.idle && !CM.R.tiles?.ovBusy && !CM.R.overviewChanged',gpu?360000:60000).catch(async e=>{
      console.log(await sample(2000));throw e;
    });
    await delay(1200);
    let s=await sample(4000);
    console.log(JSON.stringify(s));
    if (Object.keys(s.counts).length && Object.keys(s.counts).every(k=>k.startsWith('DOM '))) {
      // On very slow software renderers the last transient notice may still be fading out.
      s=await sample(4000);
      console.log(JSON.stringify(s));
    }
    assert.equal(s.three,gpu);
    assert.ok(s.idle && !s.frames);
    assert.deepEqual(s.counts,{});
    assert.deepEqual(s.anim,[]);
  }
  await rest();
  await screenshot('guangzhou');
  const start=await evaluate('CM.R.stats.counts');
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:476,y:322});
  await until('CM.R.stats.counts.overlay>'+start.overlay,12000);
  await rest();
  if(gpu) assert.deepEqual(await evaluate('[CM.R.stats.counts.scene,CM.R.stats.counts.gl,CM.R.stats.counts.gpu]'),[start.scene,start.gl,start.gpu]);
  console.log('PASS Guangzhou balanced idle, hover and second idle');
}
