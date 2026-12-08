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
      map.revision++;map.cities[0].x=740;
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.getByRole('button',{name:'Actual map'}).click();
    assert.match(await rows(),/X:740 Y:468/);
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
  }else assert.equal(await page.evaluate(()=>reads),0);
  assert.equal(await page.locator('iframe').count(),1);
  await plan.locator('#list').waitFor();
  assert.match(await plan.locator('#list').innerText(),/Planned/);
  assert.deepEqual(errors,[]);
  await page.close();
}

(async()=>{
  const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||undefined});
  try{
    for(const width of [1150,400])for(const admin of [true,false])await check(browser,width,admin);
    console.log('Layout map sync passed at 1150 and 400 px.');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
