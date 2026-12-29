import assert from 'node:assert/strict';

// CM_ALBUM_ONLY=1. Use test-v27-browser's temporary profile and silent server.
export async function checkAlbum({evaluate:E, send, until, delay, screenshot}) {
  const run = (fn,...args) => E('('+fn+')(...'+JSON.stringify(args)+')');
  const size = async (width,height) => {
    await send('Emulation.setDeviceMetricsOverride',{width,height,mobile:true,deviceScaleFactor:1});
    await until('innerWidth==='+width+' && innerHeight==='+height,10000);
    await delay(350);
  };
  async function tap(selector) {
    const point = sel => {
      const el = document.querySelector(sel);
      if (!el || el.disabled) return null;
      el.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
      const r = el.getBoundingClientRect(), x = r.x+r.width/2, y = r.y+r.height/2;
      return r.width && el.contains(document.elementFromPoint(x,y)) ? {x,y,id:0} : null;
    };
    await until('('+point+')('+JSON.stringify(selector)+')',10000);
    await delay(100);
    await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[await run(point,selector)]});
    await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await delay(250);
  }
  async function layout(name,view) {
    await screenshot(name);
    await run(expected => {
      const dialog = document.querySelector('dialog.album[open]');
      if (!dialog || dialog.dataset.view !== expected) throw Error('Expected album '+expected);
      const rect = dialog.getBoundingClientRect();
      if (rect.left < -1 || rect.top < -1 || rect.right > innerWidth+1 || rect.bottom > innerHeight+1) throw Error('Album outside viewport');
      for (const el of [dialog,...dialog.querySelectorAll('.album-tabs,.album-spread,.album-page,.album-foot')]) {
        if (el.scrollWidth > el.clientWidth+1) throw Error('Overflow in '+el.className);
      }
      for (const b of dialog.querySelectorAll('.album-close,.album-tab,.album-foot:not([hidden]) button')) {
        const q = b.getBoundingClientRect();
        if (!b.contains(document.elementFromPoint(q.x+q.width/2,q.y+q.height/2))) throw Error('Covered button '+b.className);
      }
    },view);
  }
  const ids = sel => run(s => [...document.querySelectorAll(s)].map(e=>e.dataset.id),sel);
  const tab = key => tap('.album-tab[data-tab="'+key+'"]');
  const maps = async () => {
    await until('!!window.CM?.ui && !CM.game && !document.getElementById("boot") && !!document.querySelector(".start-menu")',30000);
    if (await E('!!document.querySelector(".start-save-note")')) await tap('.start-save-note .btn');
    await tap('.start-menu .start-btn.primary');
    await tap('.ms2 .album-open');
    await until('!!document.querySelector("dialog.album[open]")',3000);
  };
  const inGame = async () => {
    await tap('#hudTop .actions .hbtn:last-child');
    await tap('.dropdown .album-open');
    assert.deepEqual(await ids('.album-goal'),['cd-1','cd-2']);
    assert.equal(await E('CM.game.speed'),0);
  };

  await size(1180,790);
  assert.ok(await E('!CM.Settings.get("sound") && !CM.Save.latest()'));
  await E('CM.Settings.set("theme","dark");true');
  await maps();
  await layout('index','index');
  assert.match(await E('document.querySelector(".album-total").textContent'),/0\s*\/\s*56/);
  const all = [];
  for (let i=0; i<3; i++) {
    if (i) await tap('.album-next');
    const cities = await ids('.album-city');
    assert.equal(cities.length,i===2?1:12);
    assert.equal(await E('document.querySelectorAll(".album-city svg.album-medal").length'),cities.length);
    all.push(...cities);
  }
  assert.equal(new Set(all).size,25);
  assert.ok(await E('document.querySelector(".album-next").disabled'));
  await tap('.album-prev');
  await tap('.album-city[data-id="mo"]');
  await tap('.album-switch[data-id="zh"]');
  assert.deepEqual(await ids('.album-goal'),['zh-1','zh-2']);
  await tap('.album-index');
  assert.ok((await ids('.album-city')).includes('zh'));
  await tap('.album-prev');
  await tap('.album-city[data-id="gz"]');
  await layout('guangzhou','city');
  assert.deepEqual(await ids('.album-goal'),['gz-1','gz-2']);
  assert.ok(await E('document.querySelector(".album-wear").disabled && document.querySelectorAll(".album-criterion").length===6'));
  await tap('.album-switch[data-id="fs"]');
  assert.deepEqual(await ids('.album-goal'),['fs-1','fs-2']);
  await tap('.album-help summary');
  assert.ok(await E('document.querySelector(".album-help").open'));
  await tab('general');
  await layout('general','general');
  const first = await ids('.album-goal');
  await tap('.album-next');
  assert.equal(new Set([...first,...await ids('.album-goal')]).size,6);
  await tab('pass');
  assert.ok(await E('document.querySelector(".album-reset").disabled'));
  await layout('pass','pass');
  await tap('.album-empty .album-action');
  await E('CM.Settings.set("theme","light");true');
  await size(820,1180);
  await layout('portrait','index');
  await size(390,844);
  await layout('phone','index');
  await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:310,y:225,id:0}]});
  for (const x of [270,225,175,120,70]) {
    await delay(55);
    await send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:225,id:0}]});
  }
  await delay(150);
  await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await until('!!document.querySelector(\'.album-city[data-id="mo"]\')',3000);
  await delay(450);
  await tap('.album-prev');
  assert.ok((await ids('.album-city')).includes('sz'),await E('document.querySelector(".album-foot").textContent'));
  await tap('.album-city[data-id="sz"]');
  await layout('phone-detail','city');
  await tap('.album-close');
  assert.ok(await E('!CM.game && !CM.Save.latest() && !document.querySelector("dialog.album")'));
  console.log('PASS 25 unique medals, 2 twin-city maps, 6 common goals, locked pass and touch layouts');

  await size(1180,790);
  await tap('.ms2-item[data-id="cd"]');
  await tap('.ms2-stage .map-mode.primary');
  await tap('.diff-go');
  await until('CM.game?.mapId==="cd" && !CM.isLoading() && !CM.game.pending && !CM.game.model.dailyStale && CM.game.model.trafficReady()',180000);
  await E('CM.ui.closeScreen();CM.ui.closePanel(true);CM.ui.clearToasts();CM.ui.clearCelebrations();CM.game.setSpeed(2);true');
  await inGame();
  assert.match(await E('document.querySelector(".album-criterion").textContent'),/0\s*\/\s*3/);
  await tap('.album-close');
  await until('CM.game.speed===2',5000);
  await E('CM.game.setSpeed(0);true');
  console.log('PASS Chengdu menu opens the current city, displays progress and restores the original speed');

  // Only swap the measurement in this isolated tab. Exercise the normal award, pass and storage paths.
  await inGame();
  await run(() => {
    const {game:g,AlbumMetrics:metrics,Album} = CM;
    const original = metrics.measure, base = original(g);
    const stops = ['武侯祠','杜甫草堂','宽窄巷子','IFS 国际金融中心'].map(name => {
      const {id,x,y} = CM.MAPS.cd.data.landmarks.find(l=>l.name===name);
      return {id,x,y,lines:3,flow:110000};
    });
    const network = {lines:3,transfers:4,stops};
    try {
      metrics.measure = () => ({...base,networks:[network],lines:3,stations:4,share:0.21,rides:600000,km:45});
      Album.update(g);
      Album.update(g);
    } finally { metrics.measure = original; }
    CM.ui.clearToasts();
    CM.ui.clearCelebrations();
  });
  assert.match(await E('document.querySelector(".album-total").textContent'),/4\s*\/\s*56/);
  assert.match(await E('document.querySelector(".album-tab[data-tab=index]").textContent'),/1\s*\/\s*25/);
  assert.equal(await E('document.querySelectorAll(".album-goal.earned").length'),2);
  assert.ok(await E('!!document.querySelector(".album-stamp.earned")'));
  await tap('.album-wear[data-id="cd"]');
  assert.equal(await E('CM.Album.view().worn'),'cd');
  await layout('mastered','city');
  await tab('pass');
  await layout('equipped','pass');
  assert.match(await E('document.querySelector(".album-pass-stub").textContent'),/成都/);
  await tap('.album-close');
  assert.equal(await E('CM.game.speed'),0);
  const documentId = async () => (await send('Page.getFrameTree')).frameTree.frame.loaderId;
  const previous = await documentId();
  await send('Page.reload',{ignoreCache:true});
  // Wait for the new document to commit before running any code in its context.
  for (let i=0; i<100 && await documentId()===previous; i++) await delay(100);
  assert.notEqual(await documentId(),previous);
  await maps();
  assert.equal(await E('CM.Album.view().worn'),'cd');
  assert.equal(await E('CM.Album.view().mastered'),1);
  await tab('pass');
  await tap('.album-reset');
  assert.equal(await E('CM.Album.view().worn'),null);
  await tap('.album-wear[data-id="cd"]');
  assert.equal(await E('CM.Album.view().worn'),'cd');
  await tap('.album-close');
  console.log('PASS fixture awards, mastery, pass selection, persistence after reload and default train reset');
}
