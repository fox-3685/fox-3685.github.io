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

async function check(browser,width,admin){
  const page=await browser.newPage({viewport:{width,height:900}});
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
    window.map=map;window.reads=0;window.saves=0;window.loads=0;
    window.FOXLayoutStore={
      load:async()=>{loads++;return {anchor:{x:50,y:70},ents:[{type:'city',x:0,y:0,w:2,name:'Planned'}]};},
      save:async()=>{saves++;}
    };
    window.SB={rpc:async name=>{
      if(name!=='fox_map_snapshot')throw Error(name);
      reads++;return {data:window.map};
    },auth:{onAuthStateChange:fn=>{window.authChange=fn;}}};
  },{admin,map});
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
    assert.equal(await actual.locator('#reset').isVisible(),false);
    assert.equal(await actual.locator('#undo').isVisible(),false);
    assert.equal(await actual.locator('body').evaluate(el=>el.scrollWidth<=innerWidth),true);
    const before=await page.evaluate(()=>localStorage.getItem('fox-layout-v1-owner'));
    await actual.locator('#list .li').first().click();
    await page.keyboard.press('Delete');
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
    assert.equal(await page.evaluate(()=>localStorage.getItem('fox-layout-v1-owner')),before);
    assert.equal(await page.evaluate(()=>loads),1);
    assert.equal(await page.evaluate(()=>saves),0);
    assert.equal(await actual.locator('body').evaluate((el,m)=>window.showFoxMap({...m,revision:3,flags:[m.hq]}),map),false);
    assert.match(await rows(),/X:740 Y:468/);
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
    await page.evaluate(()=>authChange('SIGNED_OUT',null));
    assert.equal(await page.getByRole('button',{name:'Refresh map'}).count(),0);
  }else assert.equal(await page.evaluate(()=>reads),0);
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
    "if(name==='fox_map_snapshot')return Promise.resolve(window.snapshot);log.push(['rpc',name,args]);");
  await page.addInitScript(m=>{window.snapshot={data:{...m,cities:[],flags:[],updatedAt:'2026-12-09T01:51:14Z'}};},map);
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
