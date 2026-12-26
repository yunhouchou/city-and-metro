import assert from 'node:assert/strict';

// CM_CIVIC_ONLY=1. Isolated test city, sound and autosave disabled by the harness.
function prepare() {
  const {ui,game:g}=CM;
  CM.Tutorial.detach();
  g.setSpeed(0);
  g.tutorial=null; g.noTasks=false;
  CM.Civic.init(g);
  ui.closeScreen(); ui.closePanel(true); ui.clearToasts(); ui.clearCelebrations();
  ui.openPage('tasks','active',{root:true});
}

function build() {
  const {ui,game:g,Metro:M}=CM;
  ui.closePanel(true);
  g.econ.funds=1000000;
  const type='underground', xs=[11.5,16.5,21.5];
  let y=6.5;
  while(y<g.city.H-4&&!xs.every(x=>M.checkSite(g.city,x,y,type).ok)) y++;
  const result=g.edit(n=>{
    const lid=M.newLine(n,'东城高新技术产业开发区经会展中心至新机场快线');
    const ids=xs.map(x=>M.addStation(n,x,y,{type,size:'M'},g.city));
    for(let i=1;i<ids.length;i++) M.addSegment(n,lid,ids[i-1],ids[i],[],type);
    return {ids};
  });
  if(result.error||!g.confirmDraft().ok) throw Error('Civic test line could not open');
  g.model.solveNow(2);
  ui.clearToasts(); ui.clearCelebrations();
}

function hit(selector) {
  const b=document.querySelector(selector);
  if(!b||b.disabled) return null;
  const r=b.getBoundingClientRect(), x=r.x+r.width/2, y=r.y+r.height/2;
  return b.contains(document.elementFromPoint(x,y))?{x,y,id:0}:null;
}

function layout() {
  const book=document.querySelector('.civic-book'), errors=[];
  if(!book || !book.innerText.includes('民意回应')) return ['Missing civic page'];
  if(/NaN|undefined|Infinity/.test(book.innerText)) errors.push('Invalid data');
  if(book.querySelectorAll('[data-civic-id]').length!==4) errors.push('Missing task');
  for(const b of [book,...book.querySelectorAll('.civic-scroll,.civic-nav,.civic-panel,.civic-est,button')]) {
    const r=b.getBoundingClientRect();
    if(r.left< -1||r.right>innerWidth+1||r.top< -1||r.bottom>innerHeight+1||b.scrollWidth>b.clientWidth+2)
      errors.push('Clipping '+b.className);
    if(b.matches('button')&&!b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)))
      errors.push('Covered '+b.innerText);
  }
  return errors;
}

export async function checkCivic({evaluate:E,send,until,screenshot}) {
  const run=(fn,...args)=>E('('+fn+')(...'+JSON.stringify(args)+')');
  const settle=()=>E('new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))');
  const silent=async()=>assert.ok(await E("!CM.Settings.get('sound')&&!CM.Sound.enabled&&CM.Sound.ctx()===null&&!CM.Settings.get('autosave')"));
  const tap=async selector=>{
    await silent();
    const sel=JSON.stringify(selector);
    await until('!!document.querySelector('+sel+')',10000);
    await run(s=>document.querySelector(s).scrollIntoView({block:'nearest',behavior:'instant'}),selector);
    await until('('+hit+')('+sel+')',10000);
    const pt=await run(hit,selector);
    assert.ok(pt,'Moved control '+selector);
    await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[pt]});
    await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  };
  const action=name=>tap('[data-civic-action="'+name+'"]');
  const pick=id=>tap('[data-civic-id="'+id+'"]');
  const state=(id,expected)=>until('CM.Civic.list(CM.game).find(x=>x.id==="'+id+'").state==="'+expected+'"',10000);
  const close=async()=>{await tap('.civic-close');await until('!document.querySelector(".civic-book")',10000);};
  const check=async label=>{
    await settle();
    assert.deepEqual(await run(layout),[],label);
    await screenshot('civic-'+label);
  };
  await run(()=>{
    CM.Settings.set('sound',false); CM.Settings.set('autosave',false);
    CM.Settings.set('mapView','2d'); CM.ui.doAutosave=async()=>({ok:true});
  });
  for(const [width,height] of [[1024,768],[820,1180]]) {
    const size=width+'x'+height;
    await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:true});
    await run(()=>{
      if(CM.game) CM.endGame();
      CM.newGame({map:'tutorial',mode:'challenge',tutorial:true,seed:20000101});
    });
    await until('CM.game&&!CM.isLoading()&&!CM.game.pending&&CM.game.model.trafficReady()',120000);
    await run(prepare);
    await tap('.tk-page .civic-link');
    await until('!!document.querySelector(".civic-book")',10000);
    assert.ok(await E('CM.Civic.list(CM.game).every(r=>r.state==="locked")&&!document.querySelector(".civic-actions button")'));
    await check(size+'-locked');
    await close();
    await run(build);
    await until('CM.game.model.trafficReady()&&CM.game.model.settled&&!CM.game.model.dailyStale');
    // Inject an overloaded line. Everything else uses the real task actions.
    await run(()=>{
      const crowd=CM.Tasks.crowdOf;
      CM.Tasks.crowdOf=g=>crowd(g).map(x=>({...x,lf:1.37}));
      CM.ui.openPage('tasks','active',{root:true});
    });
    await tap('.tk-page .civic-link');
    await state('student','open');
    await check(size+'-offer');
    await action('decline'); await state('student','declined');
    await action('reopen'); await state('student','open');
    await action('accept'); await state('student','active');
    await check(size+'-active');
    await action('stop'); await action('cancel'); await state('student','active');
    await action('stop'); await action('confirm'); await state('student','open');
    await pick('senior'); await action('accept'); await state('senior','active');
    await pick('commute'); await action('accept'); await state('commute','active');
    await pick('peak'); await state('peak','open');
    await action('accept'); await state('peak','active');
    await check(size+'-peak');
    await close();
    await run(()=>{
      const {game:g,ui}=CM;
      // Display fixtures for a completed year, including the last month's receipts.
      Object.assign(g.civic.items.senior,{state:'done',months:12,completed:g.ym()});
      Object.assign(g.civic.items.peak,{state:'done',months:3,completed:g.ym(),cost:24000,grant:6000});
      g.econ.ledger.push({y:g.clock.y-1,m:12,civicDiscount:1000,civicSub:850,peakGrant:6000});
      ui.closePanel(true); ui.openOpsApp('fare');
    });
    await tap('.fare-ed .civic-link');
    await pick('senior'); await state('senior','done');
    await check(size+'-done');
    assert.ok(await E('document.querySelector(".civic-book").innerText.includes("票价补贴到账")'));
    await pick('peak');
    assert.ok(await E('!document.querySelector(".civic-actions button")'));
    await close();
    assert.ok(await E('!!CM.ui.opsApp'));
    await run(()=>{ CM.ui.opsApp.close(null,true); CM.ui.openVoicesApp(); });
    await tap('.vx-civic');
    await until('!!document.querySelector(".civic-book")',10000);
    await pick('student'); await action('accept'); await state('student','active');
    await close();
    assert.ok(await E('!!CM.ui.voApp'));
    await run(()=>CM.ui.voApp.close(null,true));
    await silent();
    console.log('PASS voluntary civic tasks, subsidies, all entries, locked and completed states · '+size);
  }
}
