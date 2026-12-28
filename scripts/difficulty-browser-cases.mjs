import assert from 'node:assert/strict';

// CM_DIFFICULTY_ONLY=1. The harness provides an isolated profile and blocks all audio.
export async function checkDifficulty({evaluate:E, send, until, delay, screenshot}) {
  const run=(fn,...args)=>E('('+fn+')(...'+JSON.stringify(args)+')');
  const dialog='dialog.map-difficulty[open]';
  const size=async(width,height)=>{
    await send('Emulation.setDeviceMetricsOverride',{width,height,mobile:true,deviceScaleFactor:1});
    await until('innerWidth==='+width+' && innerHeight==='+height,10000);
    await delay(350);
  };
  async function tap(selector) {
    const point=selector=>{
      const el=document.querySelector(selector);
      if (!el || el.disabled) return null;
      el.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
      const r=el.getBoundingClientRect(), x=r.x+r.width/2, y=r.y+r.height/2;
      return r.width && el.contains(document.elementFromPoint(x,y)) ? {x,y,id:0} : null;
    };
    await until('('+point+')('+JSON.stringify(selector)+')',10000);
    await delay(120);
    await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[await run(point,selector)]});
    await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await delay(240);
  }
  async function preview(id,funds,grant,habit,map='cd') {
    const shown=await run(sel=>{
      const pop=document.querySelector(sel);
      if (!pop) throw Error('Missing difficulty dialog');
      return {
        selected:[...pop.querySelectorAll('.diff-choice[aria-pressed=true]')].map(e=>e.dataset.id),
        ratios:[...pop.querySelectorAll('.diff-ratio')].map(e=>e.innerText),
        values:[...pop.querySelectorAll('.diff-value')].map(e=>e.innerText.replace(/\s/g,'')),
        sliders:[...pop.querySelectorAll('input[type=range]')].filter(e=>e.getClientRects().length).length
      };
    },dialog);
    // Independent reference amounts in units of 10,000 CNY, before fiscal and satisfaction adjustments.
    const [opening,monthly]=map==='gz'?[460000,23000]:[360000,18000];
    const amounts=await run((map,a,b)=>[a,b].map(n=>CM.U.fmtMoney(n,undefined,CM.MAPS[map].cfg.money).replace(/\s/g,'')),
      map,opening*funds/100,monthly*grant/100);
    assert.deepEqual(shown,{selected:[id],ratios:[funds+'%',grant+'%'],values:[...amounts,habit+'分钟'],sliders:id==='custom'?3:0});
  }
  async function layout(name) {
    await run(sel=>{
      const pop=document.querySelector(sel), r=pop.getBoundingClientRect();
      if (r.x< -1 || r.y< -1 || r.right>innerWidth+1 || r.bottom>innerHeight+1) throw Error('Dialog outside viewport');
      for (const el of [pop,...pop.querySelectorAll('.diff-body,.diff-choices,.diff-line,.diff-controls,.diff-actions')]) {
        if (el.scrollWidth>el.clientWidth+1) throw Error('Horizontal overflow in '+el.className);
      }
      for (const b of pop.querySelectorAll('.diff-actions button')) {
        const q=b.getBoundingClientRect();
        if (!b.contains(document.elementFromPoint(q.x+q.width/2,q.y+q.height/2))) throw Error('Covered button '+b.innerText);
      }
    },dialog);
    await screenshot(name);
  }
  const ready=async()=>{
    await until('!!CM.game && !CM.isLoading() && !CM.game.pending && CM.game.model.trafficReady()',180000);
    await E('CM.ui.closeScreen();CM.ui.closePanel(true);CM.ui.clearToasts();CM.ui.clearCelebrations();true');
    assert.ok(await E('!document.querySelector("dialog.map-difficulty[open]") && !CM.Settings.get("sound")'));
  };
  const snapshot=()=>run(()=>{
    const g=CM.game, e=g.econ;
    if (!Object.isFrozen(g.difficulty) || !CM.Economy.isConsistent(e)) throw Error('Unlocked difficulty or inconsistent account');
    return {map:g.mapId, mode:g.mode, profile:g.difficulty, opening:e.cur.start, grant:e.cur.grant, funds:e.funds};
  });

  await size(1180,790);
  await until('!document.getElementById("boot")',20000);
  assert.deepEqual(await E('CM.Save.list()'),[]);
  await E('CM.Settings.set("autosave",true);CM.Settings.set("theme","dark");true');
  if (await E('!!document.querySelector(".start-save-note")')) await tap('.start-save-note .btn');
  await tap('.start-menu .start-btn.primary');
  await tap('.ms2-item[data-id="gz"]');
  await tap('.ms2-stage .map-mode.primary');
  await preview('standard',100,100,3,'gz');
  await tap('.diff-choice[data-id="hard"]');
  await preview('hard',80,80,2,'gz');
  await tap('.diff-cancel');
  assert.ok(await E('!CM.game && !CM.isLoading() && !CM.Save.latest() && !document.querySelector("dialog[open]")'));

  await tap('.ms2-item[data-id="cd"]');
  await tap('.ms2-stage .map-mode.primary');
  await preview('standard',100,100,3);
  await layout('standard');
  assert.equal(await E('document.querySelectorAll(".diff-choice").length'),6);
  for (const [id,f,g,h] of [['casual',200,175,10],['easy',150,150,8],['relaxed',125,125,6],['hard',80,80,2],['standard',100,100,3]]) {
    await tap('.diff-choice[data-id="'+id+'"]');
    await preview(id,f,g,h);
  }
  console.log('PASS cancellation, city-specific amounts, standard default and all five presets');

  await tap('.diff-choice[data-id="custom"]');
  await preview('custom',100,100,3);
  const adjust=(funds,grant,habit)=>run(values=>{
    for (const [key,value] of Object.entries(values)) {
      const el=document.querySelector('.map-difficulty input[data-key="'+key+'"]');
      el.value=value;
      el.dispatchEvent(new Event('input',{bubbles:true}));
    }
  },{funds,grant,habit});
  await adjust(500,50,15);
  await preview('custom',500,50,15);
  await adjust(160,115,1);
  await tap('.diff-row:nth-child(1) .diff-controls button:last-child');
  await tap('.diff-row:nth-child(3) .diff-controls button:first-child');
  await preview('custom',165,115,0);
  await layout('custom-landscape');
  await E('CM.Settings.set("theme","light");true');
  await size(820,1180);
  await layout('custom-portrait');
  await size(390,844);
  await layout('custom-phone');
  await size(1180,790);
  await preview('custom',165,115,0);
  console.log('PASS custom amounts, increment buttons, zero minutes, touch layouts and rotation');

  await tap('.diff-go');
  await ready();
  await until('CM.ui.isSaved() && !CM.ui.saving',30000);
  const before=await snapshot();
  assert.equal(before.map,'cd');
  assert.equal(before.mode,'challenge');
  assert.deepEqual(before.profile,{id:'custom',funds:165,grant:115,habit:0});
  assert.equal(before.opening,594000);
  assert.ok(before.grant>0 && before.funds>before.opening);
  assert.equal(await E('CM.game.model.habitAsc'),0);
  assert.match(await E('CM.ui.grantChain(2000,2,false).textContent'),/开局难度×1\.15/);
  assert.deepEqual(await E('CM.Save.load(CM.Save.latest().slotId).then(s=>s.meta.difficulty)'),before.profile);
  await E('CM.ui.showSettings("game");true');
  await until('!!document.querySelector(".difficulty-summary")',5000);
  const summary=await run(()=>{
    const el=document.querySelector('.difficulty-summary');
    if (el.querySelector('input,button,select,[contenteditable]')) throw Error('Difficulty controls found during play');
    el.scrollIntoView({block:'nearest',behavior:'instant'});
    return el.innerText.replace(/\s/g,'');
  });
  for (const part of ['自定义','165%','115%','0分钟']) assert.ok(summary.includes(part),summary);
  await delay(350);
  await screenshot('read-only');
  console.log('PASS custom challenge, opening balance, autosave and read-only in-game summary');

  await send('Page.reload',{ignoreCache:true});
  await until('!!window.CM?.ui && !CM.game && !document.getElementById("boot") && !!document.querySelector(".start-menu")',30000);
  await tap('.start-menu .start-btn:nth-of-type(2)');
  await ready();
  assert.deepEqual(await snapshot(),before);
  assert.equal(await E('CM.game.model.habitAsc'),0);
  assert.match(await E('CM.ui.grantChain(2000,2,false).textContent'),/开局难度×1\.15/);
  const imported=await run(async()=>{
    const save=CM.Save, download=save.download;
    let text;
    try { save.download=data=>{text=data;}; save.exportGame(CM.game); }
    finally { save.download=download; }
    const copy=await save.importText(text);
    return (await save.load(copy.slotId)).meta.difficulty;
  });
  assert.deepEqual(imported,before.profile);
  console.log('PASS reload, Continue and export/import retain exact profile without re-crediting funds');

  await E('CM.endGame();CM.ui.showMapSelect("cd");true');
  await tap('.ms2-stage .free-toggle');
  assert.ok(await E('!!document.querySelector("dialog.map-free[open]") && !document.querySelector(".map-difficulty")'));
  await tap('.map-free .fo-go');
  await ready();
  assert.ok(await E('CM.game.mode==="free" && CM.game.difficulty===null'));
  await E('CM.ui.showSettings("game");true');
  assert.ok(await E('!document.querySelector(".difficulty-summary")'));
  console.log('PASS free build bypasses the picker and inherits no difficulty');
}
