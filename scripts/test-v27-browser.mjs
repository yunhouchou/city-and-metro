import {runV27Checks} from './v27-browser-cases.mjs';
// Real Chromium hit-testing in an isolated profile; never opens player storage.
import os from 'node:os';import {fileURLToPath,pathToFileURL} from 'node:url';import fs from 'node:fs/promises';import path from 'node:path';import http from 'node:http';import {spawn} from 'node:child_process';
const candidates=[process.env.CM_BROWSER,'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe','C:/Program Files/Google/Chrome/Application/chrome.exe','/usr/bin/chromium','/usr/bin/google-chrome','/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].filter(Boolean);let browser;for(const p of candidates){try{await fs.access(p);browser=p;break;}catch{}}if(!browser)throw Error('No Chromium browser found. Set CM_BROWSER to its executable path.');
const root=path.resolve(fileURLToPath(new URL(process.env.CM_TEST_DIST?'../dist/':'..',import.meta.url))),tempRoot=os.tmpdir(),task=await fs.mkdtemp(path.join(tempRoot,'city-metro-mobile-')),profile=path.join(task,'profile');await fs.mkdir(profile);const output=process.env.CM_MOBILE_OUTPUT&&path.resolve(process.env.CM_MOBILE_OUTPUT);if(output)await fs.mkdir(output,{recursive:true});
const buildBatchOnly=!!process.env.CM_BUILD_BATCH_ONLY, draftOnly=!!process.env.CM_DRAFT_ONLY;
const passageOnly=!!process.env.CM_PASSAGE_ONLY;
const timeOnly=!!process.env.CM_TIME_ONLY;
const renderOnly=!!process.env.CM_RENDER_ONLY;
const idleOnly=!!process.env.CM_IDLE_ONLY;
const aimOnly=!!process.env.CM_AIM_ONLY;
const difficultyOnly=!!process.env.CM_DIFFICULTY_ONLY;
const albumOnly=!!process.env.CM_ALBUM_ONLY;
const audioUIOnly=!!process.env.CM_AUDIO_UI_ONLY;
const silentCheck=buildBatchOnly||draftOnly||passageOnly||timeOnly||renderOnly||idleOnly||aimOnly||difficultyOnly||albumOnly||audioUIOnly;
const geoFixture=!silentCheck&&process.env.CM_GEO_RECOVERY_ONLY?{faults:new Map([['bj',[503]]]),requests:[]}:null;
async function simulateGeoFailure(url, response) {
  if (silentCheck && /\.(?:wav|mp3|ogg|m4a|aac|flac|opus|webm|aiff?|weba)$/i.test(decodeURIComponent(url.pathname))) {
    response.writeHead(404);
    response.end();
    return true;
  }
  if (!geoFixture) return false;
  const map = /^\/js\/geo_([a-z]+)\.js$/.exec(url.pathname)?.[1];
  if (!map) return false;
  geoFixture.requests.push(url);
  const fault = geoFixture.faults.get(map)?.shift();
  if (fault === 503) {
    response.writeHead(503);
    response.end('Test outage');
    return true;
  }
  if (fault === 'stale') {
    response.writeHead(200, {'Content-Type': 'text/javascript'});
    response.end('window.staleGeoExecuted=true;');
    return true;
  }
  if (fault === 'delay') await new Promise(resolve => setTimeout(resolve, 450));
  return false;
}
const server=http.createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),f=path.resolve(root,'.'+(u.pathname==='/'?'/index.html':decodeURIComponent(u.pathname)));if(!f.startsWith(root+path.sep))throw Error('outside');if(await simulateGeoFailure(u,res))return;const b=await fs.readFile(f);res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.webp':'image/webp','.json':'application/json'})[path.extname(f)]||'application/octet-stream');res.end(b);}catch{res.writeHead(404);res.end();}});await new Promise((r,j)=>server.once('error',j).listen(0,'127.0.0.1',r));
const gameURL='http://127.0.0.1:'+server.address().port+'/';
const edge=spawn(browser,['--headless=new',...(silentCheck?['--mute-audio']:[]),...(process.env.CM_GPU_TEST?['--use-webgpu-adapter=swiftshader','--enable-unsafe-webgpu']:[]),'--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-extensions','--disable-sync','--no-first-run','--no-default-browser-check','--remote-debugging-port=0','--user-data-dir='+profile],{windowsHide:true,stdio:'ignore'}),delay=ms=>new Promise(r=>setTimeout(r,ms));let ws,send;
try{let port;for(let i=0;i<100;i++){try{port=Number((await fs.readFile(path.join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0]);break;}catch{}await delay(100);}if(!port)throw Error('No debug port');const target=await(await fetch('http://127.0.0.1:'+port+'/json/new?'+encodeURIComponent(silentCheck?'about:blank':gameURL),{method:'PUT'})).json();ws=new WebSocket(target.webSocketDebuggerUrl);await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j;});let seq=0;const waiting=new Map(),errors=[];
ws.onclose=()=>{for(const w of waiting.values()){clearTimeout(w.timer);w.bad(Error('Browser closed'));}waiting.clear();};
ws.onmessage=e=>{const m=JSON.parse(e.data);if((process.env.CM_V34_ONLY||process.env.CM_V34_INTERCHANGE) && m.method==='Runtime.consoleAPICalled' && m.params.type==='warning') console.log(m.params.args.map(a=>a.description||a.value).join(' ').slice(0,390));if(m.id){const w=waiting.get(m.id);if(w){clearTimeout(w.timer);waiting.delete(m.id);m.error?w.bad(Error(JSON.stringify(m.error))):w.ok(m.result);}}else if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text);else if(m.method==='Runtime.consoleAPICalled'&&m.params.type==='error')errors.push(m.params.args.map(a=>a.description||a.value).join(' '));};
send=(method,params={})=>new Promise((ok,bad)=>{const id=++seq,timer=setTimeout(()=>{waiting.delete(id);bad(Error('CDP timeout '+method));},90000);waiting.set(id,{ok,bad,timer});ws.send(JSON.stringify({id,method,params}));});
const evaluate=async exp=>{const r=await send('Runtime.evaluate',{expression:exp,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result?.value;};
const until=async(exp,ms=120000)=>{const start=Date.now();while(Date.now()-start<ms){if(await evaluate(exp))return;await delay(150);}throw Error('Wait '+exp+' '+errors.join('\n'));};
const screenshot=async(name)=>{if(output)await fs.writeFile(path.join(output,name+'.png'),Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'));};
await send('Runtime.enable');await send('Page.enable');await send('Emulation.setFocusEmulationEnabled',{enabled:true});await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});await send('Emulation.setTouchEmulationEnabled',{enabled:true});await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
if(silentCheck){
  // Disable sound before scripts load, including the first navigation and every reload.
  await send('Page.addScriptToEvaluateOnNewDocument',{source:`
    Object.defineProperties(window,{AudioContext:{value:undefined},webkitAudioContext:{value:undefined}});
    HTMLMediaElement.prototype.play=()=>Promise.resolve();
    // Test only. The game normally ignores software adapters on the user's device.
    if (${!!process.env.CM_SOFT_WEBGPU} && window.GPUAdapterInfo) {
      Object.defineProperty(GPUAdapterInfo.prototype,'isFallbackAdapter',{get:()=>false});
    }
    const prefs=JSON.parse(localStorage.getItem('cm1.settings')||'{}');
    localStorage.setItem('cm1.settings',JSON.stringify({detail:'simple',mapView:'2d',...prefs,sound:false}));
    // Use the game's canvas terrain in 2D so software WebGL doesn't delay touch events.
    if (!${!!process.env.CM_GPU_TEST}) window.addEventListener('load',()=>{
      if (window.CM?.View3D) CM.View3D.prototype.useGL=false;
    });
  `});
  if(renderOnly||idleOnly)await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
  await send('Page.navigate',{url:gameURL});
}
await until('!!window.CM?.ui&&!!document.querySelector(".start-menu")',30000).catch(e=>{throw Error([e.message,...errors.slice(0,2)].join('\n'))});
if(audioUIOnly){
 // Only test the controls in a browser with both Web Audio entry points disabled.
 await send('Emulation.setDeviceMetricsOverride',{width:1180,height:790,mobile:true,deviceScaleFactor:1});
 await until('!document.getElementById("boot")');
 if(await evaluate('!!window.AudioContext || !!window.webkitAudioContext || CM.Settings.get("sound")'))throw Error('Expected silent test environment');
 await evaluate('CM.ui.showSettings("audio");true');
 const status='document.querySelector(".settings [role=status][data-state]")?.dataset.state';
 await until(status+'==="muted"',5000);
 await screenshot('sound-muted');
 await evaluate('document.querySelector(".settings [data-audio-retry]").click();true');
 if(await evaluate('CM.Settings.get("sound")'))throw Error('Retry unexpectedly changed the saved mute setting');
 await evaluate('document.querySelector(".settings [data-setting=sound]").click();true');
 await evaluate('document.querySelector(".settings [data-audio-retry]").click();true');
 await until(status+'==="unavailable"',5000);
 await screenshot('sound-unavailable');
 console.log('PASS sound status, mute protection and unavailable API fallback');
}else if(albumOnly){
 const {checkAlbum}=await import('./album-browser-cases.mjs');
 await checkAlbum({evaluate,send,until,delay,screenshot});
}else if(difficultyOnly){
 const {checkDifficulty}=await import('./difficulty-browser-cases.mjs');
 await checkDifficulty({evaluate,send,until,delay,screenshot});
}else if(aimOnly){
 const {checkAim}=await import('./aim-browser-cases.mjs');
 await checkAim({evaluate,send,until,delay,screenshot});
}else if(idleOnly){
 const {checkIdle}=await import('./idle-browser-cases.mjs');
 await checkIdle({evaluate,send,until,delay,screenshot});
}else if(renderOnly){
 const {checkRender}=await import('./render-browser-cases.mjs');
 await checkRender({evaluate,send,until,delay,screenshot});
}else if(timeOnly){
 const {checkTime}=await import('./time-browser-cases.mjs');
 await checkTime({evaluate,send,until,delay,screenshot});
}else if(passageOnly){
 const {checkPassage}=await import('./passage-browser-cases.mjs');
 await checkPassage({evaluate,send,until,delay,screenshot});
}else if(draftOnly){
 const {checkDraftResume}=await import('./draft-resume-browser-cases.mjs');
 await checkDraftResume({evaluate,send,until,delay,screenshot});
}else if(buildBatchOnly){
 const {checkBuildBatch}=await import('./build-batch-browser-cases.mjs');
 await checkBuildBatch({evaluate,send,until,screenshot});
}else if(process.env.CM_STARTUP_ONLY){
 const {checkStartup}=await import('./startup-browser-cases.mjs');
 await checkStartup({evaluate,send,until});
}else if(process.env.CM_GENERATE_PREVIEWS){
 if(process.env.CM_TEST_DIST) throw Error('Generate previews in the source tree.');
 const {generatePreviews}=await import('./map-previews.mjs');
 await generatePreviews(evaluate, root);
}else if(process.env.CM_MAP_GESTURES){
 const {checkGestures}=await import('./map-gesture-browser-cases.mjs');
 await checkGestures({evaluate,send,until});
}else if(process.env.CM_V36_ONLY){
 const {checkCities}=await import('./v36-browser-cases.mjs');
 await checkCities({evaluate,until});
}else if(process.env.CM_V35_ONLY){
 const {checkCities}=await import('./v35-browser-cases.mjs');
 await checkCities({evaluate,until});
}else if(process.env.CM_V34_INTERCHANGE){
 const {checkInterchange}=await import('./v34-interchange-browser-cases.mjs');
 await checkInterchange({evaluate,send,until,delay,errors,screenshot});
}else if(process.env.CM_V34_ONLY){
 const {check3D}=await import('./v34-browser-cases.mjs');
 await check3D({evaluate,send,until,delay,errors,screenshot});
}else if(process.env.CM_SAVE_NOTE_ONLY){
  const {checkSaveNote}=await import('./save-note-browser-cases.mjs');
  await checkSaveNote({evaluate,send,until,delay,screenshot});
}else{
await evaluate('CM.Settings.set("autosave",false);CM.Settings.set("sound",false);CM.newGame({map:"bj",mode:"challenge",seed:19900101});true');await until('!CM.isLoading()&&!!CM.game&&!CM.game.pending');await evaluate('CM.ui.closeScreen();CM.ui.closePanel(true);CM.game.setSpeed(0);CM.ui.toasts.replaceChildren();CM.ui.clearCelebrations();true');
if(geoFixture){const{runGeoLoadChecks}=await import('./geo-loader-browser-cases.mjs');await runGeoLoadChecks({E:evaluate,send,until,task,fs,path,geoFixture,localIndex:pathToFileURL(path.join(root,'index.html')).href});}else await runV27Checks({evaluate,send,until,screenshot,delay,task,fs,path});if(output)await fs.copyFile(path.join(task,'report.json'),path.join(output,'report.json'));
}
if(errors.length)throw Error('Browser errors:\n'+[...new Set(errors)].join('\n'));console.log('PASS isolated Edge browser checks');
}catch(error){if(output&&send){try{const shot=await send('Page.captureScreenshot',{format:'png'});await fs.writeFile(path.join(output,'failure.png'),Buffer.from(shot.data,'base64'));}catch{}}throw error;}finally{if(send)await Promise.race([send('Browser.close').catch(()=>{}),delay(1500)]);if(ws)ws.close();edge.kill();server.closeAllConnections();await new Promise(r=>server.close(r));if(path.dirname(task)!==tempRoot||!path.basename(task).startsWith('city-metro-mobile-')||(await fs.lstat(task)).isSymbolicLink())throw Error('Refusing to clean an unexpected profile path');await fs.rm(task,{recursive:true,force:true,maxRetries:6,retryDelay:100});}
