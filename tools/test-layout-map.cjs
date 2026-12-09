/* Run with Node and Playwright. No account, network or database required. */
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const app=read('app.js');
const mount=app.slice(app.indexOf('function mountLayout(){'),app.indexOf('function mountEventGuide'));
const layout=read('layout.html');
const map={revision:1,hq:{x:750,y:470},cities:[{name:'Δ FOX <b>',x:747,y:468}],flags:[{x:753,y:472}]};

function mockMapRpc(name,args){
  if(name==='fox_map_snapshot'){
    reads++;
    return offline?{error:{message:'offline'}}:{data:structuredClone(window.map)};
  }
  if(name!=='fox_map_sync')throw Error(name);
  const batch=args.p_batch;
  writes.push(structuredClone(batch));
  if(rejectWrite)return {error:{message:'Map update rejected',code:'22023'}};
  const names=[...batch.cities,...(batch.removedCities||[])].map(c=>c.name.toLowerCase());
  const moved=[...batch.flags,...(batch.removedFlags||[])];
  const cities=map.cities.filter(c=>!names.includes(c.name.toLowerCase())).concat(batch.cities);
  const flags=map.flags.filter(f=>!moved.some(p=>p.x===f.x&&p.y===f.y)).concat(batch.flags);
  window.map={revision:map.revision+1,hq:batch.hq,cities,flags,updatedAt:new Date().toISOString()};
  if(loseReceipt)window.offline=true;
  return {data:{ok:true,revision:map.revision}};
}

const dirty=frame=>frame.locator('body').evaluate(()=>window.hasFoxMapEdits());
const row=(frame,name)=>frame.locator('#list .li').filter({hasText:name});

async function rename(frame,name,replacement){
  await row(frame,name).click();
  await frame.locator('#selName').fill(replacement);
  await frame.locator('#selSave').click();
}

async function move(frame,x,y){
  await frame.locator('#selX').fill(String(x));
  await frame.locator('#selY').fill(String(y));
  await frame.locator('#selMove').click();
}

async function checkCanvas(page,frame,width){
  const canvas=frame.locator('#map');
  const count=()=>frame.locator('#list .li').count();
  const total=await count();
  await row(frame,/Δ FOX/).click();
  await canvas.scrollIntoViewIfNeeded();
  const box=await canvas.boundingBox();
  const center={x:box.width/2,y:box.height/2};
  if(width>400){
    await page.mouse.move(box.x+center.x,box.y+center.y);
    await page.mouse.down();
    await page.mouse.move(box.x+center.x-70,box.y+center.y,{steps:8});
    await page.mouse.up();
    assert.equal(await dirty(frame),true);
    await frame.locator('#undo').click();
    assert.equal(await dirty(frame),false);
  }
  for(const tool of ['city','flag','building','node','obstacle','hq']){
    await row(frame,/Δ FOX/).click();
    await frame.locator('[data-tool="'+tool+'"]').click();
    const position={x:center.x-105,y:center.y+65};
    if(width===400)await canvas.tap({position});
    else await canvas.click({position});
    assert.equal(await count(),total+1);
    await frame.locator('#undo').click();
    assert.equal(await count(),total);
    await frame.locator('#redo').click();
    assert.equal(await count(),total+1);
    await frame.locator('#undo').click();
    assert.equal(await dirty(frame),false);
  }
  await frame.locator('[data-tool="select"]').click();
}

async function editMap(page,frame,width){
  await row(frame,/FOX HQ/).click();
  assert.equal(await frame.locator('#selDelete').isDisabled(),true);
  await move(frame,760,480);
  assert.match(await row(frame,/FOX HQ/).innerText(),/X:760 Y:480/);
  assert.match(await row(frame,/Δ FOX/).innerText(),/X:740 Y:468/);
  assert.match(await row(frame,/NGT flag/).innerText(),/X:745 Y:475/);
  await frame.locator('#undo').click();
  assert.equal(await dirty(frame),false);
  await checkCanvas(page,frame,width);
  const save=frame.locator('#actualSave');
  const refresh=page.getByRole('button',{name:'Refresh map'});
  const renamed='Corrected <city> Δ';
  await rename(frame,/Δ FOX/,renamed);
  await row(frame,renamed).click();
  await frame.locator('#selAl').selectOption({label:'NGT'});
  await move(frame,750,470);
  assert.match(await row(frame,renamed).innerText(),/X:740 Y:468/);
  await move(frame,744,466);
  assert.match(await row(frame,renamed).innerText(),/X:744 Y:466/);
  await row(frame,/NGT flag/).click();
  await frame.locator('#selDelete').click();
  assert.equal(await row(frame,/NGT flag/).count(),0);
  assert.equal(await dirty(frame),true);
  assert.equal(await page.evaluate(()=>writes.length),0);
  await page.evaluate(()=>{window.offline=true;});
  await refresh.click();
  await row(frame,renamed).waitFor();
  assert.equal(await dirty(frame),true);
  await page.evaluate(()=>{window.offline=false;window.rejectWrite=true;});
  await save.click();
  await page.waitForFunction(()=>writes.length===1);
  assert.equal(await dirty(frame),true);
  assert.deepEqual(await page.evaluate(()=>writes[0]),{
    hq:map.hq,cities:[{name:renamed,x:744,y:466,tag:'NGT'}],flags:[],
    removedCities:[{name:map.cities[0].name}],removedFlags:[{x:745,y:475}]
  });
  // The write commits, then the verification read fails. Retry must recognize the saved map.
  await page.evaluate(()=>{window.rejectWrite=false;window.loseReceipt=true;});
  await save.click();
  await page.waitForFunction(()=>writes.length===2&&offline);
  assert.equal(await dirty(frame),true);
  await page.evaluate(()=>{window.offline=false;window.loseReceipt=false;});
  await save.click();
  await page.waitForFunction(()=>!document.querySelector('iframe[title="Actual map"]').contentWindow.hasFoxMapEdits());
  assert.equal(await page.evaluate(()=>writes.length),2);
  assert.deepEqual(await page.evaluate(()=>map.cities),[{name:renamed,x:744,y:466,tag:'NGT'}]);
  assert.deepEqual(await page.evaluate(()=>map.flags),map.flags);
  await row(frame,renamed).click();
  await frame.locator('#selName').fill('Pending rename');
  assert.equal(await dirty(frame),true);
  await page.evaluate(()=>{map.revision++;map.cities[0].name='From Companion';});
  await refresh.click();
  assert.equal(await frame.locator('#selName').inputValue(),'Pending rename');
  if(await save.isEnabled())await save.click();
  assert.equal(await dirty(frame),true);
  assert.equal(await page.evaluate(()=>writes.length),2);
  page.once('dialog',dialog=>dialog.accept());
  await frame.locator('#actualRevert').click();
  await refresh.click();
  await row(frame,'From Companion').waitFor();
  assert.equal(await dirty(frame),false);
  assert.equal(await frame.locator('body').evaluate(el=>el.scrollWidth<=innerWidth),true);
}

async function checkMapTools(page,frame){
  const code={v:1,a:[750,470],l:{},al:[
    {id:'fox',tag:'FOX',name:'Main',color:'#35c8f5'},
    {id:'ngt',tag:'NGT',name:'Neighbor',color:'#b57bff'}
  ],e:[['hq',-2,-2,'','fox'],['building',-4,2],['node',3,3],
    ['hq',-14,-14,'','ngt'],['obstacle',4,5],['city',3,-7,'Existing player','fox',1,1]]};
  await frame.locator('#importBox').fill('FOXLAYOUT:'+Buffer.from(JSON.stringify(code)).toString('base64'));
  await frame.locator('#importBtn').click();
  await row(frame,/Bear Trap/).waitFor();
  assert.equal(await row(frame,/NGT HQ/).count(),1);
  assert.equal(await row(frame,/Existing player/).getByText('globe').count(),1);
  await frame.locator('#gen0').fill('2');
  await frame.locator('#genBtn').click();
  await frame.locator('#genMsg').getByText(/players/).waitFor();
  await frame.locator('#undo').click();
  await row(frame,/Existing player/).waitFor();
  await frame.locator('#renumBtn').click();
  await frame.locator('#actualSave').click();
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('fox-actual-layout-owner')||'null')?.fixtures.length===4);
  const writes=await page.evaluate(()=>window.writes);
  const sent=writes.at(-1);
  assert.equal(sent.cities[0].name,'Existing player');
  assert.equal(sent.layout,undefined);
  await row(frame,/Bear Trap/).click();
  await move(frame,746,460);
  await frame.locator('#actualSave').click();
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('fox-actual-layout-owner')).fixtures
    .some(p=>p.type==='building'&&p.x===746&&p.y===460));
  assert.equal(await page.evaluate(()=>window.writes.length),writes.length);
  // Reload the actual iframe with the same saved snapshot to emulate reopening the tracker.
  await page.evaluate(()=>document.querySelector('iframe[title="Actual map"]').contentWindow.location.reload());
  await row(frame,/Bear Trap/).getByText(/X:746 Y:460/).waitFor();
  assert.equal(await row(frame,/Existing player/).getByText('globe').count(),1);
  assert.equal(await frame.locator('#actualSave').isDisabled(),true);
}

async function check(browser,width,admin){
  const page=await browser.newPage({viewport:{width,height:900},hasTouch:width===400});
  page.setDefaultTimeout(4000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.hostname!=='fox.test')return route.abort();
    return route.fulfill({contentType:'text/html',body:url.pathname==='/layout.html'?layout:
      '<style>iframe{width:100%;height:720px}</style><section id="p-layout"></section>'});
  });
  await page.goto('https://fox.test/');
  await page.evaluate(({admin,map})=>{
    window.ADMIN=admin;window.U={id:'owner'};window.$=id=>document.getElementById(id);
    window.map=map;window.reads=0;window.saves=0;window.loads=0;window.writes=[];
    window.offline=false;window.rejectWrite=false;window.loseReceipt=false;
    window.FOXLayoutStore={
      load:async()=>{loads++;return {anchor:{x:50,y:70},ents:[{type:'city',x:0,y:0,w:2,name:'Planned'}]};},
      save:async()=>{saves++;}
    };
    window.SB={rpc:async(name,args)=>mockMapRpc(name,args),auth:{onAuthStateChange:fn=>{window.authChange=fn;}}};
  },{admin,map});
  await page.addScriptTag({content:mockMapRpc.toString()});
  await page.addScriptTag({content:read('actual-map.js')});
  await page.addScriptTag({content:mount+';mountLayout();'});
  const plan=page.frameLocator('iframe[title="Alliance layout planner"]');
  await plan.locator('#list').filter({hasText:'Planned'}).waitFor({state:'attached'});
  if(admin){
    const actual=page.frameLocator('iframe[title="Actual map"]');
    await actual.locator('#list').waitFor();
    const rows=()=>actual.locator('#list').innerText();
    assert.match(await rows(),/X:750 Y:470/);
    assert.match(await rows(),/Δ FOX <b>/);
    assert.match(await rows(),/X:747 Y:468/);
    assert.match(await rows(),/X:753 Y:472/);
    assert.equal(await actual.locator('#list b').filter({hasText:'Δ FOX'}).count(),0);
    assert.equal(await actual.locator('#reset').isVisible(),true);
    assert.equal(await actual.locator('#undo').isVisible(),true);
    assert.equal(await actual.locator('body').evaluate(el=>el.scrollWidth<=innerWidth),true);
    const before=await page.evaluate(()=>localStorage.getItem('fox-layout-v1-owner'));
    assert.equal(await actual.locator('#copyLink').isVisible(),true);
    await page.getByRole('button',{name:'Planned layout'}).click();
    await plan.locator('#list').waitFor();
    await page.evaluate(()=>{
      map.revision++;map.cities[0].x=740;map.cities[0].tag='fox';
      map.flags.push({x:745,y:475,tag:'NGT'});
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.getByRole('button',{name:'Actual map'}).click();
    assert.match(await rows(),/X:740 Y:468/);
    assert.match(await rows(),/\[fox\] Δ FOX/);
    assert.match(await rows(),/FOX flag/);
    assert.match(await rows(),/NGT flag/);
    assert.equal(await actual.locator('body').evaluate((el,m)=>window.showFoxMap({...m,revision:3,flags:[m.hq]}),map),false);
    assert.match(await rows(),/X:740 Y:468/);
    await editMap(page,actual,width);
    await checkMapTools(page,actual);
    assert.equal(await page.evaluate(()=>localStorage.getItem('fox-layout-v1-owner')),before);
    assert.equal(await page.evaluate(()=>loads),1);
    assert.equal(await page.evaluate(()=>saves),0);
    await page.evaluate(()=>{
      window.map=null;
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.locator('iframe[title="Actual map"]').waitFor({state:'detached'});
    await page.evaluate(m=>{
      window.map=m;
      document.dispatchEvent(new Event('visibilitychange'));
    },map);
    await actual.locator('#list').waitFor();
    await rename(actual,/Δ FOX/,'Private unsaved edit');
    assert.equal(await dirty(actual),true);
    await page.evaluate(async()=>{
      const store=window.FOXActualStore;
      const before=writes.length;
      authChange('SIGNED_OUT',null);
      if(window.FOXActualStore)throw Error('Map editor remained available after sign-out');
      let refused=false;
      try{await store.save(window.map,window.map);}catch(error){refused=/access/i.test(error.message);}
      if(!refused||writes.length!==before)throw Error('Old map session can still save');
    });
    assert.equal(await page.getByRole('button',{name:'Refresh map'}).count(),0);
  }else{
    assert.equal(await page.evaluate(()=>reads),0);
    assert.equal(await page.evaluate(()=>writes.length),0);
    assert.equal(await page.evaluate(()=>!!window.FOXActualStore),false);
  }
  assert.equal(await page.locator('iframe').count(),1);
  await plan.locator('#list').waitFor();
  assert.match(await plan.locator('#list').innerText(),/Planned/);
  assert.deepEqual(errors,[]);
  await page.close();
}

async function checkSite(browser,width){
  const page=await browser.newPage({viewport:{width,height:900},serviceWorkers:'block'});
  page.setDefaultTimeout(8000);
  const mock=read('tools/mock-supabase.js').replace("log.push(['rpc',name,args]);",
    `if(name==='fox_map_snapshot')return Promise.resolve(structuredClone(window.snapshot));
     if(name==='fox_map_sync'){
       const batch=args.p_batch;
       window.siteWrite=batch;
       window.snapshot.data.cities=batch.cities;
       window.snapshot.data.revision++;
       return Promise.resolve({data:{ok:true,revision:window.snapshot.data.revision}});
     }
     log.push(['rpc',name,args]);`);
  await page.addInitScript(m=>{
    window.snapshot={data:{...m,cities:[],flags:[],updatedAt:'2026-12-09T01:51:14Z'}};
    window.errors=[];
    window.addEventListener('error',event=>window.errors.push(event.message));
  },map);
  await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.href.includes('supabase-js'))return route.fulfill({contentType:'application/javascript',body:mock});
    if(url.hostname!=='fox.test')return route.abort();
    if(url.pathname==='/')return route.fulfill({contentType:'text/html; charset=utf-8',
      body:read('index.html').replace(/ integrity="[^"]*" crossorigin="anonymous"/g,'')});
    const file=path.join(__dirname,'..',decodeURIComponent(url.pathname));
    return fs.existsSync(file)?route.fulfill({path:file}):route.abort();
  });
  await page.goto('https://fox.test/');
  const alliance=page.locator('#category-nav button[data-category="alliance"]');
  await alliance.waitFor();
  await page.evaluate(()=>document.querySelector('#news')?.remove());
  await alliance.click();
  await page.locator('#category-sub button[data-page="layout"]').click();
  const panel=page.locator('#p-layout');
  const refresh=panel.getByRole('button',{name:'Refresh map'});
  await panel.getByText(/Only HQ is on the server/).waitFor();
  await page.evaluate(m=>{window.snapshot={data:{...m,revision:2}};},map);
  await refresh.click();
  await panel.getByText('Cities 1 · Flags 1 · Revision 2').waitFor();
  const actual=panel.frameLocator('iframe[title="Actual map"]');
  await actual.locator('#list').getByText(/Δ FOX/).first().waitFor();
  await actual.locator('canvas').first().waitFor();
  assert.equal(await actual.locator('canvas').first().evaluate(c=>c.width>0&&c.height>0),true);
  await page.evaluate(()=>{window.saved=window.snapshot;window.snapshot={error:{message:'offline'}};});
  await refresh.click();
  await panel.getByText(/Could not check the server map/).waitFor();
  assert.equal(await panel.locator('iframe[title="Actual map"]').count(),0);
  await page.evaluate(()=>{window.snapshot=window.saved;});
  await refresh.click();
  await panel.getByText('Cities 1 · Flags 1 · Revision 2').waitFor();
  await rename(actual,/Δ FOX/,'Corrected city');
  await row(actual,'Corrected city').click();
  const out=path.join(__dirname,'out');
  fs.mkdirSync(out,{recursive:true});
  // Keep the site's sticky navigation above the iframe when capturing the full editor.
  await page.evaluate(()=>window.scrollTo(0,0));
  const clip=await actual.locator('.app').boundingBox();
  await page.screenshot({fullPage:true,clip,path:path.join(out,'map-editor-'+width+'.png')});
  await actual.locator('#actualSave').click();
  await panel.getByText('Cities 1 · Flags 1 · Revision 3').waitFor();
  assert.equal(await dirty(actual),false);
  assert.deepEqual(await page.evaluate(()=>siteWrite.removedCities),[{name:map.cities[0].name}]);
  assert.equal(await page.evaluate(()=>siteWrite.cities[0].name),'Corrected city');
  assert.deepEqual(await page.evaluate(()=>window.errors),[]);
  await page.close();
}

(async()=>{
  const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||undefined});
  try{
    for(const width of [1150,400])for(const admin of [true,false])await check(browser,width,admin);
    for(const width of [1150,400])await checkSite(browser,width);
    console.log('Layout map sync passed at 1150 and 400 px.');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
