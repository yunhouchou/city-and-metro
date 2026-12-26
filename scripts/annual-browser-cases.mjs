import assert from 'node:assert/strict';

// CM_ANNUAL_ONLY=1 and optionally CM_MOBILE_OUTPUT=<directory>. Two synthetic
// completed years in an isolated new game, without altering the live accumulator.
function prepareReports() {
  const {game:g,ui}=CM;
  CM.Tutorial.detach();
  ui.closeScreen(); ui.closePanel(true);
  ui.clearToasts(); ui.clearCelebrations();
  g.setSpeed(0);
  g.clock.y=2002;
  const report=y=>{
    const latest=y===2001, riders=latest?6840000:5917000;
    const months=[.94,.86,.98,1.01,1.05,1.01,.95,.96,1.02,1.04,1.07,1.11].map((ratio,i)=>({
      days:CM.U.daysInMonth(y,i+1), riders:Math.round(riders*ratio)
    }));
    const days=months.reduce((n,m)=>n+m.days,0), profit=latest?286000:240500;
    return {
      y,days,months,km:latest?486:432.8,stations:latest?289:251,lines:latest?14:12,
      newStations:latest?38:25,riders,share:latest?0.428:0.396,commute:latest?32.6:34.4,
      pop:latest?18364000:17958000,jobs:latest?8610000:8220000,profit,
      awards:{
        busy:{name:latest?'青湾站':'人民公园国际会展中心与城市规划展览馆东门换乘站',value:latest?183000000:156000000},
        growth:latest?{name:'东城线',value:.234}:null,
        profit:{name:'1 号线',value:68000},loss:{name:'沿海支线',value:-8600},
        region:{name:'滨海新区',value:82300},newLine:latest?{name:'机场联络线',value:192000}:null
      },
      finance:{fare:814000+profit,commerce:117000,ops:773000,todCost:33000,interest:31000,
        penalty:0,ppp:52000,pppOut:146000,grant:840000,reward:10000,construction:950000,principal:65000}
    };
  };
  g.annual??={};
  g.annual.years=[report(2000),report(2001)];
  ui.openPage('date',null,{root:true});
}

function touchTarget(selector) {
  const el=document.querySelector(selector);
  if(!el||el.disabled) return null;
  const r=el.getBoundingClientRect(), x=r.left+r.width/2, y=r.top+r.height/2;
  return el.contains(document.elementFromPoint(x,y))?{x,y,id:0}:null;
}

function layoutErrors() {
  const errors=[], book=document.querySelector('.ar-book'), page=book.querySelector('.ar-page');
  if (!book.textContent.includes('年度报告')) errors.push('Missing title');
  if (!page?.innerText.trim() || /NaN|Infinity|undefined/.test(page.innerText)) errors.push('Invalid page');
  for (const el of [book,page,...book.querySelectorAll('.ar-close,.ar-years,[data-ar-page],.ar-prev,.ar-next')]) {
    const r=el.getBoundingClientRect();
    if(!r.width||!r.height||r.left < -1 || r.right>innerWidth+1) errors.push('Outside viewport '+el.className);
    if(el!==page && (r.top < -1 || r.bottom>innerHeight+1)) errors.push('Vertical clipping '+el.className);
    if(el===page && (r.bottom<=0 || r.top>=innerHeight)) errors.push('Page not visible');
    if(el.scrollWidth>el.clientWidth+2 && !el.matches('select')) errors.push('Horizontal clipping '+el.className);
    if(el.matches('button,select') && !el.disabled &&
        !el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))) errors.push('Obscured '+el.className);
  }
  return errors;
}

export async function checkAnnual({evaluate:E,send,until,screenshot}) {
  const run=(fn,...args)=>E('('+fn+')(...'+JSON.stringify(args)+')');
  const silent=async()=>assert.ok(await E("!CM.Settings.get('sound') && !CM.Sound.enabled && CM.Sound.ctx()===null && !CM.Settings.get('autosave')"));
  const pageText='document.querySelector(".ar-book .ar-page")?.innerText.trim()';
  const page=()=>E(pageText);
  const settle=()=>E('new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))');
  const tap=async selector=>{
    await silent();
    await until('!!document.querySelector('+JSON.stringify(selector)+')',10000);
    if(selector==='.annual-link') await run(sel=>document.querySelector(sel).scrollIntoView({block:'nearest',behavior:'instant'}),selector);
    await until('('+touchTarget+')('+JSON.stringify(selector)+')',10000);
    await settle();
    const pt=await run(touchTarget,selector);
    assert.ok(pt,'Control moved or was covered: '+selector);
    await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[pt]});
    await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  };
  const flip=async selector=>{
    const before=await page();
    await tap(selector);
    await until('!!'+pageText+' && '+pageText+'!=='+JSON.stringify(before),10000);
    await settle();
    return page();
  };
  const year=async y=>{
    // Chromium's native option popup is outside the page. Exercise the select's
    // actual change handler, and check its touch target independently.
    assert.ok(await run(touchTarget,'select.ar-years'));
    const before=await page();
    await run(value=>{
      const select=document.querySelector('select.ar-years');
      select.value=String(value);
      select.dispatchEvent(new Event('change',{bubbles:true}));
    },y);
    await until('document.querySelector("select.ar-years")?.value==="'+y+'" && !!'+pageText+' && '+pageText+'!=='+JSON.stringify(before),10000);
    await settle();
  };
  await run(()=>{
    CM.Settings.set('sound',false);
    CM.Settings.set('autosave',false);
    CM.Settings.set('mapView','2d');
    CM.ui.doAutosave=async()=>({ok:true});
  });
  for(const [width,height] of [[1024,768],[820,1180]]) {
    await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:true});
    await run(()=>{
      if(CM.game) CM.endGame();
      CM.newGame({map:'tutorial',mode:'challenge',tutorial:true,seed:20000101});
    });
    await until('CM.game && !CM.isLoading() && !CM.game.pending && CM.game.model.trafficReady()',120000);
    await run(()=>{
      CM.Tutorial.detach();
      CM.game.setSpeed(0);
      CM.ui.closeScreen(); CM.ui.closePanel(true);
      CM.ui.clearToasts(); CM.ui.clearCelebrations();
      CM.ui.openPage('date',null,{root:true});
    });
    await tap('.annual-link');
    await until('!!'+pageText,10000);
    await settle();
    assert.match(await page(),/本年进度/);
    assert.deepEqual(await run(layoutErrors),[]);
    assert.match(await flip('.ar-next'),/暂无客流记录/);
    await tap('.ar-close');
    await until('!document.querySelector(".ar-book")',10000);
    await run(prepareReports);
    await tap('.annual-link');
    await until('!!'+pageText,10000);
    await settle();
    assert.equal(await E('document.querySelector("select.ar-years").value'),'2001');
    assert.deepEqual(await E('Array.from(document.querySelector("select.ar-years").options,o=>o.value).sort()'),['2000','2001']);
    const first=await page();
    for (const term of ['+12.3%', '+15.6%', '+3.2 个百分点', '−1.8 分钟', '+18.9%', '38 座']) assert.ok(first.includes(term),term);
    await year(2000);
    await year(2001);
    assert.equal(await page(),first,'Returning to the latest year must restore its summary');
    const second=await flip('.ar-next');
    assert.match(await flip('.ar-bar:nth-child(2)'),/2 月 · 日均 588.24 万人次/);
    assert.equal(await flip('.ar-prev'),first);
    const seen=[first];
    for(let i=0;i<4;i++) {
      if(i) seen.push(await flip('[data-ar-page="'+i+'"]'));
      assert.deepEqual(await run(layoutErrors),[],width+'x'+height+' page '+(i+1));
      await screenshot('annual-'+width+'x'+height+'-'+(i+1));
    }
    assert.equal(new Set(seen).size,4);
    assert.equal(seen[1],second);
    assert.match(seen.join(' '),/青湾站/);
    await year(2000);
    assert.match(await page(),/人民公园国际会展中心与城市规划展览馆东门换乘站/);
    assert.deepEqual(await run(layoutErrors),[]);
    await year(2001);
    assert.equal(await flip('[data-ar-page="0"]'),first);
    await tap('.ar-close');
    await until('!document.querySelector(".ar-book") || !document.querySelector(".ar-book").getClientRects().length || !!document.querySelector(".ar-book").closest(".hidden")',10000);
    await silent();
    console.log('PASS annual report years, page buttons, navigation, layout and close · '+width+'x'+height);
  }
}
