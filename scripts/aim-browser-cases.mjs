import assert from 'node:assert/strict';

// CM_AIM_ONLY=1. Use real finger events in the harness's muted, isolated browser.
export async function checkAim({evaluate:E, send, until, delay, screenshot}) {
  const run=(fn,...args)=>E('('+fn+')(...'+JSON.stringify(args)+')');
  const map=process.env.CM_AIM_MAP || 'cd';
  const size=async(width,height)=>{
    await send('Emulation.setDeviceMetricsOverride',{width,height,mobile:true,deviceScaleFactor:1});
    await until('innerWidth==='+width);
    await delay(350);
  };
  const touch=(type,p)=>send('Input.dispatchTouchEvent',{type,touchPoints:p?[{id:0,...p}]:[]});
  const press=async p=>{
    await touch('touchStart',p);
    await touch('touchEnd');
    await delay(300);
  };
  async function tap(sel) {
    await until('!!document.querySelector('+JSON.stringify(sel)+')?.getClientRects().length',5000);
    const p=await run(sel=>{
      const el=document.querySelector(sel);
      el.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
      const r=el.getBoundingClientRect(), x=r.x+r.width/2, y=r.y+r.height/2;
      if(el.disabled || !el.contains(document.elementFromPoint(x,y)))throw Error('Unavailable '+sel+' '+el.innerText);
      return {x,y};
    },sel);
    await press(p);
  }
  const station='#toolbar [data-act="tool.station"]', line='#toolbar [data-act="tool.line"]';
  const aiming='!!document.querySelector("#mapAim:not([hidden])")?.getClientRects().length';
  const place='#toolbar #mapActions .map-place', settings='#toolbar #mapActions .map-settings';
  const toggle='.map-aim-toggle', count=()=>E('Object.keys(CM.tools.net().stations).length');
  const label=()=>E('document.querySelector(".map-place").innerText');
  const price=/[\d,.]+\s*[万亿]元/;
  const aim=()=>run(()=>{
    const r=document.querySelector('#mapAim').getBoundingClientRect();
    return r.width ? {x:r.x+r.width/2,y:r.y+r.height/2} : {x:innerWidth/2,y:innerHeight/2};
  });
  const layerButton='#dock .layers', fold='#legendCard .ly-fold';
  const drawing=()=>E('[CM.tools.tool,CM.tools.chain,CM.tools.bends.length,Object.keys(CM.tools.net().stations).length]');
  async function checkLayer(id) {
    await until(aiming+' && CM.tools.cursor?.aim && CM.ui.mapShell.place.getClientRects().length',30000);
    assert.deepEqual(await E('[CM.ui.layer,CM.R.layer]'),[id,id]);
    assert.ok(await run(({x,y})=>!CM.ui.legendCard.contains(document.elementFromPoint(x,y)),await aim()),
      'Legend covers the crosshair on '+id);
  }
  async function chooseLayer(id) {
    const before=await drawing();
    await tap(layerButton);
    await until('CM.ui.layerPanelOpen()',5000);
    assert.ok(await E('!CM.ui.mapShell.place.getClientRects().length || CM.ui.mapShell.place.disabled'),
      'Cannot place a station while choosing layers');
    await tap('#layerPanel [data-layer="'+id+'"]');
    await until('!CM.ui.layerPanelOpen()',5000);
    // Use expanded legends on a wide tablet. Rotating later may collapse the key.
    if(await E('CM.ui._lyFold'))await tap(fold);
    await until('document.documentElement.classList.contains("cm-legend-expanded")',5000);
    await checkLayer(id);
    assert.deepEqual(await drawing(),before,'Switching layers changed the draft or drawing tool');
  }
  const checkToolbar=async()=>{
    await until(aiming,10000);
    await run(()=>{
      const nav=document.querySelector('#toolbar'), options=nav.querySelector('#mapActions .map-settings');
      const end=options.getBoundingClientRect(), main=nav.querySelector('.tbtn').getBoundingClientRect();
      if(!end.width || end.right>innerWidth || main.left<0)throw Error('Toolbar clipped');
      for(const b of nav.querySelectorAll('button')){
        const r=b.getBoundingClientRect();
        if(r.width && (r.right>end.right+1 || r.bottom<=main.top || r.top>=main.bottom))throw Error('Toolbar wrapped or options misplaced: '+b.innerText);
        if(r.width && !b.disabled && !b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)))throw Error('Toolbar button covered: '+b.innerText);
      }
      const dock=document.querySelector('.br-dock').getBoundingClientRect();
      if(dock.width && end.right>dock.left && dock.bottom>main.top && dock.top<main.bottom)throw Error('App dock overlaps toolbar '+JSON.stringify([innerWidth, end.right,dock.left]));
    });
  };
  // Pick a legal empty site near the crosshair. Neither aiming nor construction uses a synthetic game edit.
  async function freeSite() {
    return run(({x,y})=>{
      const t=CM.tools, r=CM.R;
      for(const [dx,dy] of [[88,-36],[112,52],[-88,-44],[-115,60],[32,110],[-75,100],[45,-95],[144,0],[-130,0]]){
        const sx=x+dx,sy=y+dy,w=t.world(sx,sy,t.buildH());
        if(document.elementFromPoint(sx,sy)===r.cv && t.siteCheck(w).ok && !r.pickBuildStation(sx,sy) &&
           !r.pickSegment(sx,sy) && !t.portalPick(sx,sy) && (!t.chain || !t.linePreviewTip(w,null,null,false,false).bad))
          return {x:sx,y:sy};
      }
      throw Error('No empty test site');
    },await aim());
  }
  async function dragMap(hold=false) {
    const target=await freeSite(), center=await aim(), before=await count();
    const cx=await E('CM.R.cam.cx');
    await touch('touchStart',target);
    if(hold)await delay(320);
    await touch('touchMove',{x:(target.x+center.x)/2,y:(target.y+center.y)/2});
    await delay(90);
    await touch('touchMove',center);
    await touch('touchEnd');
    await until('CM.R.cam.cx!=='+cx+' && !CM.tools.ptr',8000);
    await delay(350);
    assert.deepEqual(await aim(),center);
    assert.equal(await count(),before,'Dragging the map must not place stations');
  }
  async function addStop() {
    const n=await count(), pos=await aim();
    assert.match(await label(),price);
    await tap(place);
    assert.equal(await count(),n+1);
    assert.ok(await run(({x,y})=>!!CM.R.pickBuildStation(x,y),pos),'New station missed the crosshair');
  }

  const gpu=!!process.env.CM_GPU_TEST;
  await size(1180,790);
  await until('!document.getElementById("boot")',20000);
  await run((map,gpu)=>{
    CM.Settings.set('autosave',false);
    CM.Settings.set('theme','dark');
    CM.Settings.set('mapView',gpu?'3d':'2d');
    CM.newGame({map,mode:'challenge',seed:20000101});
  },map,gpu);
  await until('!!CM.game && !CM.isLoading() && CM.game.model.trafficReady()',180000);
  await E('CM.Tutorial.detach();CM.ui.closeScreen();CM.ui.closePanel(true);CM.game.setSpeed(0);CM.ui.clearToasts();CM.ui.clearCelebrations();true');
  await until('!CM.ui.blocking() && CM.R.stats.idle',gpu?300000:60000);
  assert.equal(await E('CM.R.is3D()'),gpu);
  const initial=await count(), funds=await E('CM.game.econ.funds');
  await tap(station);
  await checkToolbar();
  await tap(layerButton);
  await until('CM.ui.layerPanelOpen()',5000);
  await press(await freeSite());
  await until('!CM.ui.layerPanelOpen()',5000);
  assert.equal(await count(),initial,'Dismissing the layer picker placed a station');
  await chooseLayer('pop');
  await checkToolbar();
  await press(await freeSite());
  assert.equal(await count(),initial);
  await dragMap(true);
  await checkLayer('pop');
  await screenshot('station');
  await addStop();
  await tap(fold);
  await until('CM.ui._lyFold',5000);
  await checkLayer('pop');
  await dragMap();
  await tap(fold);
  await until('!CM.ui._lyFold',5000);
  await checkLayer('pop');
  await chooseLayer('station');
  await screenshot('station-flow');
  await addStop();
  await checkToolbar();
  console.log('PASS tablet crosshair, finger tap, long drag and continuous station placement');

  await tap(line);
  await checkToolbar();
  await dragMap();
  await press(await freeSite());
  assert.ok(await E('!CM.tools.chain'));
  await addStop();
  assert.ok(await E('!!CM.tools.chain'));
  await chooseLayer('flow');
  await dragMap();
  await checkLayer('flow');
  const first=await label();
  assert.match(first,price);
  assert.match(first,/\d\s*k?m\b/i);
  await dragMap();
  await checkLayer('flow');
  const second=await label();
  assert.match(second,price);
  assert.match(second,/\d\s*k?m\b/i);
  assert.notEqual(first.match(/[\d.]+\s*k?m\b/i)[0],second.match(/[\d.]+\s*k?m\b/i)[0]);
  assert.notEqual(first.match(price)[0],second.match(price)[0]);
  assert.equal(await E('Object.keys(CM.game.draft.net.segments).length'),0);
  await checkToolbar();
  await until('CM.R.stats.idle',30000);
  const idleCounts=await E('CM.R.stats.counts');
  await delay(800);
  assert.deepEqual(await E('CM.R.stats.counts'),idleCounts);
  await screenshot('line');
  assert.ok(await E('getComputedStyle(CM.ui.mapShell.place).backgroundImage.includes("gradient")'));
  if(!gpu){
    const before=await drawing();
    const layers=await E('CM.UI.LAYERS.map(l=>l.id)');
    for (const id of layers) {
      await run(id=>{ CM.ui.setLayer(id); },id);
      await until('CM.tools.cursor?.aim && !CM.ui.mapShell.place.disabled && CM.R.stats.idle',60000);
      await checkLayer(id);
      assert.deepEqual(await drawing(),before,id);
      assert.equal(await label(),second,'Preview changed on '+id);
    }
    console.log('PASS unchanged drawing and quote on all '+layers.length+' overlays');
    await chooseLayer('flow');
  }
  await addStop();
  const km=await run(()=>{
    const n=CM.game.draft.net, segs=Object.values(n.segments);
    if(segs.length!==1)throw Error('Expected exactly one planned segment');
    return CM.U.fmtKm(CM.Metro.segGeom(n,segs[0],CM.game.city).lenM);
  });
  assert.ok(second.replace(/\s/g,'').includes(km.replace(/\s/g,'')),second+' expected '+km);
  assert.equal(await E('CM.game.econ.funds'),funds);
  console.log('PASS live preview, segment length, price and draft-only cost',first,second);
  if(!gpu){
    const chain=await E('CM.tools.chain');
    await tap(settings);
    await tap(toggle);
    assert.ok(!await E(aiming));
    await tap(settings);
    await tap(toggle);
    assert.equal(await E('CM.tools.chain'),chain);
    await checkToolbar();
    await dragMap();
    await tap('[data-point="bend"]');
    await tap(place);
    assert.equal(await E('CM.tools.bends.length'),1);
    await E('CM.Settings.set("theme","light");true');
    await delay(900);
    for (const [w,h] of [[820,1180],[768,1024],[1024,768],[1180,790]]) {
      await size(w,h);
      await until('CM.R.stats.idle',60000);
      await checkLayer('flow');
      await screenshot('bend-'+w);
      await checkToolbar();
    }
    await E('CM.Settings.set("uiScale",1.15);true');
    await delay(400);
    await checkToolbar();
    await E('CM.Settings.set("uiScale",1);true');
    await delay(400);
    await tap('[data-bend-undo]');
    assert.equal(await E('CM.tools.bends.length'),0);
    await tap('[data-point="bend"]');
    console.log('PASS toggle while drawing, bend, undo, portrait/landscape, light mode, no idle drawing');
  }
  const beforeClose=await drawing();
  await tap('#legendCard .lc-head .iconbtn');
  await checkLayer('none');
  assert.deepEqual(await drawing(),beforeClose,'Closing the active layer ended the line');
  console.log('PASS population and flow overlays, legend controls, layer dismissal and uninterrupted drawing');
  await tap('[data-act="build.finish"]');
  if (!gpu) {
    const before=await count();
    const points=d=>[{id:0,x:440-d,y:380},{id:1,x:740+d,y:380}];
    const zoom=await E('CM.R.cam.tz');
    await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:points(0)});
    await send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:points(42)});
    await touch('touchEnd');
    await until('CM.R.cam.tz>'+zoom+' && CM.R.stats.idle',30000);
    assert.equal(await count(),before);
    assert.equal(await E('CM.tools.chain'),null);
    await tap(station);
    await tap('.map-repeat');
    await dragMap();
    await addStop();
    assert.equal(await E('CM.tools.tool'),'select');
    await tap(line);
    await checkToolbar();
    await tap(place);
    assert.equal(await count(),before+1);
    assert.ok(await E('!!CM.tools.chain'));
    await tap('[data-act="build.finish"]');
    console.log('PASS pinch zoom without building, single station mode and existing station as line start');
  }
  await tap(settings);
  assert.equal(await E('document.querySelector(".map-aim-toggle").getAttribute("aria-pressed")'),'true');
  await screenshot('options');
  await tap(toggle);
  if(await E('CM.ui.mapShell.options'))await tap(settings);
  assert.ok(!await E(aiming));
  await tap(station);
  assert.ok(!await E(aiming));
  const n=await count();
  await press(await freeSite());
  assert.equal(await count(),n+1,'Disabling aim must restore direct station placement');
  await send('Page.reload',{ignoreCache:true});
  await delay(500);
  await until('!!window.CM?.ui && !CM.game && !!document.querySelector(".start-menu")',30000);
  assert.equal(await E('CM.Settings.get("buildAim")'),false);
  console.log('PASS shared option, direct placement and saved preference after reload');
}
