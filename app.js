/* FOX Prep Tracker — front end */
(function(){
'use strict';
var siteMove=document.getElementById('site-move');
if(siteMove)siteMove.hidden=location.hostname!=='adrianhuggett.github.io';
var SB=null, U=null, ADMIN=false, R4ED=false, FORTRESS_ACCESS=false, membersLoaded=false, D={items:[],packs:[],contents:{},base:{},settings:{}}, uPacks={};
var timers={}, sync=document.getElementById('sync');
var sortMode='section', sortDir=-1;
/* Which Backpack groups are folded shut, keyed by group name so the state
   survives a re-render and a reload. */
var PACK_FOLD={};
try{ PACK_FOLD=JSON.parse(localStorage.getItem('fox-pack-fold')||'{}')||{}; }catch(err){ PACK_FOLD={}; }
/* Dated snapshots of this member's Have, and the measured Free / day they give. */
var HIST=[], HIST_OK=false, FREE_M={}, HIST_SPAN=0, HIST_SINCE='';
var FREE_MIN_DAYS=3;
/* Daily income drifts as an account grows, so only the latest three months count.
   The database drops older rows on its own; this keeps the maths to the same window. */
var FREE_WINDOW_DAYS=90;
var FOLD={};
try{ FOLD=JSON.parse(localStorage.getItem('fox-fold')||'{}')||{}; }catch(err){ FOLD={}; }
var CURR={GBP:{symbol:'£',rate:1},USD:{symbol:'$',rate:1.27},EUR:{symbol:'€',rate:1.17},
  MUR:{symbol:'Rs',rate:63.4},INR:{symbol:'₹',rate:106},ZAR:{symbol:'R',rate:23.5},
  AUD:{symbol:'A$',rate:1.93},CAD:{symbol:'C$',rate:1.74},PHP:{symbol:'₱',rate:71},
  BRL:{symbol:'R$',rate:7.1},NGN:{symbol:'₦',rate:1950},SGD:{symbol:'S$',rate:1.65}};
var CUR={code:'GBP',symbol:'£',rate:1};
var SVG='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">';
var ICO={
  target:SVG+'<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4.2"/><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none"/><path d="M12 1.6v2.4M12 20v2.4M1.6 12H4M20 12h2.4"/></svg>',
  bars:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M5 20v-6.5"/><path d="M12 20V5"/><path d="M19 20v-9.5"/></svg>',
  coins:SVG+'<ellipse cx="12" cy="6.2" rx="7.6" ry="3.2"/><path d="M4.4 6.2v5.6c0 1.77 3.4 3.2 7.6 3.2s7.6-1.43 7.6-3.2V6.2"/><path d="M4.4 11.8v5.6c0 1.77 3.4 3.2 7.6 3.2s7.6-1.43 7.6-3.2v-5.6"/></svg>',
  box:SVG+'<path d="M20.5 7.7 12 3 3.5 7.7 12 12.4l8.5-4.7Z"/><path d="M3.5 7.7v8.6L12 21l8.5-4.7V7.7"/><path d="M12 12.4V21"/></svg>',
  calendar:SVG+'<rect x="3.2" y="5" width="17.6" height="16" rx="2.4"/><path d="M16 3v4M8 3v4M3.2 10h17.6"/></svg>'
};
function initials(email,name){
  name=(name||'').trim();
  if(name){ var p=name.split(/\s+/); return (p[0].charAt(0)+(p[1]?p[1].charAt(0):'')).toUpperCase(); }
  email=(email||'').trim();
  var loc=email.split('@')[0]||'';
  return (loc.slice(0,2)||'??').toUpperCase();
}
function identifyUser(u){
  if(U&&U.id!==u.id) resetPrivatePreview();
  U=u; $('who').textContent=u.email;
  var av=$('avatar'); if(av) av.textContent=initials(u.email,u.user_metadata&&u.user_metadata.name);
}
function money(v,dp){ return CUR.symbol+fmt(v*CUR.rate,dp===undefined?2:dp); }
/* Torxim baselines are priced in USD; pack prices are held in GBP. Convert the
   USD figure to the GBP base first so money() lands in the user's currency. */
function baseMoney(usd){ return money(usd/((CURR.USD&&CURR.USD.rate)||1.27),1); }
function fillCurrencyInputs(){
  var sel=$('cur-select'), sy=$('cur-symbol'), ra=$('cur-rate');
  if(!sel) return;
  sel.value = CURR[CUR.code] ? CUR.code : 'CUSTOM';
  sy.value = CUR.symbol; ra.value = CUR.rate;
}
function saveCurrency(){
  queue('currency',function(){
    return SB.from('profiles').update({currency_code:CUR.code,currency_symbol:CUR.symbol,currency_rate:n(CUR.rate)}).eq('id',U.id);
  });
}

var toastTimer=null;
/* The header status span is hidden on narrow screens, so anything that actually
   went wrong also goes here, where it is visible at every width and stays put
   until it is dismissed. */
function toast(msg,bad){
  var t=$('toast'), x=$('toast-text');
  if(!t||!x) return;
  x.textContent=msg;
  t.className=bad?'bad':'';
  t.hidden=false;
  clearTimeout(toastTimer);
  if(!bad) toastTimer=setTimeout(function(){ t.hidden=true; },2600);
}
function say(t,warn){
  if(sync){ sync.textContent=t||''; sync.className=warn?'warn':''; }
  if(warn) toast(t,1);
}
/* A load that fails leaves nothing on screen, so say what happened and offer a way back. */
function fatal(title,why){
  var f=$('fatal'); if(!f) return;
  if($('fatal-title')) $('fatal-title').textContent=title;
  if($('fatal-why')) $('fatal-why').textContent=why||'';
  f.hidden=false;
  if($('auth')) $('auth').style.display='none';
  if($('app')) $('app').style.display='none';
  var nv=$('navtabs'); if(nv) nv.style.display='none'; if($('category-nav'))$('category-nav').style.display='none';if($('category-subwrap'))$('category-subwrap').hidden=true;
  if(sync){ sync.textContent=title; sync.className='warn'; }
}
window.onerror=function(m){ say('error: '+String(m).slice(0,80),1); };
window.addEventListener('unhandledrejection',function(e){
  var r=e.reason; say('error: '+String((r&&r.message)||r).slice(0,80),1);
});
function n(v){ v=parseFloat(v); return isFinite(v)?v:0; }
function fmt(v,dp){ if(v===null||v===undefined||v==='') return '—';
  dp=dp||0; if(dp===0&&Math.abs(v-Math.round(v))>1e-9) dp=1;
  return Number(v).toLocaleString('en-GB',{minimumFractionDigits:dp,maximumFractionDigits:dp}); }
function esc(s){ return String(s==null?'':s).replace(/[&<>"]/g,function(c){
  return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]; }); }
function $(id){ return document.getElementById(id); }

/* Seasonal quantities represent purchases during this event, never a monthly rate. */
function moonlightPack(p){ return p.grp==='Moonlight Festival'; }
/* ---------- maths ---------- */
/* Every projection is driven by this date, and nothing in the app can change it,
   so when it runs out or goes missing the app has to say so rather than quietly
   projecting zero days of income. */
function svsInfo(){
  var s=D.settings.next_svs;
  if(!s) return {state:'missing',days:30};
  var d=new Date(s+'T00:00:00');
  if(isNaN(d)) return {state:'missing',days:30};
  var t=new Date(); t.setHours(0,0,0,0);
  var n=Math.round((d-t)/86400000);
  return {state:(n<0?'past':(n===0?'today':'ok')),days:Math.max(0,n),date:s};
}
function days(){ return svsInfo().days; }
function renderSvsWarn(){
  var b=$('svswarn'); if(!b) return;
  var i=svsInfo();
  if(i.state==='ok'||i.state==='today'){ b.hidden=true; return; }
  b.textContent = i.state==='missing'
    ? 'No SvS date is set, so every projection below assumes 30 days of income. Ask Adrian to set the next date.'
    : 'The SvS date (' + i.date + ') has passed, so projections now assume no time left and everything reads as behind. Ask Adrian to set the next date.';
  b.hidden=false;
}
/* ---------- planned exchanges ----------
   What a member plans to trade in the in-game exchange before SvS. It only moves the
   Projected figures: the items given leave the "from" item and the items received are
   added to the "to" item. Once the trade is done in game and Have is updated, the
   planned amount should go back to 0, or it would be counted twice. Stored per member
   in user_exchanges (xid, qty = how many "from" items are given). */
/* give:get is the in-game ratio; limit is the weekly cap shown in game, used as the most
   a member can enter (it caps the number of items given).
   Rows appear under the "to" item, in this order. An item can feed several exchanges:
   every trade that gives it away or brings it in is summed into its figures. */
var EXCH=[
  {id:'charm-g2d',   from:'Charm Guides',      to:'Charm Designs',      give:2,    get:1},
  {id:'charm-d2g',   from:'Charm Designs',     to:'Charm Guides',       give:2,    get:1},
  {id:'plans-amber', from:'Design Plans',      to:'Lunar Amber',        give:10,   get:1,   limit:500},
  {id:'plans-polish',from:'Design Plans',      to:'Polishing Solution', give:1,    get:3,   limit:500},
  {id:'alloy-polish',from:'Hardened Alloy',    to:'Polishing Solution', give:200,  get:1,   limit:500},
  {id:'plans-alloy', from:'Design Plans',      to:'Hardened Alloy',     give:1,    get:300, limit:500},
  {id:'polish-alloy',from:'Polishing Solution',to:'Hardened Alloy',     give:1,    get:50,  limit:1000},
  {id:'polish-plans',from:'Polishing Solution',to:'Design Plans',       give:10,   get:1,   limit:50},
  {id:'alloy-plans', from:'Hardened Alloy',    to:'Design Plans',       give:1000, get:1,   limit:50}];
var EXQ={};
function exchQty(x){ var q=Math.max(0,n(EXQ[x.id])); return x.limit?Math.min(q,x.limit):q; }
function exchLots(x){ return Math.floor(exchQty(x)/x.give); }
function exchGiven(name){
  var d=0;
  EXCH.forEach(function(x){ if(x.from===name) d+=exchLots(x)*x.give; });
  return d;
}
function exchDelta(name){
  var d=0;
  EXCH.forEach(function(x){
    var lots=exchLots(x);
    if(x.to===name) d+=lots*x.get;
    if(x.from===name) d-=lots*x.give;
  });
  return d;
}
async function loadExch(){
  EXQ={};
  try{
    var r=await SB.from('user_exchanges').select('xid,qty');
    if(!r.error) (r.data||[]).forEach(function(x){ EXQ[x.xid]=n(x.qty); });
  }catch(e){}
}
function saveExch(id){
  var q=n(EXQ[id]);
  queue('x'+id,function(){
    return SB.from('user_exchanges').upsert({user_id:U.id,xid:id,qty:q},{onConflict:'user_id,xid'});
  });
}
function exchRow(x,g,state){
  var byName=itemMap(), fi=byName[x.from], ti=byName[x.to];
  if(!fi||!ti) return '';
  var lots=exchLots(x), got=lots*x.get, used=lots*x.give, q=exchQty(x);
  var before=n(fi.have)+freeRate(fi)*days(), given=exchGiven(x.from);
  var warn=used&&given>before?'Your exchanges give away '+fmt(given)+' '+x.from+', more than the '+fmt(before)+' you are projected to have.':
    (q%x.give?'Only multiples of '+x.give+' count; '+(q-used)+' left over.':'');
  return '<tr class="xch" data-state="'+state+'" data-q="'+esc((x.to+' '+x.from+' exchange').toLowerCase())+'" data-gn="'+esc(g)+'">'+
    '<td colspan="9"><div class="xrow">'+
    '<span class="xlab">Exchange</span>'+
    '<span class="xic" title="'+esc(x.from)+'">'+itemIcon(fi)+'</span>'+
    '<input class="xin" type="number" min="0"'+(x.limit?' max="'+x.limit+'"':'')+' step="'+x.give+'" inputmode="numeric" value="'+(q||'')+'" placeholder="0" data-x="'+esc(x.id)+'" aria-label="'+esc(x.from+' to exchange')+'">'+
    '<span class="xarr" aria-hidden="true">&raquo;</span>'+
    '<span class="xic" title="'+esc(x.to)+'">'+itemIcon(ti)+'</span>'+
    '<b class="xgot">+'+fmt(got)+'</b>'+
    '<span class="xmeta">'+fmt(x.give)+':'+fmt(x.get)+(x.limit?' \u00b7 Max '+fmt(x.limit)+'/week':'')+(used?' \u00b7 '+esc(x.from)+' \u2212'+fmt(used):'')+'</span>'+
    '<button type="button" class="xreset" data-xr="'+esc(x.id)+'"'+(q?'':' disabled')+'>Reset</button>'+
    '</div>'+(warn||q?'<div class="xnote'+(warn?' warn':'')+'">'+esc(warn||'Planned, not yet traded. Reset it once you have traded in game and updated Have.')+'</div>':'')+'</td></tr>';
}
document.addEventListener('change',function(e){
  var el=e.target; if(!el.matches||!el.matches('#stock input.xin')) return;
  var v=Math.max(0,Math.floor(n(el.value))), x=null;
  EXCH.forEach(function(y){ if(y.id===el.dataset.x) x=y; });
  if(x&&x.limit&&v>x.limit){ v=x.limit; say('The weekly limit for this exchange is '+fmt(x.limit)+'.',1); }
  EXQ[el.dataset.x]=v; saveExch(el.dataset.x); render();
});
document.addEventListener('click',function(e){
  var b=e.target.closest&&e.target.closest('#stock button.xreset'); if(!b) return;
  EXQ[b.dataset.xr]=0; saveExch(b.dataset.xr); render();
});

function calcItem(it){
  /* The pack number on Things to buy is what has already been bought, and whatever
     those packs delivered is already inside Have. Adding it again would count it
     twice, so the only thing still to come is free income until SvS day. */
  /* Planned exchanges count as if already made: they move Have-based figures
     (progress, remaining) as well as Projected. */
  var have=n(it.have)+exchDelta(it.name), tgt=n(it.target), g=freeRate(it)*days();
  var proj=have+g;
  have=Math.max(have,0);
  return {have:have,tgt:tgt,proj:proj,pct:tgt>0?have/tgt:null,
          raw:tgt>0?Math.max(tgt-have,0):0, left:tgt>0?Math.max(tgt-proj,0):0,
          ok:tgt>0?(proj>=tgt):null};
}
function itemMap(){ var m={}; D.items.forEach(function(i){m[i.name]=i;}); return m; }
function calcPack(p,byName){
  if(moonlightPack(p)) return {best:null,top:[],iv:0,pv:0,verdict:'Event pack',scoreable:false};
  var price=Math.max(n(p.price),0.01), best=null, bv=0, c=D.contents[p.id]||{}, cands=[];
  var scoreable=false;
  Object.keys(c).forEach(function(k){
    if(k==='Gems') return;
    var it=byName[k]; if(!it) return;
    var b=n(D.base[k]); if(!b) return;
    scoreable=true;
    if(calcItem(it).raw<=0) return;
    var v=n(c[k])*b/price; cands.push({k:k,v:v}); if(v>bv){ bv=v; best=k; }
  });
  /* The three strongest items you are still short of, best first (the Best item filter looks at all three). */
  var top=cands.filter(function(x){return x.v>0;}).sort(function(a,b){return b.v-a.v;}).slice(0,3).map(function(x){return x.k;});
  if(best&&top[0]!==best){ top=[best].concat(top.filter(function(k){return k!==best;})).slice(0,3); }
  var pv=n(p.pack_value), iv=bv*100, verdict;
  if(!scoreable){
    if(pv>=150) verdict='Must buy';
    else if(pv>=100) verdict='Worth checking';
    else if(pv>0) verdict='Last resort';
    else verdict='—';
  }
  else if(iv<=0) verdict='—';
  else if(pv>=150&&iv>=120) verdict='Must buy';
  else if(iv>=120) verdict='Item buy';
  else if(pv>=150) verdict='Worth checking';
  else verdict='Last resort';
  return {best:best,top:top,iv:iv,pv:pv,verdict:verdict,scoreable:scoreable};
}
function budget(){ var t=0; D.packs.forEach(function(p){ t+=n(p.price)*n(uPacks[p.id]); }); return t; }

/* ---------- measured free income ----------
   Every time a member saves their Backpack, today's Have is stored alongside how
   many of each pack they have bought so far. Free / day is then

     (sum of the rises in Have between consecutive snapshots  -  what the packs
      bought in between delivered)  /  days

   over the last FREE_WINDOW_DAYS. Each step counts only if it is a rise, so items a
   member spends never cancel the income they earned. Pack items are taken out of
   the rate here and are still counted in Projected, through Have. Until a member has FREE_MIN_DAYS
   of history the starting estimate stored on the item is used instead. */
function todayKey(){
  var d=new Date();
  return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
}
function dayNum(s){ var p=String(s).split('-'); return Math.round(Date.UTC(+p[0],+p[1]-1,+p[2])/864e5); }
function prettyDay(s){
  var p=String(s).split('-'); if(p.length<3) return s;
  return (+p[2])+' '+['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][+p[1]-1];
}
/* Pack counts are stored rather than the items they add up to, and turned into
   items with today's Pack contents. A later correction to a pack's contents then
   applies to both ends of the window alike, instead of reading as a purchase. */
function packCounts(){
  var c={}; Object.keys(uPacks).forEach(function(id){ if(n(uPacks[id])) c[id]=n(uPacks[id]); });
  return c;
}
function packsDelivered(a,b,item){
  var pa=a.packs||{}, pb=b.packs||{}, seen={}, t=0;
  Object.keys(pa).concat(Object.keys(pb)).forEach(function(id){
    if(seen[id]) return; seen[id]=1;
    // A counter reset or correction is not a negative purchase or free income.
    var d=n(pb[id])-n(pa[id]); if(d<=0) return;
    var c=D.contents[id]; if(c&&c[item]) t+=d*n(c[item]);
  });
  // Pack contents use hours; these Backpack items use days.
  if(['General Speedups','Training Speedups','Construction Speedups','Research Speedups',
      'Healing Speedups','Expert Skill Learning Speedups'].indexOf(item)>=0) t/=24;
  return t;
}
function currentSnapshot(){
  var h={}; D.items.forEach(function(it){ h[it.name]=n(it.have); });
  return {day:todayKey(),have:h,packs:packCounts()};
}
function trimHistory(){
  if(!HIST.length) return;
  var cut=dayNum(HIST[HIST.length-1].day)-FREE_WINDOW_DAYS;
  HIST=HIST.filter(function(s){ return dayNum(s.day)>=cut; });
}
function recomputeFree(){
  trimHistory();
  FREE_M={}; HIST_SPAN=0; HIST_SINCE=HIST.length?HIST[0].day:'';
  if(HIST.length<2) return;
  HIST_SPAN=dayNum(HIST[HIST.length-1].day)-dayNum(HIST[0].day);
  /* An item added part-way through starts its own clock at its first snapshot. */
  var steps={};
  HIST.forEach(function(s){
    Object.keys(s.have||{}).forEach(function(k){ (steps[k]=steps[k]||[]).push(s); });
  });
  Object.keys(steps).forEach(function(k){
    var list=steps[k], a=list[0], b=list[list.length-1], span=dayNum(b.day)-dayNum(a.day);
    if(span<FREE_MIN_DAYS) return;
    /* Only rises count: spending never cancels earned income. Each step has its own
       pack deliveries taken out, so a pack can only cancel the rise it came with. */
    var earned=0;
    for(var i=1;i<list.length;i++){
      var rise=n(list[i].have[k])-n(list[i-1].have[k])-packsDelivered(list[i-1],list[i],k);
      if(rise>0) earned+=rise;
    }
    FREE_M[k]={rate:earned/span,span:span,earned:earned,since:a.day,until:b.day};
  });
}
function freeRate(it){ var m=FREE_M[it.name]; return m?m.rate:n(it.free); }
function freeCell(it){
  var m=FREE_M[it.name];
  if(m) return '<span title="'+esc(fmt(m.earned,2)+' / '+plural(m.span,'day')+' ('+m.since+' to '+m.until+')')+'">'+fmt(m.rate,2)+'</span>';
  var v=n(it.free);
  return v?'<span class="mini" title="Starting estimate, used until you have '+FREE_MIN_DAYS+' days of updates">'+fmt(v,2)+'</span>'
          :'<span class="mini">\u2014</span>';
}
function renderFreeNote(){
  var el=$('free-note'); if(!el) return;
  if(!HIST_OK){ el.textContent=''; return; }
  if(Object.keys(FREE_M).length){
    el.textContent='Estimated from recorded stock increases, minus recorded purchases, over '+plural(HIST_SPAN,'day')+
      ' ('+HIST_SINCE+' to '+HIST[HIST.length-1].day+'). Spending, exchanges and corrections can affect this estimate. Hover over a rate to see its calculation.';
  }else{
    el.textContent='Measuring started '+prettyDay(HIST_SINCE||todayKey())+'. Once you have '+FREE_MIN_DAYS+
      ' days of updates, your own measured figure replaces the faded starting estimate.';
  }
}
/* Called on every Backpack or pack-count change. One row per member per day: later
   saves on the same day replace it, so the day's final numbers are what count. */
function noteSnapshot(){
  if(!HIST_OK||!U||!SB) return;
  var s=currentSnapshot(), last=HIST[HIST.length-1];
  if(last&&last.day===s.day) HIST[HIST.length-1]=s;
  else if(!last||last.day<s.day) HIST.push(s);
  else return;
  recomputeFree();
  queue('snap',function(){
    var x=currentSnapshot();
    return SB.from('stock_history').upsert({user_id:U.id,day:x.day,have:x.have,packs:x.packs,
      updated_at:new Date().toISOString()},{onConflict:'user_id,day'});
  });
}
/* Loaded on its own so a missing table only switches measuring off, rather than
   stopping the whole tracker from loading. */
/* ---------- R4 roles ----------
   Who leads each alliance task and who backs them up. Everyone signed in can read
   it; only an admin can change it, and that is enforced by the database's row
   policies, not by what this page shows or hides. */
var R4={members:[],tasks:[],loaded:false,loading:false};
/* An admin reads the same compact table as everyone else; the edit controls only
   appear after switching to editing, so the page is not a wall of boxes. */
var R4_EDIT=false;
var R4_SECTIONS=['Core Administrative Tasks','Leadership and Support',
  'Event, Activity Management & Scheduling','Expansion and Farms'];
var R4_TONE=['coral','orange','gold','good'];
function r4Task(id){ for(var i=0;i<R4.tasks.length;i++) if(R4.tasks[i].id===id) return R4.tasks[i]; return null; }
function r4Name(id){ for(var i=0;i<R4.members.length;i++) if(String(R4.members[i].id)===String(id)) return R4.members[i].name; return ''; }
function r4Msg(html){
  var t=$('r4'); if(!t) return;
  t.querySelector('thead').innerHTML='';
  t.querySelector('tbody').innerHTML='<tr><td class="empty">'+html+'</td></tr>';
}
/* "18:50" or "14:00 / 17:00" in UTC, rewritten in the viewer's own clock. Nothing is
   shown for someone already on UTC, or for text with no time in it. */
function r4Local(s){
  s=String(s||'');
  if(!/\d{1,2}:\d{2}/.test(s)||!new Date().getTimezoneOffset()) return '';
  return s.replace(/(\d{1,2}):(\d{2})/g,function(m,h,mi){
    var d=new Date(); d.setUTCHours(+h,+mi,0,0);
    return String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0');
  });
}
function r4Sections(){
  var out=R4_SECTIONS.slice();
  R4.tasks.forEach(function(t){ if(out.indexOf(t.section)<0) out.push(t.section); });
  return out;
}
function r4Who(t){
  var main=[], help=[];
  R4.members.forEach(function(m){
    var r=t.roles[m.id]; if(r==='main') main.push(m.name); else if(r==='assist') help.push(m.name);
  });
  return {main:main,help:help};
}
function r4In(t,f,label,max){
  return '<input class="r4in" type="text" maxlength="'+max+'" data-r4f="'+f+'" data-t="'+t.id+'" value="'+
    esc(t[f]||'')+'" placeholder="'+esc(label)+'" aria-label="'+esc(label)+'">';
}
function renderR4(){
  var tb=$('r4'); if(!tb||!R4.loaded) return;
  /* Admin edits everything; an R4 editor (named by the admin on Members) only sets the ticks. */
  var adm=!!ADMIN&&R4_EDIT, dots=!!R4ED&&R4_EDIT, M=R4.members, cols=4+M.length+(adm?1:0);
  var eb=$('r4-edit');
  if(eb){ eb.hidden=!R4ED; eb.textContent=R4_EDIT?'Done':'Edit roles'; eb.setAttribute('aria-pressed',String(R4_EDIT)); }
  tb.classList.toggle('adm',dots); tb.classList.toggle('full',adm);
  tb.querySelector('thead').innerHTML='<tr><th>Task</th>'+
    M.map(function(m){ return '<th class="r4m" scope="col">'+esc(m.name)+'</th>'; }).join('')+
    '<th>Frequency</th><th>Remarks</th><th class="num">UTC</th>'+(adm?'<th><span class="sr">Move or remove</span></th>':'')+'</tr>';
  var out=[], open=0, lead={}, help={};
  M.forEach(function(m){ lead[m.id]=0; help[m.id]=0; });
  r4Sections().forEach(function(sec,si){
    var list=R4.tasks.filter(function(t){ return t.section===sec; });
    if(!list.length&&!adm) return;
    out.push('<tr class="r4sec" data-tone="'+(R4_TONE[si]||'ice')+'"><td colspan="'+cols+'"><span class="sw" aria-hidden="true"></span>'+
      esc(sec)+(adm?'<button type="button" class="r4btn r4addt" data-r4="addtask" data-s="'+esc(sec)+'">Add task</button>':'')+'</td></tr>');
    list.forEach(function(t,ti){
      var w=r4Who(t);
  var assigned=w.main.length+w.help.length, coverage=assigned===0?'none':(assigned===1?'single':'');
      if(!w.main.length&&!w.help.length) open++;
      var loc=r4Local(t.time_utc);
      /* On a phone a list of every name says less than "All R4s" does. */
      var all=function(l){ return M.length>1&&l.length===M.length?'All R4s':l.join(', '); };
      var who=(w.main.length?'<span><b>Main</b> '+esc(all(w.main))+'</span>':'')+
              (w.help.length?'<span><b>Assist</b> '+esc(all(w.help))+'</span>':'')+
              (!w.main.length&&!w.help.length?'<span class="r4none">Nobody assigned yet</span>':'');
      var cells=M.map(function(m){
        var r=t.roles[m.id]||'';
        if(r==='main') lead[m.id]++; else if(r==='assist') help[m.id]++;
        var word=r==='main'?'Main':(r==='assist'?'Assist':'not assigned');
        if(dots) return '<td class="r4c"><button type="button" class="r4dot '+r+'" data-r4="cycle" data-t="'+t.id+'" data-m="'+m.id+
          '" aria-label="'+esc(m.name+', '+t.name+': '+word+'. Tap to change')+'"><span class="r4n">'+esc(m.name)+'</span></button></td>';
        return '<td class="r4c">'+(r?'<span class="r4dot '+r+'" role="img" aria-label="'+esc(m.name+': '+word)+'" title="'+esc(m.name+': '+word)+'"></span>':'')+'</td>';
      }).join('');
  out.push('<tr class="r4taskrow'+(coverage?' r4coverage-'+coverage:'')+'" data-q="'+esc((t.name+' '+w.main.join(' ')+' '+w.help.join(' ')+' '+t.remarks).toLowerCase())+'">'+
   '<td class="r4task">'+(adm?r4In(t,'name','Task name',80):esc(t.name))+(coverage?'<span class="r4coverage-label">'+assigned+' R4</span>':'')+'<div class="r4who">'+who+'</div>'+
          ((t.freq||t.remarks)&&!dots?'<div class="r4meta">'+esc([t.freq,t.remarks].filter(Boolean).join(' \u00b7 '))+'</div>':'')+'</td>'+cells+
        '<td class="r4freq">'+(adm?r4In(t,'freq','Frequency',40):esc(t.freq||'—'))+'</td>'+
        '<td class="r4rem">'+(adm?r4In(t,'remarks','Remarks',200):esc(t.remarks||''))+'</td>'+
        '<td class="r4time num'+(t.time_utc||adm?'':' nt')+'">'+(adm?r4In(t,'time_utc','Time in UTC',30):(t.time_utc?esc(t.time_utc):'—'))+
          (loc&&!adm?'<small>'+esc(loc)+' yours</small>':'')+'</td>'+
        (adm?'<td class="r4x">'+
          '<button type="button" class="r4mv" data-r4="up" data-t="'+t.id+'"'+(ti?'':' disabled')+' aria-label="'+esc('Move '+t.name+' up')+'">&#9650;</button>'+
          '<button type="button" class="r4mv" data-r4="down" data-t="'+t.id+'"'+(ti<list.length-1?'':' disabled')+' aria-label="'+esc('Move '+t.name+' down')+'">&#9660;</button>'+
          '<button type="button" class="r4del" data-r4="deltask" data-t="'+t.id+'" aria-label="'+esc('Remove '+t.name)+'">&times;</button></td>':'')+
        '</tr>');
    });
  });
  /* Workload per R4 as cards under the table: the old totals row was a run of
     "11 / 6" pairs that ran together and was hidden on phones. Tapping a card
     searches for that R4. */
  var ld=$('r4-load');
  if(ld){
    var cur=(queries.r4||'').trim().toLowerCase();
    ld.innerHTML=M.length?'<h3>Workload per R4</h3><div class="r4lgrid">'+M.map(function(m){
      var on=cur===String(m.name).toLowerCase();
      return '<button type="button" class="r4lcard" data-r4n="'+esc(m.name)+'" aria-pressed="'+on+'" title="'+esc('Show '+m.name+'\u2019s tasks')+'">'+
        '<span class="r4lname">'+esc(m.name)+'</span>'+
        '<span class="r4lrow"><span class="r4key main" aria-hidden="true"></span>Leads <b>'+lead[m.id]+'</b></span>'+
        '<span class="r4lrow"><span class="r4key assist" aria-hidden="true"></span>Backs up <b>'+help[m.id]+'</b></span></button>';
    }).join('')+'</div>':'';
  }
  tb.querySelector('tbody').innerHTML=out.join('')||'<tr><td class="empty">No tasks yet.</td></tr>';
  if($('r4-count')) $('r4-count').textContent=plural(M.length,'R4')+' · '+plural(R4.tasks.length,'task')+
    (open?' · '+open+' with nobody assigned':'');
  if($('r4-adminhint')) $('r4-adminhint').textContent=adm?' Tap a box to switch between Main, Assist and nobody; text saves when you leave the box.':
    (dots?' Tap a box to switch between Main, Assist and nobody.':'');
  var box=$('r4-admin');
  if(box){
    box.hidden=!adm;
    if(adm) $('r4-mlist').innerHTML=M.map(function(m){
      return '<div class="r4mrow"><input type="text" maxlength="30" data-r4m="'+m.id+'" value="'+esc(m.name)+'" aria-label="'+esc('Rename '+m.name)+'">'+
        '<button type="button" class="r4btn ghost" data-r4="delmem" data-m="'+m.id+'">Remove</button></div>';
    }).join('');
  }
  applyFilters();
}
async function loadR4(force){
  if(R4.loading||(R4.loaded&&!force)) return;
  R4.loading=true;
  if(!R4.loaded) r4Msg('Loading…');
  try{
    var r=await Promise.all([
      SB.from('r4_members').select('*').order('sort').order('id'),
      SB.from('r4_tasks').select('*').order('sort').order('id')]);
    var e=r[0].error||r[1].error;
    if(e){ r4Msg('Could not load the R4 roles — '+esc(e.message)); return; }
    R4.members=r[0].data||[];
    R4.tasks=(r[1].data||[]).map(function(t){ t.roles=t.roles||{}; return t; });
    R4.loaded=true; renderR4();
  }catch(err){ r4Msg('Could not reach the server. Try the tab again.'); }
  finally{ R4.loading=false; }
}
function r4Refocus(sel){ var el=document.querySelector(sel); if(el) el.focus(); }
function r4Cycle(tid,mid){
  var t=r4Task(tid); if(!t) return;
  var cur=t.roles[mid], next=!cur?'main':(cur==='main'?'assist':null), r={};
  Object.keys(t.roles).forEach(function(k){ r[k]=t.roles[k]; });
  if(next) r[mid]=next; else delete r[mid];
  t.roles=r; renderR4();
  r4Refocus('#r4 [data-r4="cycle"][data-t="'+tid+'"][data-m="'+mid+'"]');
  /* One tick at a time on the server, so two people editing different ticks never
     overwrite each other, and an R4 editor can change nothing but the roles. */
  queue('r4r'+tid+'-'+mid,function(){ return SB.rpc('set_r4_role',{task_id:tid,member_id:+mid,new_role:next}); });
}
function r4Field(el){
  var t=r4Task(+el.dataset.t); if(!t) return;
  var f=el.dataset.r4f, v=el.value.trim();
  if(f==='name'&&!v){ el.value=t.name; say('A task needs a name.',1); return; }
  if(t[f]===v) return;
  t[f]=v;
  var patch={}; patch[f]=v;
  queue('r4f'+t.id+f,function(){ return SB.from('r4_tasks').update(patch).eq('id',t.id); });
}
async function r4AddTask(sec){
  var list=R4.tasks.filter(function(t){ return t.section===sec; });
  var sort=list.length?list[list.length-1].sort+1:(R4.tasks.length?R4.tasks[R4.tasks.length-1].sort+10:10);
  say('saving…');
  var r=await SB.from('r4_tasks').insert({section:sec,name:'New task',sort:sort}).select().single();
  if(r.error){ say('Not saved — '+r.error.message,1); return; }
  r.data.roles=r.data.roles||{};
  R4.tasks.push(r.data);
  R4.tasks.sort(function(a,b){ return a.sort-b.sort||a.id-b.id; });
  renderR4(); say('saved');
  var el=document.querySelector('#r4 input[data-r4f="name"][data-t="'+r.data.id+'"]');
  if(el){ el.focus(); el.select(); }
}
/* Moves a task one place within its section. The section is renumbered from its
   lowest sort value, so tasks that share a sort number still end up in order,
   and only the rows whose number changed are saved. */
function r4Move(tid,dir){
  var t=r4Task(tid); if(!t) return;
  var list=R4.tasks.filter(function(x){ return x.section===t.section; });
  var i=list.indexOf(t), j=i+dir;
  if(i<0||j<0||j>=list.length) return;
  var base=list[0].sort;
  list[i]=list[j]; list[j]=t;
  list.forEach(function(x,k){
    var s=base+k; if(x.sort===s) return;
    x.sort=s;
    queue('r4s'+x.id,function(){ return SB.from('r4_tasks').update({sort:s}).eq('id',x.id); });
  });
  R4.tasks.sort(function(a,b){ return a.sort-b.sort||a.id-b.id; });
  renderR4();
  var sel='#r4 [data-r4="'+(dir<0?'up':'down')+'"][data-t="'+tid+'"]';
  var el=document.querySelector(sel);
  r4Refocus(el&&!el.disabled?sel:'#r4 [data-r4="'+(dir<0?'down':'up')+'"][data-t="'+tid+'"]');
}
async function r4DelTask(tid){
  var t=r4Task(tid); if(!t||!window.confirm('Remove "'+t.name+'" from the R4 roles?')) return;
  say('saving…');
  var r=await SB.from('r4_tasks').delete().eq('id',tid);
  if(r.error){ say('Not removed — '+r.error.message,1); return; }
  R4.tasks=R4.tasks.filter(function(x){ return x.id!==tid; });
  renderR4(); say('saved');
}
async function r4AddMember(){
  var el=$('r4-newname'), v=el?el.value.trim():'';
  if(!v){ say('Type the new R4’s name first.',1); return; }
  say('saving…');
  var sort=R4.members.length?R4.members[R4.members.length-1].sort+10:10;
  var r=await SB.from('r4_members').insert({name:v,sort:sort}).select().single();
  if(r.error){ say('Not saved — '+r.error.message,1); return; }
  R4.members.push(r.data); el.value='';
  renderR4(); say('saved');
}
async function r4DelMember(mid){
  var nm=r4Name(mid);
  if(!window.confirm('Remove '+nm+' from the R4 list? Their ticks are cleared from every task.')) return;
  say('saving…');
  var held=R4.tasks.filter(function(t){ return t.roles[mid]; });
  var ops=held.map(function(t){
    var r={}; Object.keys(t.roles).forEach(function(k){ if(k!==String(mid)) r[k]=t.roles[k]; });
    return SB.from('r4_tasks').update({roles:r}).eq('id',t.id).then(function(x){ if(!x.error) t.roles=r; return x; });
  });
  var res=await Promise.all(ops);
  var bad=res.find(function(x){ return x.error; });
  if(bad){ say('Not removed — '+bad.error.message,1); renderR4(); return; }
  var d=await SB.from('r4_members').delete().eq('id',mid);
  if(d.error){ say('Not removed — '+d.error.message,1); renderR4(); return; }
  R4.members=R4.members.filter(function(m){ return String(m.id)!==String(mid); });
  renderR4(); say('saved');
}
function r4Rename(el){
  var mid=+el.dataset.r4m, v=el.value.trim(), m=null;
  R4.members.forEach(function(x){ if(x.id===mid) m=x; });
  if(!m) return;
  if(!v){ el.value=m.name; say('A name cannot be empty.',1); return; }
  if(m.name===v) return;
  m.name=v; renderR4();
  queue('r4m'+mid,function(){ return SB.from('r4_members').update({name:v}).eq('id',mid); });
}
document.addEventListener('click',function(e){
  var b=e.target.closest&&e.target.closest('#p-r4 [data-r4]'); if(!b||!R4ED) return;
  var a=b.getAttribute('data-r4');
  if(a==='edit'){ R4_EDIT=!R4_EDIT; renderR4(); return; }
  if(!R4_EDIT) return;
  if(a!=='cycle'&&!ADMIN) return;
  if(a==='cycle') r4Cycle(+b.dataset.t,b.dataset.m);
  else if(a==='deltask') r4DelTask(+b.dataset.t);
  else if(a==='up'||a==='down') r4Move(+b.dataset.t,a==='up'?-1:1);
  else if(a==='addtask') r4AddTask(b.dataset.s);
  else if(a==='addmem') r4AddMember();
  else if(a==='delmem') r4DelMember(+b.dataset.m);
});
document.addEventListener('change',function(e){
  var el=e.target; if(!ADMIN||!el.matches) return;
  if(el.matches('#p-r4 input[data-r4f]')) r4Field(el);
  else if(el.matches('#p-r4 input[data-r4m]')) r4Rename(el);
});
document.addEventListener('click',function(e){
  var b=e.target.closest&&e.target.closest('#r4-load [data-r4n]'); if(!b) return;
  var s=document.querySelector('input[data-for="r4"]'), nm=b.getAttribute('data-r4n');
  var v=(queries.r4||'').trim().toLowerCase()===nm.toLowerCase()?'':nm;
  queries.r4=v; if(s) s.value=v;
  renderR4();
  var tw=$('r4'); if(v&&tw) tw.scrollIntoView({behavior:'smooth',block:'start'});
});
document.addEventListener('keydown',function(e){
  if(e.key==='Enter'&&e.target.id==='r4-newname'){ e.preventDefault(); r4AddMember(); }
});

/* ---------- what's new ----------
   Newest first. Add an entry with every change members will notice. Each id must be
   new, because the newest id a member has closed is what marks the rest as seen. */
var UPDATES=[
  {"id": "2026-12-09-maptools", "date": "2026-12-09", "title": "Full tools in Actual map", "points": ["The site owner can place Bear Traps and other buildings, generate a layout, and import or export a plan from Actual map. Manually placed buildings and layout settings are saved in the current browser."]},
  {"id": "2026-12-09-mapedit", "date": "2026-12-09", "title": "Edit the actual alliance map", "points": ["The site owner can correct names, alliance tags and positions in Actual map. These edits leave every member’s Planned layout unchanged."]},
  {"id": "2026-12-09-fox-companion-024", "date": "2026-12-09", "title": "FOX Companion 0.24 for Android", "points": ["The site owner can scan overlapping map views and send cities and flags to the Layout Planner in one update. Backpack sync is unchanged."]},
  {"id": "2026-12-09-fox-companion-021", "date": "2026-12-09", "title": "FOX Companion 0.21 for Android", "points": ["Backpack sync is available to every FOX member. Only the site owner can use Map Sync to update HQ, city and flag positions in the Layout Planner."]},
  {"id": "2026-12-09-map", "date": "2026-12-09", "title": "Layout Planner and Fortress rewards", "points": ["Manage your layout and Fortress roster in FOX. Saved plans and member lists are still available. External roster imports have ended."]},
  {id:'2026-12-08-event-guides',date:'2026-12-08',title:'Expanded Event Guide',points:['Search by event, item or tactic in Resources. Each guide includes practical decisions and links to its sources.','Use the shortcuts for common events or jump to the generation timeline.']},
  {id:'2026-12-08-fox-companion-020',date:'2026-12-08',title:'FOX Companion 0.20 for Android',points:["The scanner now looks for shards and widgets for all 19 heroes, including Renee’s widget. Check the counts before saving.","If the scanner misses an item, open Match other tiles, choose the item in your Backpack and enter your total. Tick each manual change before saving."]},
  {id:'2026-12-08-fox-companion-019',date:'2026-12-08',title:'FOX Companion 0.19 for Android',points:['When FOX stock changes during a scan, the app refreshes the current Have values and reopens the review.','Use Keep me signed in to reopen the app without entering your password again.']},
  {id:'2026-12-08-fox-companion',date:'2026-12-08',title:'FOX Companion for Android',points:['Download FOX Companion from Resources or the sign-in page. Sign in to the app with your FOX account to review and sync your Backpack.']},
 {id:"2026-12-07-fc8-packs",date:"2026-12-07",title:"FC8 Gen 6 packs",points:["Open Other items in Pack contents to see rewards without a column."]},
  {id:'2026-12-07-faster-loading',date:'2026-12-07',title:'Faster loading',points:['The site now downloads its pages all at once instead of one after the other, so it opens about three times faster on a slow connection. The tracker also reads its pack lists in parallel, and the planner pictures are much lighter.']},
  {id:'2026-12-07-packs-best-filter',date:'2026-12-07',title:'Things to buy: filter by best item',points:['Choose an item in the Best item list of Things to buy to see only the packs that have it among their three best items for you. The second and third best items now show under the best one.']},
  {id:'2026-12-07-packs-reset',date:'2026-12-07',title:'Things to buy: reset all',points:['A Reset all button in Things to buy sets every bought pack back to 0 (two taps to confirm). Your Backpack is not touched.']},
  {id:'2026-12-06-general-sigils',date:'2026-12-06',title:'Backpack: generic items deduct automatically',points:['The General Expert Sigils and Mythic Hero Shards targets now drop by themselves as you enter each Expert’s own sigils or each hero’s own shards: they only cover what the specific ones do not.']},
  {id:'2026-12-06-backpack-reset',date:'2026-12-06',title:'Backpack: reset to 0',points:['A Reset to 0 button in the Backpack sets every Have, Target and Free / day back to 0 (two taps to confirm). The measured free income is cleared with it; packs you have bought are not touched.']},
{id:'2026-11-30-svs-guide-icons',date:'2026-11-30',title:'SvS Prep Guide icons',points:['Find troops, Lucky Wheel and gathering by their icons in the SvS scoring table.']},
{id:'2026-11-30-svs-prep-guide',date:'2026-11-30',title:'SvS Prep Guide',points:['Open Resources → SvS Prep Guide for Gen 6 and FC8 scoring by day and a copyable alliance chat summary.']},
{id:'2026-11-30-building-targets',date:'2026-11-30',title:'Optional targets in the Buildings planner',points:['Choose No upgrades to keep a building in your plan without adding costs or construction time.']},
  {id:'2026-11-28-canyon-layer-order',date:'2026-11-28',title:'Layer controls in Canyon',points:['Select one or more Canyon map elements, then use Bring to front or Send to back to change their order.']},
  {id:'2026-11-28-canyon-marker-size',date:'2026-11-28',title:'Smaller player markers in Canyon',points:['Player markers are 20% smaller on the Canyon map and in the JPEG export.']},
  {id:'2026-11-28-canyon-planner',date:'2026-11-28',title:'Canyon planner: teams and arrows',points:['Canyon now has four teams. Move players between teams or change their roles in the roster to update their markers across all phases.','Draw curved dotted arrows with a single control point, and adjust the curve with Select.']},
  {id:'2026-11-27-building-time',date:'2026-11-27',title:'Building plans: construction time',points:['Building plans now show construction speedups needed for every selected stage. Save your construction bonuses with your plan to adjust the estimate.','The existing Push to Backpack button now includes your Construction Speedups target.']},
{id:'2026-11-18-new-address',date:'2026-11-18',title:'New website address',points:['The tracker is now at https://fox-3685.github.io/. Sign in with your existing account; your Backpack and saved account data are kept.','Foundry and Canyon plans are saved in your browser for each website address. The old site stays available so you can export your existing plans.']},
{id:'2026-11-15-shards-complete',date:'2026-11-15',title:'All hero shard portraits available',points:['Jeronimo, Wayne, Renee and Ahmose now have their original shard icons. All 19 heroes in the Backpack have their own shard portrait.']},
{id:'2026-11-15-shard-frames',date:'2026-11-15',title:'Consistent hero shard icons',points:['Hero shard icons now share matching frames and sizing on desktop and phone, including Hector and generic shards.']},
{id:'2026-11-15-hero-shards',date:'2026-11-15',title:'Hero shard icons in the Backpack',points:['Hero shards now use compact shard artwork. Fifteen heroes have their own portrait; the remaining four use the Mythic shard icon until their artwork is available.']},
{id:'2026-11-15-foundry-sketch',date:'2026-11-15',title:'Sketch arrows and simpler curves',points:['All Foundry arrows now have a pencil style. Curved dotted arrows use one yellow control point: tap the start, control point and end, then adjust with Select.']},
{id:'2026-11-15-foundry-curves',date:'2026-11-15',title:'Curved dotted arrows in Foundry',points:['Choose Curved dotted (C), tap the start, bend and end, then tap the last point again or press Enter. Drag the points with Select to adjust the curve.']},
{id:'2026-11-15-rounded-targets',date:'2026-11-15',title:'Clearer Backpack targets',points:['Backpack targets display up to two decimal places. Calculations keep their full precision until you edit the value.']},
{id:'2026-11-15-german',date:'2026-11-15',title:'German language available',points:['Choose Deutsch in either language menu. Your choice is remembered on this browser; your data stays unchanged.']},
{id:'2026-11-14-backpack-target-filter',date:'2026-11-14',title:'Focus on Backpack targets',points:['Hide items without targets in the Backpack, then show them again with one click. Your quantities and targets are preserved.']},
{id:'2026-11-14-mobile-layout',date:'2026-11-14',title:'Clearer phone layouts',points:['Smaller gear icons, readable tier selectors, Pets costs that fit the screen, and improved mobile navigation and Fortress sorting.']},
{id:'2026-11-14-torxim-contents',date:'2026-11-14',title:'Pack contents refreshed',points:['Applied 162 content corrections across 57 packs checked against Torxim. Prices, Bought counts, Backpack quantities and targets are unchanged. Unverified variants remain unchanged.']},
{id:'2026-11-14-expert-speedups',date:'2026-11-14',title:'Expert learning speedup targets',points:['Push your Experts plan to the Backpack to include its learning time as an Expert Skill Learning Speedups target. Days, hours and minutes are preserved.']},
 {id:'2026-11-14-gen6-backpack',date:'2026-11-14',title:'Gen 6 resources and widget artwork',points:['Track Wu Ming, Renee and Wayne shards and widgets in your Backpack. Each hero widget now has its own artwork in the Backpack and planner.']},
 {id:'2026-11-14-gen6-widgets',date:'2026-11-14',title:'Gen 6 in the Widgets planner',points:['Plan widget upgrades for Wu Ming, Renee and Wayne in the new Gen 6 tab.']},
 {id:'2026-11-14-hero-icons-small',date:'2026-11-14',title:'Smaller Hero Gear icons',points:['Current and target icons now take up less space.']},
 {id:'2026-11-14-hero-gear-icons',date:'2026-11-14',title:'Current and target Hero Gear icons',points:['Each piece shows its current and target appearance, enhancement and Mastery Forging level.']},
 {id:'2026-11-12-foundry-regular-player',date:'2026-11-12',title:'Foundry player roles',points:['Keep tapping the same player to cycle through the team menu, Lead, Gatherer and regular player.']},
 {id:'2026-11-12-foundry-roster',date:'2026-11-12',title:'Move players between Foundry teams',points:['Tap a player to open the team menu. Tap the same name again for Lead, then Gatherer, then back to the team menu.']},
  {"id":"2026-11-11-state-transfer","date":"2026-11-11","title":"November State Transfer: State #3685 in Group 14","points":["The transfer event runs from November 8 through November 14 (UTC)."]},
  {id:'2026-11-11-fortress-power',date:'2026-11-11',title:'Fortress rewards: power',points:['Each member\'s power is shown in Members and Distribution, and both lists can be sorted by power.']},
  {id:'2026-11-11-fortress-sort',date:'2026-11-11',title:'Fortress rewards: R4/R5 back, and sorting',points:['R4 and R5 are roles again, rated by contribution like R1–R3; only Max gets the per-player maximum. Members and Distribution can be sorted by role or by name.']},
  {id:'2026-11-11-fortress-max',date:'2026-11-11',title:'Fortress rewards: Max role',points:['R4 and R5 no longer get the maximum automatically. Give the Max role to anyone who should receive the per-player maximum; former R4/R5 members start as Max and can be changed.']},
  {id:'2026-11-10-layout-globe',date:'2026-11-10',title:'Layout planner: globe buff',points:['Select a city and tick Globe buff: a dashed yellow square shows the 8 city spots around it that get the damage boost, and each boosted city gets a yellow dot.']},
  {id:'2026-11-10-layout-neighbours',date:'2026-11-10',title:'Layout planner: neighbours stay put',points:['Generate only plans alliances with players on a Bear Trap slider. Set a neighbour\'s traps to 0 and its cities and banners stay exactly where they are.']},
  {id:'2026-11-10-layout-alliances',date:'2026-11-10',title:'Layout planner: any alliance',points:['Add any alliance of the state with its tag, name and colour in the Alliances card, pick it in the toolbar, and its flags and HQ show its tag and colour automatically.']},
  {id:'2026-11-10-layout-account',date:'2026-11-10',title:'Your layout on every device',points:['The Layout planner now saves your layout on your account, so it is there on any phone or computer you sign in on. The layout already in your browser was moved to your account the first time you opened it.']},
  {id:'2026-11-10-layout-legend-phone',date:'2026-11-10',title:'Layout planner: legend and phone view',points:['A legend explains the map colours. On phones the tool buttons sit in one row you can swipe, so they no longer hide the map.']},
  {id:'2026-11-09-foundry-player-roles',date:'2026-11-09',title:'Choose Foundry player roles',points:['Tap a player to choose Player, Rally leader or Loot gatherer. Changing their role also updates their placed markers and battle plan.']},
  {id:'2026-11-09-foundry-team-d',date:'2026-11-09',title:'Team D in the Foundry planner',points:['Add Team D players, use pink markers and routes, and include their assignments in both legions’ plans.']},
  {id:'2026-11-07-chief-gear-badges',date:'2026-11-07',title:'Chief Gear icons show their rank',points:['Chief Gear artwork now shows its colour, stars and T tier. The planner displays both current and target icons, including partial upgrade progress.']},
  {id:'2026-11-07-justus-planner',date:'2026-11-07',title:'Justus in the Experts planner',points:['Plan Justus relationship and skill upgrades under Gen 3, including skill prerequisites, Books of Knowledge and sigil costs. His blue sigil now appears in the Backpack and planner totals.']},
  {id:'2026-11-07-expert-sigil-icons',date:'2026-11-07',title:'Justus in Expert Materials',points:['Track Justus Sigils in your Backpack. Justus and Gareth now have their own artwork.']},
 {id:'2026-11-04-layout-other-flags-jpeg',date:'2026-11-04',title:'Layout planner: other flags and JPEG',points:['Place gray flags for other alliances and keep them in your layout code. Export the full map as a JPEG image.']},
 {id:'2026-11-03-event-playbooks',date:'2026-11-03',title:'Practical event playbooks',points:['Every Event guide entry now has steps for preparation, play, strategy and mistakes to avoid. Icefire Warhymn League includes three formation examples to test against your battle reports.']},
 {id:'2026-11-03-event-guide',date:'2026-11-03',title:'Whiteout Survival event guide',points:['A new Event guide under Resources covers recurring, seasonal and special events through hero Gen 6, with preparation tips and source links.']},
  {id:'2026-11-02-foundry-tools',date:'2026-11-02',title:'Foundry planner: Canyon tools',points:['The Foundry planner now has everything the Canyon planner got: Path and Dotted tools with bends, a dark outline on arrows, a white mask slider, a movable notes box, mouse-wheel zoom, smaller rally leader markers and an editable plan before saving.','The default Foundry teams are updated to the latest Legion 1 sign-ups.']},
  {id:'2026-11-02-halloween-game-news',date:'2026-11-02',title:'Halloween Party news',points:['FOX News now shows the Halloween Party closing dates and the permanent Name Card reward, with a link to the official announcement.']},
  {id:'2026-10-31-canyon-plan-edit',date:'2026-10-31',title:'Canyon planner: edit the plan',points:['In the Canyon planner, the Create plan text can now be edited before saving. The JPEG updates as you type, and Rebuild from map starts again from the map.']},
  {id:'2026-10-31-canyon-zoom',date:'2026-10-31',title:'Canyon planner: zoom',points:['Scroll over the Canyon planner map to zoom in towards the cursor. Drag with the right or middle mouse button to move around, or use the −, + and Fit buttons.','Rally leader markers are 30% smaller so they cover less of the map.']},
  {id:'2026-10-30-canyon-note-move',date:'2026-10-30',title:'Canyon planner: movable notes',points:['The phase notes box in the Canyon planner can be dragged anywhere on the map. A tap still opens it for typing, and its place is saved with the plan.']},
  {id:'2026-10-30-canyon-paths',date:'2026-10-30',title:'Canyon planner: paths with bends',points:['New Path and Dotted tools in the Canyon planner: tap to add bends, tap the last point again or press Enter to finish, and the line ends with an arrowhead.','Select a path to drag any of its points. Colour, size and arrow text work as for straight arrows.','Arrows and paths now have a thin dark outline so they stand out on the map.']},
  {id:'2026-10-29-canyon-white-mask',date:'2026-10-29',title:'Canyon planner: white mask',points:['The Canyon planner has a White mask slider above the map: it fades the map so buildings, arrows and players stand out. Each person keeps their own setting.']},
  {id:'2026-10-29-canyon-planner',date:'2026-10-29',title:'Canyon Clash planner',points:['R4s and admins can plan Canyon Clash on the Lost Canyon map in Alliance → Canyon planner: the same tools as the Foundry planner, with all 94 buildings, the Fortresses and the Frozen Citadel.','Press Our territory to set where FOX starts (Stormrage, Flameguard or Iceguard). Legion 1 and Legion 2 each keep their own plan.']},
  {id:'2026-10-29-layout-planner',date:'2026-10-29',title:'Alliance layout planner',points:['Every member can plan the alliance city layout in Alliance → Layout planner: Bear Traps, HQs, FOX and NGT banners, nodes and cities on the real map, with each city\'s march time to the trap.','Everyone starts from the joint FOX + NGT map (HQs, Bear Traps, banners and nodes) with no cities, and builds from there.','Generate places a chosen number of players as close as possible to each Bear Trap, adds the banners they need and never moves locked items.','Your layout is saved in your own browser and does not change anyone else\'s. Copy layout code to share it with another member.']},
  {id:'2026-10-26-foundry-planner',date:'2026-10-26',title:'Foundry Battle planner',points:['R4s and admins can plan Foundry Battles on the real map in Alliance → Foundry planner: arrows, rally leaders, loot gatherers, building control and notes, phase by phase.','Legion 1 and Legion 2 each have their own plan, and Create plan turns it into a text plan and a JPEG to share.']},
  {id:'2026-10-21-october-game-update-news',date:'2026-10-21',title:'October game update in FOX News',points:['FOX News now summarizes the October 20 game update, including alliance tools, Bear Hunt rewards and upcoming events, with a link to the full announcement.']},
  {id:'2026-10-18-chief-gear-target-icons',date:'2026-10-18',title:'Chief Gear target icons',points:['Each Chief Gear piece now shows the icon for its target rarity, tier, and star level in the upgrade plan.']},
  {id:'2026-10-17-language-picker-position',date:'2026-10-17',hidden:true,title:'Language selector position',points:['The language selector now sits below the overlapping page navigation.']},
  {id:'2026-10-17-hide-fortress-history',date:'2026-10-17',hidden:true,title:'Trim Fortress rewards changelog',points:['Older Fortress rewards implementation notes no longer appear in What’s new.']},
  {id:'2026-10-16-fortress-show-count-filter',date:'2026-10-16',hidden:true,title:'Show Fortress rewards by count',points:['The distribution filter now shows only players with the selected reward count.']},
  {id:'2026-10-16-fortress-reward-count-filter',date:'2026-10-16',hidden:true,title:'Filter Fortress rewards by count',points:['Hide players assigned a chosen reward count in the current distribution view without changing their allocations.']},
  {id:'2026-10-16-fortress-admin-restore',date:'2026-10-16',hidden:true,title:'Restore Fortress rewards access',points:['Site admins can open their saved Fortress rewards drafts again.']},
  {id:'2026-10-16-fortress-alphabetical-allocation',date:'2026-10-16',hidden:true,title:'Alphabetical reward allocation',points:['The player list for each reward pool is sorted alphabetically by name.']},
  {id:'2026-10-16-fortress-r4-access',date:'2026-10-16',hidden:true,title:'Fortress rewards access',points:['The Fortress rewards page is available to accounts with R4 editor access.']},
  {id:'2026-10-16-fortress-contribution',date:'2026-10-16',hidden:true,title:'Contribution in Fortress rewards',points:['Set each R1–R3 member’s contribution from 1 to 4. R4/R5 do not need a rating.','Automatic distribution now weights the remaining rewards by contribution after giving R4/R5 their maximum.']},
  {id:'2026-10-16-fortress-leaders-first',date:'2026-10-16',hidden:true,title:'Leaders first in Fortress rewards',points:['The member list now shows the R5 first, followed by all R4 members. Everyone else keeps their previous order.']},
  {id:'2026-10-16-fortress-member-columns',date:'2026-10-16',hidden:true,title:'Simplified FOX member list',points:['The Fortress rewards member list now shows only the member name, Exclude checkbox, and role.']},

  {id:'2026-10-16-fortress-simple-distribution',date:'2026-10-16',hidden:true,title:'Simpler Fortress rewards distribution',points:['Removed the Participation and Previous rewards columns from the FOX roster.','The automatic proposal gives R4/R5 their maximum first, then splits the remaining rewards evenly among included members.']},

  {id:'2026-10-16-fortress-caps',date:'2026-10-16',hidden:true,title:'Fortress reward limits',points:['Known per-player limits are filled in automatically: one standard chest per Fortress, two per Stronghold, ten 1h Speedups at Fortresses No. 4, 8 and 12, and three Pet Chests at Stronghold No. 1.','Other reward limits remain editable until confirmed in game.']},

  {id:'2026-10-16-fortress-roster',date:'2026-10-16',hidden:true,title:'FOX roster in Fortress rewards',points:['The Fortress rewards page now includes the 97 members shown in the alliance ranking, with their R1–R5 roles and power snapshot.','Find and edit members while keeping existing reward allocations. Ricky Lahey remains excluded from calculations.']},

  {id:'2026-10-16-fortress-leaders',date:'2026-10-16',hidden:true,title:'FOX leaders in Fortress rewards',points:['FOX R5 and R4 leaders are listed in Fortress rewards. Ricky Lahey is visible but excluded from distribution calculations.','Set each reward’s per-player maximum to give R4/R5 their full allocation before distributing the remainder.']},

  {id:'2026-10-16-fortress-rewards',date:'2026-10-16',title:'Fortress rewards planner',points:['Select the fortresses and strongholds controlled this round, then plan their 40 or 100 chests and special rewards for alliance members.','Assign rewards manually or generate a participation or rotation proposal, then copy or download the distribution.']},
  {id:'2026-10-16-widget-generations',date:'2026-10-16',title:'Widget generations in Backpack',points:['Each hero Widget in Backpack now shows its generation beside the item name.']},
  {id:'2026-10-16-sticky-planner-nav',date:'2026-10-16',title:'Planner tabs stay visible',points:['The planner page tabs now stay on screen while you scroll.']},
  {id:'2026-10-16-backpack-fold-all',date:'2026-10-16',title:'Backpack category controls',points:['Expand or collapse all Backpack categories in one click.']},
  {id:'2026-10-16-news-intro',date:'2026-10-16',title:'FOX News',points:['Stay up to date with Whiteout Survival: game updates, developer announcements and key takeaways, all in one place.']},
  {id:'2026-10-16-fox-news',date:'2026-10-16',title:'FOX News',points:['Alliance announcements and selected Whiteout Survival news.']},
  {id:'2026-10-16-building-stages',date:'2026-10-16',title:'Building partial levels corrected',points:['Partial FC level labels now match completed stages. FC 6 · 3/5 to FC 7 counts only the final two stages. Review saved building plans with partial levels.']},
  {id:'2026-10-15-hero-gear-tile',date:'2026-10-15',title:'Hero Gear tile updated',points:['The Hero Gear planner tile now shows an in-game boot without its level badge or card background.']},
  {id:'2026-10-15-more-planner-art',date:'2026-10-15',title:'More planner tiles updated',points:['War Academy, Pets and Chief Gear now show their in-game artwork.']},
  {id:'2026-10-15-experts-tile',date:'2026-10-15',title:'Experts tile updated',points:['The Experts planner tile now shows three Expert portraits together.']},
  {id:'2026-10-15-charms-tile',date:'2026-10-15',title:'Chief Charms tile updated',points:['The Chief Charms planner tile now shows the three charms together.']},
  {id:'2026-10-15-furnace-tile',date:'2026-10-15',title:'Buildings tile updated',points:['The Buildings planner tile now shows a clean Furnace image.']},
  {id:'2026-10-15-widgets-planner',date:'2026-10-15',title:'New Widgets planner',points:['Plan Widgets for all 16 mythic heroes from Gen 1 to 5. Save current and target levels, then review and push each hero’s widget target to Backpack.']},
  {id:'2026-10-15-hero-widgets',date:'2026-10-15',title:'Hero Gear planner simplified',points:['Widget planning was removed from Hero Gear. Totals and SvS points now cover the four gear pieces only.']},
  {id:'2026-10-15-r4-coverage',date:'2026-10-15',title:'R4 assignment gaps highlighted',points:['Tasks with no R4 assigned are red; tasks with exactly one R4 are orange.']},
  {id:'2026-10-14-troops-tile',date:'2026-10-14',title:'Upgrade planner cleaned up',points:['Removed the unavailable Troops tile from All planners.']},
  {id:'2026-10-14-experts-tile',date:'2026-10-14',title:'Experts planner is ready',points:['Removed the duplicate Coming soon tile. Open Experts from All planners to plan relationships, skills, materials and SvS points.']},
  {id:'2026-10-14-pets',date:'2026-10-14',title:'New Pets planner',points:['Plan all 14 pets from current to target level, including advancement materials, Pet Food, unlock requirements and SvS points.','Review and push material targets to Backpack. Pet plans save to your account.']},
  {"id": "2026-10-13-memory", "date": "2026-10-13", "title": "Lighter page loading", "points": ["Hidden tables and upgrade planners now load when opened and refresh only when needed, reducing memory use while updating Backpack."]},
  {"id": "2026-10-13-steel-order", "date": "2026-10-13", "title": "Steel moved beside Fire Crystals", "points": ["The Steel section now appears immediately after Fire Crystal materials in Backpack."]},
  {"id": "2026-10-13-mythic-shards", "date": "2026-10-13", "title": "Mythic hero shards only", "points": ["Hero Shards now shows only the 16 mythic heroes from Gen 1 to 5 and generic Mythic Hero Shards. Hidden epic and rare quantities are preserved."]},
  {id:'2026-10-09-freefix',date:'2026-10-09',title:'Free / day calculation corrected',points:[
    'Reducing or resetting Bought no longer creates artificial free income. Pack speedups are converted from hours to Backpack days before being deducted.',
    'Free / day is an estimate from your recorded stock changes. Hover over a rate to see the counted gain, elapsed days and dates.'
  ]},
  {id:'2026-10-06-experts',date:'2026-10-06',title:'New Experts planner',points:[
    'Upgrade planner now has Experts: plan relationship levels and skills for every Dawn Academy Expert, and see the sigils, Books of Knowledge and SvS points they need.',
    'Push to Backpack sets your Books, each Expert’s own sigils, and the General Expert Sigils needed to cover the rest.']},
  {id:'2026-10-05-svsdate',date:'2026-10-05',title:'The SvS date is now set in the tracker',points:[
    'An admin can change the next SvS date on the Reference tab, so the countdown and every projection stay current.']},
  {id:'2026-10-05-nodays',date:'2026-10-05',title:'Backpack groups no longer show a day',points:[
    'Group names on Backpack, such as Speedups and Chief Gear, no longer end with a Day number.']},
  {id:'2026-10-05-language',date:'2026-10-05',title:'Choose your language',points:[
    'The tracker now speaks Spanish, Turkish and Norwegian. Pick your language from the menu at the top of the page or in the footer.',
    'Item and building names stay as they are in the game. A few texts are still English while the translation grows; tell us if a word looks wrong.']},
  {id:'2026-10-05-steelicon',date:'2026-10-05',title:'Steel has its own icon',points:[
    'Steel now shows its in-game anvil icon on Backpack, in the Export image and in the War Academy planner.']},
  {id:'2026-10-05-export',date:'2026-10-05',title:'Export your Backpack as an image',points:[
    'On Backpack, tap Export to see every item with a target as a small card: icon, what you have, and the target. Green means reached, red means still short.',
    'Save it as an image, copy it, or share it. Behind only shows just the items you still need to close.']},
  {id:'2026-10-05-xchfold',date:'2026-10-05',title:'Phone fix: folded groups hide their exchanges',points:[
    'On phones, folding a Backpack group or searching now hides the exchange rows too, instead of leaving them on screen.']},
  {id:'2026-10-04-fc6packs',date:'2026-10-04',title:'More packs for FC6',points:[
    '130 Torxim offers and reward variants above 100% Pack Value have been added. Early-game-only offers are excluded.',
    'Four existing Pack Values have been reviewed. Torxim values use the FC5-Gen5 reference (SR 46, RSS 25); Torxim has no exact FC6 setting.',
    'The full pack contents catalogue now loads across multiple pages. Your existing Bought counts are unchanged.'
  ]},
  {id:'2026-10-03-charms',date:'2026-10-03',title:'Plan your Chief Charm upgrades',points:[
    'The new Chief Charms tab tracks all 18 charms separately, including partial stages up to level 18.',
    'Review Guide, Design and Jewel Secret costs, then replace the relevant Backpack targets. Your plan is saved to your account.',
    'SvS estimates remain unavailable for unverified charm scores. Material costs are calculated independently.'
  ]},
  {id:'2026-10-03-buildings',date:'2026-10-03',title:'Plan your building upgrades',points:[
    'The new Buildings tab covers eight Fire Crystal buildings and their upgrade stages through FC10.',
    'Save your personal plan, see FC and Refined Fire Crystal costs and estimated SvS points, then review and replace your Backpack targets.',
    'Prerequisites are listed for reference. Add their upgrades to your plan separately.'
  ]},
  {id:'2026-10-02-freeincome',date:'2026-10-02',title:'Free / day no longer drops to zero after you spend',points:[
    'Free / day now adds up only the days your items went up, so spending speedups or other items no longer cancels the income you earned.',
    'Nothing to do: the figures update by themselves the next time you open the tracker.']},
  {id:'2026-10-02-r4load',date:'2026-10-02',title:'R4 workload cards',points:[
    'Under the R4 roles table, a card per R4 shows how many tasks they lead and back up, on phones too.',
    'Tap a card to show only that R4\u2019s tasks; tap it again to show everything.']},
  {id:'2026-09-29-exchmax',date:'2026-09-29',title:'Exchanges follow the weekly limit',points:[
    'Each gear exchange now stops at its in-game weekly limit (shown as Max on the row).']},
  {id:'2026-09-28-exchange2',date:'2026-09-28',title:'Plan your material exchanges',points:[
    'On Backpack, under Charm Designs, Charm Guides, Design Plans, Lunar Amber, Polishing Solution and Hardened Alloy, type how many items you plan to give in each in-game exchange.',
    'Progress, Remaining and Projected include what you receive and take away what you give. An item used in several exchanges counts all of them.',
    'Set each one back to 0 once you have made the trade in game and updated Have.']},
  {id:'2026-09-28-password',date:'2026-09-28',title:'Forgotten passwords',points:[
    'On the sign-in screen, type your email and tap "Forgot your password?". The link in the email brings you back here to choose a new one.',
    'You can also change your password any time under Reference, in "My password".']},
  {id:'2026-09-28-r4order',date:'2026-09-28',title:'R4 tasks can be reordered',points:[
    'Adrian can now move tasks up and down within their section, so the list follows the order that matters.']},
  {id:'2026-09-28-ticks',date:'2026-09-28',title:'Ticks on R4 roles',points:[
    'The R4 roles table now uses tick marks: orange for Main, grey for Assist.']},
  {id:'2026-09-28-r4ed',date:'2026-09-28',title:'R4 editors',points:[
    'Adrian can now let chosen members update who does which R4 task.',
    'If that is you, you will see an Edit roles button on the R4 roles tab. Tap a box to switch between Main, Assist and nobody.']},
  {id:'2026-09-27-r4',date:'2026-09-27',title:'New R4 roles tab',points:[
    'See who leads each alliance task and who backs them up, grouped the same way as our leadership sheet.',
    'Event times are shown in UTC and in your own time.',
    'Search a name to see everything one R4 looks after.']},
  {id:'2026-09-27-freeday',date:'2026-09-27',title:'Free / day is now measured from your own updates',points:[
    'Each time you save your Backpack, the tracker quietly notes your Have for that day. Nobody else can see it.',
    'Free / day comes from how your Have grows over your last 3 months, so it keeps up as your daily income changes.',
    'Items from packs you have bought are taken out, so only free income counts.',
    'Until you have 3 days of updates, you will see your old starting estimate, faded.']},
  {id:'2026-09-27-bought',date:'2026-09-27',title:'Packs are no longer counted twice',points:[
    'The number on Things to buy is now "Bought": the packs you have already bought.',
    'What they gave you is already in your Have, so Projected is now Have plus Free / day until SvS day.',
    'Some items may now show as behind. That is the corrected figure, not a mistake.']},
  {id:'2026-09-23-fold',date:'2026-09-23',title:'Things to buy folds by section',points:[
    'Tap a section or group heading to fold it away. The tracker remembers what you folded.']},
  {id:'2026-09-21-header',date:'2026-09-21',title:'More room on phones',points:[
    'The top bar slides away as you scroll down, and comes straight back when you scroll up a little.']},
  {id:'2026-09-21-art',date:'2026-09-21',title:'Item pictures',points:[
    'Most items now show their in-game picture in the Backpack and on the Dashboard.']}
];
var NEWS_KEY='fox-news-seen';
function newsHtml(list){
  return list.map(function(u){
    return '<article class="nitem"><time datetime="'+esc(u.date)+'">'+esc(prettyDay(u.date)+' '+u.date.slice(0,4))+'</time>'+
      '<h3>'+esc(u.title)+'</h3><ul>'+u.points.map(function(p){ return '<li>'+esc(p)+'</li>'; }).join('')+'</ul></article>';
  }).join('');
}
function markNewsSeen(){ try{ if(UPDATES.length) localStorage.setItem(NEWS_KEY,UPDATES[0].id); }catch(e){} }
function openNews(list){
  list=list.filter(function(u){ return !u.hidden; });
  var d=$('news'); if(!d||!list.length) return;
  $('news-list').innerHTML=newsHtml(list);
  $('news-list').scrollTop=0;
  $('news-all').hidden=list.length>=UPDATES.filter(function(u){ return !u.hidden; }).length;
  if(d.showModal){ if(!d.open) d.showModal(); } else d.setAttribute('open','');
}
function closeNews(){
  var d=$('news'); if(!d) return;
  markNewsSeen();
  if(d.close&&d.open) d.close(); else d.removeAttribute('open');
}
/* Shows only what this member has not closed yet. Someone arriving for the first
   time gets the latest three rather than the whole history. */
var SKIP_NEWS=false;  /* set while a password reset is being finished */
function maybeShowNews(){
  if(!UPDATES.length||SKIP_NEWS) return;
  var seen;
  try{ seen=localStorage.getItem(NEWS_KEY); }catch(e){ return; }  /* no storage: never nag */
  if(seen===UPDATES[0].id) return;
  var i=-1;
  for(var k=0;k<UPDATES.length;k++) if(UPDATES[k].id===seen){ i=k; break; }
  var newest=i>0?UPDATES.slice(0,i):UPDATES.slice(0,3);
  if(!newest.some(function(u){ return !u.hidden; })){ markNewsSeen(); return; }
  openNews(newest);
}
function wireNews(){
  var d=$('news'); if(!d) return;
  $('news-x').addEventListener('click',closeNews);
  $('news-ok').addEventListener('click',closeNews);
  $('news-all').addEventListener('click',function(){ openNews(UPDATES); });
  /* Escape closes a dialog natively; it still counts as having seen it. */
  d.addEventListener('close',markNewsSeen);
  /* A tap on the dimmed backdrop lands on the dialog itself, not on its box. */
  d.addEventListener('click',function(e){ if(e.target===d) closeNews(); });
  if($('news-open')) $('news-open').addEventListener('click',function(){ openNews(UPDATES); });
}

async function loadHistory(){
  HIST=[]; HIST_OK=false;
  try{
    var h=await SB.from('stock_history').select('day,have,packs').eq('user_id',U.id).order('day');
    if(!h.error){
      HIST=(h.data||[]).map(function(r){ return {day:String(r.day).slice(0,10),have:r.have||{},packs:r.packs||{}}; });
      HIST_OK=true;
    }
  }catch(e){}
  recomputeFree();
  /* The first visit starts the clock, so a member does not have to edit anything
     before measuring begins. */
  if(HIST_OK&&!HIST.length&&D.items.length) noteSnapshot();
}
function pcolor(p){ if(p===null) return 'var(--faint)';
  if(p>=1) return 'var(--good)'; if(p>=.75) return 'var(--ice)';
  if(p>=.5) return '#C79A16'; return 'var(--ember)'; }

/* ---------- saving ---------- */
function queue(key,fn){
  clearTimeout(timers[key]); say('saving…');
  timers[key]=setTimeout(function(){
    fn().then(function(r){
      if(r&&r.error){ say('Not saved — check your connection, then change the number again.',1); }
      else say('saved');
    }).catch(function(e){ say('Not saved — check your connection, then change the number again.',1); });
  },500);
}
function saveItem(it,field){
  var patch={}; patch[field]=n(it[field]);
  queue('i'+it.sort+field,function(){
    return SB.from('user_items').update(patch).eq('sort',it.sort).eq('user_id',U.id);
  });
  if(field==='have') noteSnapshot();
  if(field==='have'||field==='target') syncGeneralTargets(it);
}
/* A generic item covers what the specific ones do not: General Expert Sigils for each Expert's own sigils, Mythic Hero
   Shards for each hero's own shards. Its target is the sum of what is still missing of the specific targets, so it goes
   down by itself as the member enters the specific numbers (the Experts planner pushes it with the same rule). */
function heroShardNames(){ return (window.WIDGETS_DATA&&window.WIDGETS_DATA.heroes||[]).map(function(h){return h.name;}); }
function generalGroups(){ return [
  {general:'General Expert Sigils', specific:function(x){return / Sigils$/.test(x.name)&&x.name!=='General Expert Sigils';}},
  {general:'Mythic Hero Shards', specific:function(x){return /Hero Shards/i.test(x.grp||'')&&heroShardNames().indexOf(x.name)!==-1;}}
]; }
function syncGeneralTargets(changed){
  generalGroups().forEach(function(g){
    if(changed&&!g.specific(changed)) return;
    var gen=D.items.find(function(x){return x.name===g.general;}); if(!gen) return;
    var own=D.items.filter(function(x){return g.specific(x)&&n(x.target)>0;}); if(!own.length) return;
    var need=own.reduce(function(sum,x){return sum+Math.max(0,n(x.target)-calcItem(x).have);},0);
    if(need!==n(gen.target)){ gen.target=need; saveItem(gen,'target'); }
  });
}
/* Reset: every Have, Target and Free / day of the member's Backpack goes to 0. The measured free income is cleared too
   (the Have values of the saved days are emptied), otherwise it would keep projecting numbers from the old Backpack.
   Two taps, because nothing brings the numbers back. Packs bought (Packs tab) are not touched. */
var resetArmed={};
/* First tap arms the button for 5 s and says what a second tap will do; returns true on the second tap. */
function armed(btn,label,ask){
  var k=btn.id;
  if(!resetArmed[k]){
    btn.textContent=ask;
    resetArmed[k]=setTimeout(function(){ delete resetArmed[k]; btn.textContent=label; },5000);
    return false;
  }
  clearTimeout(resetArmed[k]); delete resetArmed[k]; btn.textContent=label; return true;
}
async function resetBackpack(btn){
  if(!armed(btn,'Reset to 0','Tap again: set every value to 0')) return;
  btn.disabled=true; say('resetting…');
  try{
    Object.keys(timers).forEach(function(k){ clearTimeout(timers[k]); });  /* a pending save would write the old number back */
    var r=await SB.from('user_items').update({have:0,target:0,free:0}).eq('user_id',U.id);
    if(r.error) throw r.error;
    D.items.forEach(function(it){ it.have=0; it.target=0; it.free=0; });
    if(HIST_OK&&HIST.length){
      var h=await SB.from('stock_history').update({have:{},updated_at:new Date().toISOString()}).eq('user_id',U.id);
      if(h.error) throw h.error;
      HIST.forEach(function(s){ s.have={}; });
    }
    recomputeFree(); render(); say('All values set to 0');
  }catch(e){ say('Reset failed. Reload the page to see what was saved.',1); }
  finally{ btn.disabled=false; }
}
/* Things to buy: every bought quantity goes back to 0 (two taps). The Backpack is not touched, and the free-income
   measure ignores a drop in bought packs, so it does not jump. */
async function resetPacks(btn){
  if(!armed(btn,'Reset all','Tap again: set every pack to 0')) return;
  btn.disabled=true; say('resetting…');
  try{
    Object.keys(timers).forEach(function(k){ if(/^p/.test(k)) clearTimeout(timers[k]); });
    var r=await SB.from('user_packs').update({freq:0}).eq('user_id',U.id);
    if(r.error) throw r.error;
    Object.keys(uPacks).forEach(function(k){ uPacks[k]=0; });
    noteSnapshot(); render(); say('All packs set to 0');
  }catch(e){ say('Reset failed. Reload the page to see what was saved.',1); }
  finally{ btn.disabled=false; }
}
function savePack(id,freq){
  queue('p'+id,function(){
    return SB.from('user_packs').update({freq:n(freq)}).eq('pack_id',id).eq('user_id',U.id);
  });
  noteSnapshot();
}

/* ---------- rendering ---------- */
/* In-game artwork. Unmatched items keep their existing icon. */
var ITEM_ART = {
  "Fire Crystals": "item-fire-crystals.png",
  "Refined Fire Crystals": "item-refined-fire-crystals.png",
  "Fire Crystal Shards": "item-fire-crystal-shards.png",
  "Stamina Cans": "item-stamina-cans.png",
  "General Expert Sigils": "item-general-expert-sigils.png",
  "Ciryl Sigils": "item-ciryl-sigils.png",
  "Agnes Sigils": "item-agnes-sigils.png",
  "Holger Sigils": "item-holger-sigils.png",
  "Romulus Sigils": "item-romulus-sigils.png",
  "Baldur Sigils": "item-baldur-sigils.png",
  "Fabian Sigils": "item-fabian-sigils.png",
  "Valeria Sigils": "item-valeria-sigils.png",
  "Ronne Sigils": "item-ronne-sigils.png",
  "Kathy Sigils": "item-kathy-sigils.png",
  "Gareth Sigils": "item-gareth-sigils.png",
  "Justus Sigils": "item-justus-sigils-v2.png",
  "Books of Knowledge": "item-books-of-knowledge.png",
  "Advanced Wild Marks": "item-advanced-wild-marks.png",
  "Common Wild Marks": "item-common-wild-marks.png",
  "Energizing Potions": "item-energizing-potions.png",
  "Taming Manuals": "item-taming-manuals.png",
  "Strengthening Serum": "item-strengthening-serum.png",
  "Charm Designs": "item-charm-designs.png",
  "Charm Guides": "item-charm-guides.png",
  "Hardened Alloy": "item-hardened-alloy.png",
  "Steel": "item-steel.png",
  "Polishing Solution": "item-polishing-solution.png",
  "Design Plans": "item-design-plans.png",
  "Lunar Amber": "item-lunar-amber.png",
  "Mithril": "item-mithril.png",
  "Essence Stones": "item-essence-stones.png",
  "Mythic Hero Gear": "item-mythic-hero-gear.png",
  "100 Enhancement XP Component": "item-enhancement-xp.png",
  "Enhancement XP Components": "item-enhancement-xp.png",
  "Mythic Hero Shards": "item-mythic-hero-shards.png",
  "Epic Hero Shards": "item-epic-hero-shards.png",
  "Rare Hero Shards": "item-rare-hero-shards.png",
  "Gems": "item-gems.png",
  "General Speedups": "item-general-speedups.png",
  "Training Speedups": "item-training-speedups.png",
  "Construction Speedups": "item-construction-speedups.png",
  "Research Speedups": "item-research-speedups.png",
  "Expert Skill Learning Speedups": "item-expert-skill-learning-speedups.png",
  "Healing Speedups": "item-healing-speedups.png"
};
function itemIcon(it){
  var src=ITEM_ART[it.name];
  var frame=src==='shard-art/hector.webp'||src==='item-mythic-hero-shards.png'?' shard-frame':src==='item-epic-hero-shards.png'?' shard-frame shard-frame-epic':src==='item-rare-hero-shards.png'?' shard-frame shard-frame-rare':'';
  if(!src)return esc(it.icon||'·');
  var art='<img class="item-art'+frame+'" src="'+esc(src)+'" alt="" width="24" height="24" decoding="async">';
  return /^shard-art\/(jeronimo|wayne|renee|ahmose)\.png$/.test(src)?'<span class="shard-crop">'+art+'</span>':art;
}
function inp(val,cls,attrs){
  return '<input class="cell '+(cls||'')+'" type="number" step="any" value="'+
    (val===null||val===undefined?'':val)+'" '+(attrs||'')+'>';
}
function targetDisplay(val){ return val===null||val===undefined?'':Number(n(val).toFixed(2)); }
var widgetGenerations=Object.create(null);
(window.WIDGETS_DATA&&window.WIDGETS_DATA.heroes||[]).forEach(function(hero){
  widgetGenerations[hero.name+' widget']=hero.generation;
  if(hero.icon)ITEM_ART[hero.name+' widget']=hero.icon;
  ITEM_ART[hero.name]=hero.shardIcon||'item-mythic-hero-shards.png';
});
function renderStock(){
  // Keep hidden quantities in memory and snapshots; only narrow the Backpack view.
  var mythicShards=['Mythic Hero Shards'].concat((window.WIDGETS_DATA.heroes||[]).map(function(hero){return hero.name;}));
  function visible(it){ return !/Hero Shards/i.test(it.grp||'') || mythicShards.indexOf(it.name)!==-1; }
  /* Count each group first so its header can say how much of it you have filled in. */
  var stats={};
  D.items.forEach(function(it){
    if(!visible(it)) return;
    var k=it.grp||'';
    if(!stats[k]) stats[k]={n:0,f:0};
    stats[k].n++; if(n(it.have)>0) stats[k].f++;
  });
  var out=[], g=null;
  D.items.forEach(function(it,idx){
    if(!visible(it)) return;
    if(it.grp!==g){
      g=it.grp;
      var st=stats[g]||{n:0,f:0}, pc=st.n?Math.round(st.f/st.n*100):0, open=!FOLD[g];
      out.push('<tr class="grp"><td colspan="9">'+
        '<button class="gtog" type="button" data-gname="'+esc(g)+'" aria-expanded="'+open+'">'+
        '<span class="chev" aria-hidden="true"></span>'+
        '<span class="gname">'+esc(String(g).replace(/\s*\(Day\s*\d+\)\s*$/i,''))+'</span>'+
        '<span class="gmeta"><span class="gbar"><i style="width:'+pc+'%"></i></span>'+
        '<span class="gcount">'+st.f+'/'+st.n+'</span></span></button></td></tr>');
    }
    var c=calcItem(it);
    var state=c.tgt<=0?'none':(c.ok?'met':'behind');
    var pill=c.tgt<=0?'<span class="pill p-na">no target</span>'
      :(c.ok?'<span class="pill p-yes">on track</span>':'<span class="pill p-no">behind</span>');
    var w=c.pct===null?0:Math.max(0,Math.min(100,c.pct*100));
    /* the pill already says "on track"; only the shortfall adds anything */
    var rc=(c.tgt>0 && !c.ok && c.left>0)?fmt(c.left)+' short by SvS day':'';
    var widgetGen=widgetGenerations[it.name];
    out.push('<tr data-state="'+state+'" data-q="'+esc((it.name+(widgetGen?' Gen '+widgetGen:'')).toLowerCase())+'" data-gn="'+esc(g)+'">'+
      '<td class="ic">'+itemIcon(it)+'</td><td class="nm">'+esc(it.name)+(widgetGen?'<span class="stock-gen">Gen '+widgetGen+'</span>':'')+'</td>'+
      '<td data-label="Have">'+inp(it.have,'','data-idx="'+idx+'" data-k="have" aria-label="'+esc(it.name)+' have"')+'</td>'+
      '<td data-label="Target">'+inp(targetDisplay(it.target),'t2','data-idx="'+idx+'" data-k="target" aria-label="'+esc(it.name)+' target"')+'</td>'+
      '<td class="num">'+(c.tgt>0?fmt(c.raw):'<span class="mini">\u2014</span>')+'</td>'+
      '<td><div class="prog"><div class="pbar"><i style="width:'+w.toFixed(1)+'%;background:'+pcolor(c.pct)+'"></i></div>'+
        '<span>'+(c.pct===null?'\u2014':Math.round(c.pct*100)+'%')+'</span></div></td>'+
      '<td class="num">'+freeCell(it)+'</td>'+
      '<td class="num">'+fmt(c.proj)+'</td>'+
      '<td>'+pill+'<div class="rc">'+esc(rc)+'</div></td></tr>');
    EXCH.forEach(function(x){ if(x.to===it.name) out.push(exchRow(x,g,state)); });
  });
  $('stock').querySelector('tbody').innerHTML=out.join('');
}
function packRank(v){ return {'Must buy':4,'Item buy':3,'Worth checking':2,'Last resort':1,'—':0}[v]||0; }
function renderPacks(){
  var byName=itemMap(), out=[], sec=null, grp=null;
  var priceTh=document.querySelector('#packs thead th[data-sort="price"]');
  if(priceTh) priceTh.setAttribute('data-label','Price '+CUR.symbol);
  var VP={'Event pack':'p-pack','Must buy':'p-gold','Item buy':'p-item','Worth checking':'p-pack','Last resort':'p-low','—':'p-na'};
  var list=D.packs.map(function(p,i){ return {p:p,i:i,c:calcPack(p,byName)}; });
  if(sortMode==='section'){
    var sections={}, groups={};
    list.forEach(function(o){
      var s=o.p.sec, g=s+'|'+o.p.grp;
      if(sections[s]===undefined) sections[s]=o.i;
      if(groups[g]===undefined) groups[g]=o.i;
    });
    list.sort(function(a,b){
      return sections[a.p.sec]-sections[b.p.sec] ||
        groups[a.p.sec+'|'+a.p.grp]-groups[b.p.sec+'|'+b.p.grp] || a.i-b.i;
    });
  }
  if(sortMode!=='section'){
    var key=function(o){
      switch(sortMode){
        case 'name':    return o.p.name.toLowerCase();
        case 'price':   return n(o.p.price);
        case 'freq':    return n(uPacks[o.p.id]);
        case 'pv':      return n(o.c.pv);
        case 'iv':      return n(o.c.iv);
        case 'verdict': return packRank(o.c.verdict);
      }
      return 0; };
    list.sort(function(a,b){ var x=key(a),y=key(b);
      if(x<y) return -sortDir; if(x>y) return sortDir; return a.i-b.i; });
  }
  list.forEach(function(o){
    var p=o.p, c=o.c;
    if(sortMode==='section'){
      if(p.sec!==sec){ sec=p.sec; grp=null; out.push('<tr class="sec"><td colspan="8"><button class="gtog" type="button" data-psection="'+esc(sec)+'" aria-expanded="'+(!PACK_FOLD[sec])+'"><span class="chev" aria-hidden="true"></span><span class="gname">'+esc(sec)+'</span></button></td></tr>'); }
      if(p.grp!==grp){ grp=p.grp; out.push('<tr class="grp" data-psection="'+esc(sec)+'"><td colspan="8"><button class="gtog" type="button" data-psection="'+esc(sec)+'" data-pgroup="'+esc(sec+'|'+grp)+'" aria-expanded="'+(!PACK_FOLD[sec+'|'+grp])+'"><span class="chev" aria-hidden="true"></span><span class="gname">'+esc(grp)+'</span></button></td></tr>'); }
    }
    function vb(v,col){ if(!(v>0)) return '<span class="mini">—</span>';
      return '<span class="vbar"><i style="width:'+Math.min(100,v/300*100).toFixed(0)+'%;background:'+col+'"></i></span>'+
             '<span class="mono">'+Math.round(v)+'%</span>'; }
    var k=c.verdict==='Must buy'?'golden':(c.verdict==='Item buy'?'item':(c.verdict==='Worth checking'?'pack':'low'));
    if(n(uPacks[p.id])>0) k+=' buying';
    var occurrence=(p.occurrence||'').split(' · ').map(function(part){ return '<span>'+esc(part)+'</span>'; }).join(' · ');
    if(sortMode!=='section') occurrence=esc(p.grp||'')+(occurrence?' · '+occurrence:'');
    out.push('<tr data-pgroup="'+esc(p.sec+'|'+p.grp)+'" data-psection="'+esc(p.sec)+'" data-state="'+k+'" data-top="'+esc('|'+(c.top||[]).join('|')+'|')+'" data-q="'+esc((p.name+' '+p.grp).toLowerCase())+'">'+
      '<td class="ic">'+esc(p.icon||'·')+'</td>'+
      '<td class="nm">'+esc(p.name)+'<div class="mini">'+
        occurrence+'</div></td>'+
      '<td class="num" data-label="Price '+esc(CUR.symbol)+'">'+fmt(n(p.price)*CUR.rate,2)+'</td>'+
      '<td data-label="Bought">'+inp(uPacks[p.id]||0,'t2','data-pid="'+p.id+'" aria-label="'+esc(p.name)+' packs bought so far'+'"')+(moonlightPack(p)?'<div class="mini">per event</div>':'')+'</td>'+
      '<td data-label="Best item for you">'+(c.best?esc(c.best)+((c.top||[]).length>1?'<div class="mini">Then '+c.top.slice(1).map(esc).join(' · ')+'</div>':''):'<span class="mini">'+(moonlightPack(p)?'Event rewards':(c.scoreable?'—':'contents not priced'))+'</span>')+'</td>'+
      '<td class="num" data-label="Pack value">'+vb(c.pv,'var(--ice)')+'</td>'+
      '<td class="num" data-label="Best item">'+vb(c.iv,'var(--ember)')+'</td>'+
      '<td><span class="pill '+VP[c.verdict]+'">'+esc(c.verdict)+'</span></td></tr>');
  });
  $('packs').querySelector('tbody').innerHTML=out.join('');
  /* Best item filter: one option per item that is among the three best items of at least one pack right now. */
  var bs=$('packs-best');
  if(bs){
    var counts={}; list.forEach(function(o){ (o.c.top||[]).forEach(function(k){ counts[k]=(counts[k]||0)+1; }); });
    var names=Object.keys(counts).sort();
    if(bestFilter&&!counts[bestFilter]) bestFilter='';
    bs.innerHTML='<option value="">Any best item</option>'+names.map(function(nm){
      return '<option value="'+esc(nm)+'"'+(nm===bestFilter?' selected':'')+'>'+esc(nm)+' ('+counts[nm]+')</option>'; }).join('');
    bs.classList.toggle('act',!!bestFilter);
  }
  [].forEach.call(document.querySelectorAll('#packs thead th[data-sort]'),function(th){
    var on=th.getAttribute('data-sort')===sortMode;
    th.setAttribute('aria-sort', on?(sortDir===1?'ascending':'descending'):'none');
    th.innerHTML=th.getAttribute('data-label')+(on?'<i class="arr">'+(sortDir===1?'▲':'▼')+'</i>':'<i class="arr"></i>');
  });
  var b=$('c-section');
  if(b){ var sorted=sortMode!=='section';
    b.setAttribute('aria-pressed',String(!sorted)); b.classList.toggle('act',sorted);
    b.textContent = sorted ? '✕ Reset sort' : 'Grouped by section'; }
}
function renderMatrix(){
  var byName=itemMap();
  var cols=D.items.filter(function(i){ return D.base[i.name]!==undefined; }).map(function(i){ return i.name; });
  D.packs.forEach(function(p){ if(moonlightPack(p)) Object.keys(D.contents[p.id]||{}).forEach(function(k){ if(cols.indexOf(k)<0) cols.push(k); }); });
  var visibleItems=new Set(cols);
  $('matrix').querySelector('thead').innerHTML='<tr><th>Pack</th>'+
    cols.map(function(c){ return '<th class="num">'+esc(c)+'</th>'; }).join('')+'</tr>';
  var out=['<tr class="need"><td>Still short</td>'+cols.map(function(c){
    var it=byName[c], r=it?calcItem(it).raw:0;
    return '<td class="num">'+(r?fmt(r):'<span class="mini">0</span>')+'</td>'; }).join('')+'</tr>'];
  D.packs.forEach(function(p){
    var c=D.contents[p.id]||{};
    var extra=Object.keys(c).filter(function(item){ return !visibleItems.has(item); });
    var details=extra.length?'<details class="pack-extra"><summary>Other items</summary>'+
      extra.map(function(item){ return '<div>'+esc(item)+' × '+fmt(n(c[item]))+'</div>'; }).join('')+'</details>':'';
    out.push('<tr data-q="'+esc((p.name+' '+p.grp).toLowerCase())+'"><td>'+esc(p.name)+
      ' <span class="mini">'+money(n(p.price))+'</span>'+details+'</td>'+
      cols.map(function(col){
        return '<td class="num">'+(c[col]===undefined?'<span class="mini">·</span>':fmt(n(c[col])))+'</td>';
      }).join('')+'</tr>');
  });
  $('matrix').querySelector('tbody').innerHTML=out.join('');
}
function renderRef(){
  var keys=Object.keys(D.base).sort();
  $('baselines').innerHTML=keys.map(function(k){
    return '<div class="frow"><span>'+esc(k)+'</span><b class="mono">'+D.base[k]+'</b></div>'; }).join('');
  $('svsdate').textContent=D.settings.next_svs||'—';
  $('murrate').textContent=D.settings.mur||63.4;
  var se=$('svs-edit'), si=$('svs-input');
  if(se){ se.hidden=!ADMIN; if(ADMIN&&si&&document.activeElement!==si) si.value=D.settings.next_svs||''; }
}
/* Admin only. The database function refuses anyone else, so hiding the control is
   only a convenience; the new date is read back before it is reported as saved. */
function svsMsg(t,warn){ var m=$('svs-msg'); if(!m) return; m.textContent=t||''; m.hidden=!t; m.style.color=warn?'var(--coral)':''; }
async function saveSvsDate(){
  if(!ADMIN||!SB) return;
  var v=String(($('svs-input')||{}).value||'');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(v)||isNaN(new Date(v+'T00:00:00'))){ svsMsg('Choose a valid date.',1); return; }
  svsMsg('Saving…');
  try{
    var r=await SB.rpc('set_next_svs',{new_date:v});
    if(r.error){ svsMsg('Not saved — '+r.error.message,1); return; }
    var back=await SB.from('settings').select('next_svs').eq('id',1).maybeSingle();
    var now=back&&back.data&&back.data.next_svs;
    if(String(now).slice(0,10)!==v){ svsMsg('The server did not keep the new date. Try again.',1); return; }
    D.settings.next_svs=v; render(); svsMsg('Saved.'); say('saved');
  }catch(e){ svsMsg('Could not reach the server. Try again.',1); }
}
/* ---------- members (admin only) ---------- */
function plural(n,w){ return n+' '+w+(n===1?'':'s'); }
function fmtDate(iso){
  if(!iso) return '\u2014';
  var d=new Date(iso); if(isNaN(d)) return '\u2014';
  return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
}
/* One phrase and one colour per member, so the list reads at a glance rather than
   by comparing timestamps. */
function ago(iso){
  if(!iso) return {text:'never',tone:'gone'};
  var t=new Date(iso); if(isNaN(t)) return {text:'never',tone:'gone'};
  var mins=Math.floor((Date.now()-t.getTime())/60000);
  if(mins<0) mins=0;
  if(mins<2) return {text:'just now',tone:'now'};
  if(mins<60) return {text:plural(mins,'minute')+' ago',tone:'now'};
  var hrs=Math.floor(mins/60);
  if(hrs<24) return {text:plural(hrs,'hour')+' ago',tone:'now'};
  var d=Math.floor(hrs/24);
  if(d===1) return {text:'yesterday',tone:'week'};
  if(d<7) return {text:plural(d,'day')+' ago',tone:'week'};
  if(d<30) return {text:plural(Math.floor(d/7),'week')+' ago',tone:'slow'};
  return {text:plural(Math.floor(d/30),'month')+' ago',tone:'gone'};
}
var TONE={now:['p-yes','active today'],week:['p-item','this week'],
          slow:['p-gold','quiet'],gone:['p-na','gone quiet']};
var MEMBERS=[];
function renderMembers(rows){
  var t=$('members'); if(!t) return;
  MEMBERS=rows;
  rows=rows.slice().sort(function(a,b){
    var x=a.last_seen?new Date(a.last_seen).getTime():-1;
    var y=b.last_seen?new Date(b.last_seen).getTime():-1;
    return y-x; });
  var active=0;
  var out=rows.map(function(m){
    var a=ago(m.last_seen), tn=TONE[a.tone];
    if(a.tone==='now'||a.tone==='week') active++;
    /* Emails stay private: they are never fetched for this list. */
    var nm=String(m.name||'').trim()||'Unnamed member';
    return '<tr data-q="'+esc(nm.toLowerCase())+'">'+
      '<td class="nm">'+esc(nm)+
        (m.is_admin?' <span class="pill p-pack">admin</span>':'')+'</td>'+
      '<td class="num up" data-label="Signed up">'+esc(fmtDate(m.created_at))+'</td>'+
      '<td class="num seen" data-label="Last seen">'+esc(a.text)+'</td>'+
      '<td class="st"><span class="pill '+tn[0]+'">'+tn[1]+'</span></td>'+
      '<td class="r4e">'+(m.is_admin?'':'<button type="button" class="chip" data-r4ed="'+esc(m.id)+'" aria-pressed="'+!!m.r4_editor+
        '" aria-label="'+esc(nm+' can edit R4 roles')+'">R4 editor</button>')+'</td></tr>';
  }).join('');
  t.querySelector('tbody').innerHTML=out||'<tr><td colspan="5" class="empty">Nobody has signed up yet.</td></tr>';
  if($('admin-count')) $('admin-count').textContent=plural(rows.length,'member')+' \u00b7 '+active+' active this week';
  applyFilters();
}
function membersMsg(html){
  var t=$('members'); if(t) t.querySelector('tbody').innerHTML='<tr><td colspan="5" class="empty">'+html+'</td></tr>';
}
/* Only the admin can name R4 editors: the server function refuses anyone else. */
document.addEventListener('click',function(e){
  var b=e.target.closest&&e.target.closest('#members [data-r4ed]'); if(!b||!ADMIN) return;
  var id=b.getAttribute('data-r4ed'), m=null;
  MEMBERS.forEach(function(x){ if(String(x.id)===id) m=x; });
  if(!m) return;
  m.r4_editor=!m.r4_editor; b.setAttribute('aria-pressed',String(m.r4_editor));
  queue('r4ed'+id,function(){ return SB.rpc('set_r4_editor',{target:id,on_off:!!m.r4_editor}); });
});
async function loadMembers(force){
  if(!ADMIN) return;
  if(membersLoaded&&!force) return;
  if(!membersLoaded) membersMsg('Loading\u2026');
  try{
    var r=await SB.from('profiles').select('id,name,created_at,last_seen,is_admin,r4_editor');
    if(r.error){ membersMsg('Could not load the member list \u2014 '+esc(r.error.message)); return; }
    membersLoaded=true; renderMembers(r.data||[]);
  }catch(e){ membersMsg('Could not reach the server. Try the tab again.'); }
}
/* The name came from the sign-up form and was never editable afterwards, so a typo
   or an in-game rename was permanent. The account's own metadata stays the source of
   truth: the copy in profiles is refreshed from it on every load. */
function dispMsg(t){ var e=$('dispname-msg'); if(e) e.textContent=t||'\u00a0'; }
function saveDisplayName(){
  var el=$('dispname'); if(!el||!U||!SB) return;
  var v=el.value.trim().slice(0,40);
  if(!v){ dispMsg('Your name cannot be empty.'); return; }
  dispMsg('\u00a0');
  queue('dispname',function(){
    return SB.auth.updateUser({data:{name:v}}).then(function(r){
      if(r&&r.error) return r;
      U.user_metadata=U.user_metadata||{}; U.user_metadata.name=v;
      var av=$('avatar'); if(av) av.textContent=initials(U.email,v);
      membersLoaded=false;
      /* best effort: the admin list reads this copy, but the name is already saved
         on the account even if this table has not been set up yet */
      return SB.from('profiles').update({name:v}).eq('id',U.id)
        .then(function(){ return {error:null}; },function(){ return {error:null}; });
    });
  });
}

/* Everyone stamps their own row on the way in, which is what makes "last seen" work
   with no server-side job. The admin flag is never written from the browser. */
function touchProfile(){
  if(!U||!SB) return;
  var meta=U.user_metadata||{};
  try{
    SB.from('profiles').update({
      name:String(meta.name||'').trim()||null,
      last_seen:new Date().toISOString()}).eq('id',U.id).then(function(){},function(){});
  }catch(e){}
}
/* Asked for on its own so a project without the admin column simply answers "no"
   and the tab stays hidden, rather than breaking the whole load. */
function checkAdmin(profile){
  ADMIN=!!(profile&&profile.is_admin);
  R4ED=ADMIN||!!(profile&&profile.r4_editor);
  FORTRESS_ACCESS=ADMIN||!!(profile&&profile.r4_editor);
  var at=$('tab-admin'); if(at) at.hidden=!ADMIN;
  var ft=$('tab-fortress'); if(ft) ft.hidden=!FORTRESS_ACCESS;
  var fdt=$('tab-foundry'); if(fdt) fdt.hidden=!FORTRESS_ACCESS;
  var cyt=$('tab-canyon'); if(cyt) cyt.hidden=!FORTRESS_ACCESS;
  syncCategories();
  if(R4.loaded) renderR4();
  if($('p-foxnews').classList.contains('on')) window.FOXNews.mount(SB,ADMIN);
  renderRef();
  var pa=$('p-admin'); if(ADMIN&&pa&&pa.classList.contains('on')) loadMembers();
}

/* Private feature access is confirmed by an owner-scoped server row. An admin
   flag only decides whether to ask; it never grants access to the document. */
var privatePreview=null, PRIVATE_PREVIEW_ACCESS=false;
function privatePage(page){return page==='private-profile';}
function resetPrivatePreview(){
  if(privatePreview)privatePreview.dispose();privatePreview=null;PRIVATE_PREVIEW_ACCESS=false;
  var tab=$('tab-private-profile');if(tab)tab.hidden=true;
  var panel=$('p-private-profile');if(panel){panel.replaceChildren();panel.classList.remove('on');}
}
async function checkPrivatePreview(){
  resetPrivatePreview();if(!ADMIN||!U||!window.FOXPrivatePreview)return;
  var owner=U.id;
  var controller=window.FOXPrivatePreview.create({sb:SB,userId:owner,onDenied:function(){
    if(privatePreview!==controller)return;resetPrivatePreview();syncCategories();goCategoryPage('dash');
  }});
  privatePreview=controller;
  var access=await controller.check();
  if(!U||U.id!==owner||privatePreview!==controller)return;
  PRIVATE_PREVIEW_ACCESS=access;$('tab-private-profile').hidden=!access;syncCategories();
}

function renderTop(){
  var withT=0,met=0,sum=0,behind=0;
  D.items.forEach(function(it){ var c=calcItem(it);
    if(c.tgt>0){ withT++; sum+=Math.min(c.have/c.tgt,1); if(c.have>=c.tgt) met++; if(!c.ok) behind++; } });
  var byName=itemMap(), gold=0, marked=0;
  D.packs.forEach(function(p){ if(n(uPacks[p.id])>0) marked++;
    if(calcPack(p,byName).verdict==='Must buy') gold++; });
  var avg=withT?sum/withT:0, bud=budget(), dleft=days();
  var metPct=(withT?met/withT*100:0), avgPct=avg*100;
  $('stats').innerHTML=
    '<div class="stat c-blue"><span class="sicon">'+ICO.target+'</span><span class="lbl">Targets met</span>'+
    '<b>'+met+' / '+withT+'</b><small>'+behind+' behind by SvS day</small>'+
    '<div class="barrow"><div class="bar"><i style="width:'+metPct.toFixed(0)+'%;background:var(--ice)"></i></div>'+
    '<span class="barpct" style="color:var(--ice)">'+Math.round(metPct)+'%</span></div></div>'+
    '<div class="stat c-green"><span class="sicon">'+ICO.bars+'</span><span class="lbl">Average progress</span>'+
    '<b>'+Math.round(avg*100)+'%</b><small>across '+withT+' targets</small>'+
    '<div class="barrow"><div class="bar"><i style="width:'+avgPct.toFixed(0)+'%;background:var(--good)"></i></div>'+
    '<span class="barpct" style="color:var(--good)">'+Math.round(avgPct)+'%</span></div></div>'+
    '<div class="stat c-violet"><span class="sicon">'+ICO.coins+'</span><span class="lbl">Spent so far</span>'+
    '<b>'+money(bud)+'</b><small>'+esc(CUR.code)+'</small></div>'+
    '<div class="stat c-orange"><span class="sicon">'+ICO.box+'</span><span class="lbl">Packs bought</span>'+
    '<b>'+marked+'</b><small>of '+D.packs.length+' &middot; '+gold+' must buy</small></div>'+
    '<div class="stat svs"><span class="lbl">Days to next SvS</span>'+
    '<b>'+dleft+'</b><span class="date">'+ICO.calendar+esc(D.settings.next_svs||'')+'</span></div>';
  $('c-all').textContent='All '+D.items.length;
  $('c-behind').textContent='Behind ('+behind+')';
  $('c-pall').textContent='All '+D.packs.length;
  $('c-gold').textContent='Must buy ('+gold+')';
  $('c-buying').textContent='Bought ('+marked+')';
}
function dbar(pct,col){
  return '<div class="dbar"><i style="width:'+Math.max(1.5,Math.min(100,pct)).toFixed(1)+'%;background:'+col+'"></i></div>'; }
function dashRow(rank,it,c,tone,right,sub){
  return '<li class="drow '+tone+'"><span class="rank">'+rank+'</span>'+
    '<span class="dic">'+itemIcon(it)+'</span>'+
    '<span class="dname">'+esc(it.name)+'<em>'+esc(sub)+'</em></span>'+
    '<span class="dbarwrap">'+dbar(c.pct===null?0:c.pct*100, tone==='up'?'var(--good)':'var(--ember)')+'</span>'+
    '<b class="dval">'+right+'</b></li>'; }
function renderDash(){
  var withT=D.items.map(function(it){ return {it:it,c:calcItem(it)}; }).filter(function(o){ return o.c.tgt>0; });
  /* A target already hit is finished business. Both cards are about what is still
     open, so anything at or past 100% drops out of the ranking entirely. */
  var open=withT.filter(function(o){ return o.c.pct<1; });
  var byPct=open.slice().sort(function(a,b){ return b.c.pct-a.c.pct; });
  var closest=byPct.slice(0,5);
  $('d-top').innerHTML=closest.map(function(o,i){
    return dashRow(i+1,o.it,o.c,'up',Math.round(o.c.pct*100)+'%',fmt(o.c.raw)+' to go'); }).join('')
    || (withT.length?'<li class="dempty">Every target met \u2014 nothing left to close.</li>'
                    :'<li class="dempty">No targets set yet.</li>');
  /* Taking the worst from what the card above did not already show keeps an item
     from appearing as both the best and the worst when few targets are open. */
  var rest=byPct.slice(closest.length);
  $('d-bot').innerHTML=rest.slice().reverse().slice(0,5).map(function(o,i){
    return dashRow(i+1,o.it,o.c,'down',Math.round(o.c.pct*100)+'%',fmt(o.c.raw)+' short'); }).join('')
    || (!withT.length?'<li class="dempty">No targets set yet.</li>'
       :(open.length?'<li class="dempty">Everything still open is listed above.</li>'
                    :'<li class="dempty">Every target met \u2014 nothing left to close.</li>'));
  var gaps=withT.filter(function(o){ return o.c.raw>0 && D.base[o.it.name]; })
    .map(function(o){ return {it:o.it,c:o.c,usd:o.c.raw*n(D.base[o.it.name])}; })
    .sort(function(a,b){ return b.usd-a.usd; }).slice(0,5);
  var mx=gaps.length?gaps[0].usd:1;
  $('d-gap').innerHTML=gaps.map(function(o,i){
    return '<li class="drow down"><span class="rank">'+(i+1)+'</span>'+
      '<span class="dic">'+itemIcon(o.it)+'</span>'+
      '<span class="dname">'+esc(o.it.name)+'<em>'+fmt(o.c.raw)+' short</em></span>'+
      '<span class="dbarwrap">'+dbar(o.usd/mx*100,'var(--violet)')+'</span>'+
      '<b class="dval">'+baseMoney(o.usd)+'</b></li>'; }).join('')
    || '<li class="dempty">Nothing outstanding.</li>';
  var byName=itemMap();
  var buys=D.packs.map(function(p){ return {p:p,c:calcPack(p,byName)}; })
    .filter(function(o){ return o.c.iv>0; }).sort(function(a,b){ return b.c.iv-a.c.iv; }).slice(0,5);
  $('d-buy').innerHTML=buys.map(function(o,i){
    var tone=o.c.verdict==='Must buy'?'p-gold':(o.c.verdict==='Item buy'?'p-item':'p-pack');
    return '<li class="drow"><span class="rank">'+(i+1)+'</span>'+
      '<span class="dname">'+esc(o.p.name)+'<em>'+esc(o.c.best||'')+' · '+money(n(o.p.price))+'</em></span>'+
      '<span class="dbarwrap">'+dbar(Math.min(100,o.c.iv/300*100),'var(--ember)')+'</span>'+
      '<b class="dval">'+Math.round(o.c.iv)+'%</b>'+
      '<span class="pill '+tone+'">'+esc(o.c.verdict)+'</span></li>'; }).join('')
    || '<li class="dempty">Nothing scores yet — set some targets.</li>';
}
function focusKey(el){ if(!el||!el.dataset) return null;
  return [el.dataset.idx,el.dataset.pid,el.dataset.k].join('|'); }
var dirtyPanels={};
function renderActivePanel(){
  if(!U) return;
  var panel=document.querySelector('.panel.on');
  var page=panel?panel.id.replace(/^p-/,''):'dash';
  if(!dirtyPanels[page]) return;
  delete dirtyPanels[page];
  var views={dash:renderDash,stock:renderStock,packs:renderPacks,matrix:renderMatrix,ref:renderRef};
  if(views[page]) views[page]();
  var planners={
    buildings:[buildingPlanner,buildingOwner,mountBuildings],
    charms:[charmPlanner,charmOwner,mountCharms],
    gear:[gearPlanner,gearOwner,mountGear],
    war:[warPlanner,warOwner,mountWar],
    pets:[petsPlanner,petsOwner,mountPets],
    widgets:[widgetsPlanner,widgetsOwner,mountWidgets],
    hero:[heroPlanner,heroOwner,mountHero],
    experts:[expertsPlanner,expertsOwner,mountExperts]
  };
  var planner=planners[page];
  if(planner){
    if(!planner[0] || planner[1]!==U.id) planner[2]();
    else planner[0].refresh();
  }
  applyFilters(); bind();
}
function render(){
  // Defer hidden tables and planners until their tab is opened.
  ['dash','stock','packs','matrix','ref','buildings','charms','gear','war','hero','experts','pets','widgets'].forEach(function(p){dirtyPanels[p]=true;});
  var key=focusKey(document.activeElement);
  renderSvsWarn(); renderFreeNote(); renderTop(); renderActivePanel();
  if(key){ var a=document.querySelectorAll('input.cell');
    for(var i=0;i<a.length;i++) if(focusKey(a[i])===key){ a[i].focus(); break; } }
}
function bind(){
  [].forEach.call(document.querySelectorAll('input.cell'),function(el){
    if(el.__b) return; el.__b=1;
    var lastValue=el.value;
    function commit(){
      try{
        if(el.dataset.idx!==undefined){
        // Focusing a rounded display must not overwrite the precise stored value.
        if(el.value===lastValue) return;
          var it=D.items[+el.dataset.idx]; it[el.dataset.k]=n(el.value); saveItem(it,el.dataset.k);
        lastValue=el.value;
        } else if(el.dataset.pid!==undefined){
          var selected=D.packs.find(function(p){return String(p.id)===el.dataset.pid;});
          var qty=n(el.value); if(selected&&moonlightPack(selected)){ qty=Math.max(0,Math.floor(qty)); if(/Lunar Blessing|Everbright Moon/.test(selected.name)) qty=Math.min(1,qty); el.value=qty; }
          uPacks[el.dataset.pid]=qty; savePack(el.dataset.pid,qty);
        }
      }catch(e){ say('That change did not go through. Try typing it again.',1); }
    }
    el.addEventListener('input',commit);
    el.addEventListener('blur',commit);
    el.addEventListener('change',function(){ commit(); render(); });
  });
}

/* ---------- filters / tabs ---------- */
var filters={stock:'all',packs:'all'}, queries={stock:'',packs:'',matrix:'',members:'',r4:''}, bestFilter='';
function applyFilters(){
  var targetToggle=$('stock-target-toggle');
  if(targetToggle){
    var targetsOnly=filters.stock==='targeted';
    targetToggle.setAttribute('aria-pressed',String(targetsOnly));
    targetToggle.textContent=targetsOnly?'Show items without targets':'Hide items without targets';
  }
  ['stock','packs','matrix','members','r4'].forEach(function(id){
    var t=$(id); if(!t) return;
    var f=filters[id]||'all', q=(queries[id]||'').trim().toLowerCase();
    /* A search or a filter reaches across groups, so folding is ignored while one is on. */
    var best = id==='packs' ? bestFilter : '';
    var searching = !!q || f!=='all' || !!best;
    [].forEach.call(t.querySelectorAll('tbody tr'),function(r){
      if(r.classList.contains('grp')||r.classList.contains('sec')||r.classList.contains('need')){
        var foldedGroup=id==='packs' && sortMode==='section' && r.classList.contains('grp') && !!PACK_FOLD[r.dataset.psection];
        r.classList.toggle('hide', searching || foldedGroup); return; }
      var st=r.dataset.state||'';
      var okF = f==='all' || (id==='stock'&&f==='targeted' ? st!=='none' : st.split(' ').indexOf(f)>=0);
      var okQ = (!q || (r.dataset.q||'').indexOf(q)>=0) && (!best || (r.dataset.top||'').indexOf('|'+best+'|')>=0);
      var okG = searching || !r.dataset.gn || !FOLD[r.dataset.gn];
      if(id==='packs' && !searching && sortMode==='section' && (PACK_FOLD[r.dataset.psection] || PACK_FOLD[r.dataset.pgroup])) okG=false;
      r.classList.toggle('hide', !(okF&&okQ&&okG));
    });
  });
  var targetEmpty=$('stock-target-empty');
  if(targetEmpty)targetEmpty.hidden=filters.stock!=='targeted'||!!document.querySelector('#stock tbody tr[data-state]:not(.hide)');
}
document.addEventListener('change',function(e){
  if(e.target.id==='packs-best'){ bestFilter=e.target.value; e.target.classList.toggle('act',!!bestFilter); applyFilters(); } });
document.addEventListener('input',function(e){
  if(e.target.matches&&e.target.matches('input[type=search]')){
    queries[e.target.dataset.for]=e.target.value; applyFilters(); } });
document.addEventListener('click',function(e){
  var t=e.target;
  if(t.matches('nav.tabs button[data-p]')){
    if(privatePage(t.dataset.p)&&!PRIVATE_PREVIEW_ACCESS) return;
    if((t.dataset.p==='fortress'||t.dataset.p==='foundry'||t.dataset.p==='canyon')&&!FORTRESS_ACCESS) return;
    [].forEach.call(document.querySelectorAll('nav.tabs button[data-p]'),function(b){
      b.setAttribute('aria-selected',String(b===t)); });
    [].forEach.call(document.querySelectorAll('.panel'),function(p){
      p.classList.toggle('on',p.id==='p-'+t.dataset.p); });
    try{ sessionStorage.setItem('fox-tab',t.dataset.p); }catch(err){}
    syncCategories(t.dataset.p);
    renderActivePanel();
    if(t.dataset.p==='admin') loadMembers();
    if(t.dataset.p==='r4') loadR4();
    if(t.dataset.p==='fortress'&&window.FOXFortress) window.FOXFortress.mount($('p-fortress'),U&&U.id);
    if(t.dataset.p==='foxnews') window.FOXNews.mount(SB,ADMIN);
    if(t.dataset.p==='foundry') mountFoundry();
    if(t.dataset.p==='canyon') mountCanyon();
    if(t.dataset.p==='layout') mountLayout();
    if(t.dataset.p==='events') mountEventGuide();
    if(t.dataset.p==='svs-prep') mountSvsPrepGuide();
    if(t.dataset.p==='private-profile'&&privatePreview)privatePreview.mount($('p-private-profile'));
    headroomShow();
    return; }
  var pt=t.closest&&t.closest('#packs .gtog');
  if(pt){
    var section=pt.getAttribute('data-pgroup')||pt.getAttribute('data-psection');
    if(PACK_FOLD[section]) delete PACK_FOLD[section]; else PACK_FOLD[section]=1;
    pt.setAttribute('aria-expanded',String(!PACK_FOLD[section]));
    try{ localStorage.setItem('fox-pack-fold',JSON.stringify(PACK_FOLD)); }catch(err){}
    applyFilters(); return;
  }
  var allGroups=t.closest&&t.closest('[data-stock-fold]');
  if(allGroups){
    var collapse=allGroups.dataset.stockFold==='collapse';
    FOLD={};
    D.items.forEach(function(it){if(collapse) FOLD[it.grp]=1;});
    [].forEach.call(document.querySelectorAll('#stock .gtog'),function(button){button.setAttribute('aria-expanded',String(!collapse));});
    try{localStorage.setItem('fox-fold',JSON.stringify(FOLD));}catch(err){}
    applyFilters();
    return;
  }
  var gt=t.closest&&t.closest('#stock .gtog');
  if(gt){
    var gn=gt.getAttribute('data-gname');
    if(FOLD[gn]) delete FOLD[gn]; else FOLD[gn]=1;
    gt.setAttribute('aria-expanded',String(!FOLD[gn]));
    try{ localStorage.setItem('fox-fold',JSON.stringify(FOLD)); }catch(err){}
    applyFilters();
    return; }
  var th=t.closest&&t.closest('#packs thead th[data-sort]');
  if(th){ var m=th.getAttribute('data-sort');
    if(sortMode===m){ var first=(m==='name')?1:-1;
      if(sortDir===first){ sortDir=-first; } else { sortMode='section'; sortDir=-1; } }
    else { sortMode=m; sortDir=(m==='name')?1:-1; }
    renderPacks(); applyFilters(); bind(); return; }
  if(t.id==='c-section'){ sortMode='section'; sortDir=-1; renderPacks(); applyFilters(); bind(); return; }
  if(t.id==='stock-reset'){ resetBackpack(t); return; }
  if(t.id==='packs-reset'){ resetPacks(t); return; }
  if(t.id==='stock-target-toggle'){
    filters.stock=filters.stock==='targeted'?'all':'targeted';
    [].forEach.call(document.querySelectorAll('.chip[data-scope="stock"]'),function(c){
      c.setAttribute('aria-pressed',String(c.dataset.f===filters.stock));
    });
    applyFilters();return;
  }
  if(t.matches('.chip[data-f]')){
    filters[t.dataset.scope]=t.dataset.f;
    [].forEach.call(document.querySelectorAll('.chip[data-scope="'+t.dataset.scope+'"]'),function(c){
      c.setAttribute('aria-pressed',String(c===t)); });
    applyFilters(); return; }
});

/* ---------- auth ---------- */
function authMsg(t,ok){ var e=$('authmsg'); e.textContent=t||''; e.className='authmsg'+(ok?' ok':''); }
function showAuth(){ if($('fatal')) $('fatal').hidden=true;
  resetPrivatePreview();
  $('auth').style.display=''; $('app').style.display='none'; $('userbar').style.display='none';
  var nv=$('navtabs'); if(nv) nv.style.display='none'; }
function showApp(){ if($('fatal')) $('fatal').hidden=true;
  $('auth').style.display='none'; $('app').style.display=''; $('userbar').style.display='';
  var nv=$('navtabs'); if(nv) nv.style.display='';if($('category-nav'))$('category-nav').style.display='';syncCategories(); }

// Supabase caps each response (1000 rows by default). Read the first page with the
// total, then every other page at once; the order must be stable for ranges to hold.
async function loadRows(table,orders){
  var pageSize=500, incomplete={data:null,error:{message:'Your tracker could not be loaded completely. Please refresh.'}};
  function page(from,size,count){
    var q=SB.from(table).select('*',count?{count:'exact'}:undefined);
    orders.forEach(function(o){ q=q.order(o); });
    return q.range(from,from+size-1);
  }
  var first=await page(0,pageSize,true);
  if(first.error) return first;
  var all=(first.data||[]).slice(), total=first.count;
  if(typeof total==='number'){
    if(all.length<total){
      if(!all.length) return incomplete;
      var step=all.length, rest=[];   // the server may cap below pageSize
      for(var from=step; from<total; from+=step) rest.push(page(from,step,false));
      var pages=await Promise.all(rest);
      for(var i=0;i<pages.length;i++){ if(pages[i].error) return pages[i]; all=all.concat(pages[i].data||[]); }
      if(all.length<total) return incomplete;
    }
    return {data:all,error:null};
  }
  for(var last=all.length; last===pageSize; ){
    var r=await page(all.length,pageSize,false); if(r.error) return r;
    var rows=r.data||[]; all=all.concat(rows); last=rows.length;
  }
  return {data:all,error:null};
}
function loadPackContents(){ return loadRows('pack_contents',['pack_id','item']); }
async function loadAll(){
  say('loading…');
  var r = await Promise.all([
    SB.from('settings').select('*').single(),
    SB.from('baselines').select('*'),
    loadRows('packs',['sort','id']),
    loadPackContents(),
    SB.from('user_items').select('*').order('sort'),
    loadRows('user_packs',['pack_id']),
    SB.from('profiles').select('currency_code,currency_symbol,currency_rate,is_admin,r4_editor').eq('id',U.id).maybeSingle()
  ]);
  var err=r.find(function(x){ return x.error; });
  if(err){ fatal('Could not load your tracker',err.error.message); return; }
  D.settings=r[0].data||{};
  D.base={}; r[1].data.forEach(function(b){ D.base[b.item]=Number(b.usd); });
  D.packs=r[2].data;
  // The FC8 import marks offers that still use an earlier estimate.
  var fc8Catalogue=D.packs.some(function(p){ return (p.occurrence||'').startsWith('Earlier estimate · '); });
  $('pack-reference-old').hidden=fc8Catalogue;
  $('pack-reference-fc8').hidden=!fc8Catalogue;
  D.contents={}; r[3].data.forEach(function(c){ (D.contents[c.pack_id]=D.contents[c.pack_id]||{})[c.item]=Number(c.qty); });
  D.items=r[4].data.filter(function(i){ return !/Moonlight Festival/i.test(i.grp||''); }).map(function(i){ return {sort:i.sort,grp:i.grp,icon:i.icon,name:i.name,
    have:Number(i.have),target:Number(i.target),free:Number(i.free)}; });
  /* Keep added items with their existing Backpack group without changing saved IDs. */
  var groupOrder={};
  D.items.forEach(function(it,idx){ if(groupOrder[it.grp]===undefined) groupOrder[it.grp]=idx; });
  // Put Steel's section immediately after Fire Crystal materials; preserve saved IDs.
  var fireCrystalItem=D.items.find(function(it){ return it.name==='Fire Crystals'; });
  var steelItem=D.items.find(function(it){ return it.name==='Steel'; });
  if(fireCrystalItem && steelItem && fireCrystalItem.grp!==steelItem.grp){
    groupOrder[steelItem.grp]=groupOrder[fireCrystalItem.grp]+0.5;
  }
  D.items.sort(function(a,b){
    var groupDiff=groupOrder[a.grp]-groupOrder[b.grp];
    if(groupDiff) return groupDiff;
    // Keep the shared books after individual sigils without renumbering saved rows.
    if(/Expert Materials$/.test(a.grp)){
      var booksDiff=Number(a.name==='Books of Knowledge')-Number(b.name==='Books of Knowledge');
      if(booksDiff) return booksDiff;
    }
    return a.sort-b.sort;
  });
  uPacks={}; r[5].data.forEach(function(p){ uPacks[p.pack_id]=Number(p.freq); });
  var prof=r[6]&&r[6].data;
  if(prof){ CUR.code=prof.currency_code||'GBP'; CUR.symbol=prof.currency_symbol||'£'; CUR.rate=Number(prof.currency_rate)||1; }
  fillCurrencyInputs();
  if(!D.items.length){ say('Your backpack is empty — ask Adrian to set your account up.',1); }
  await loadHistory();
  await loadExch();
  touchProfile(); checkAdmin(prof);
  await checkPrivatePreview();
  if($('dispname')) $('dispname').value=String((U.user_metadata&&U.user_metadata.name)||'').trim();
  showApp(); render(); say('saved');
  restoreTab();
  maybeShowNews();
}

/* Arriving at the site should always open the Dashboard; a refresh should leave you
   where you were. sessionStorage is already per browser tab, and the navigation type
   is what separates a reload from someone opening the tracker fresh. */
function isReload(){
  try{
    var e=performance.getEntriesByType('navigation')[0];
    if(e&&e.type) return e.type==='reload';
    return !!(performance.navigation&&performance.navigation.type===1);
  }catch(err){ return false; }
}
function restoreTab(){
  try{
    if(!isReload()){ sessionStorage.setItem('fox-tab','foxnews'); var landing=document.querySelector('#navtabs button[data-p="foxnews"]'); if(landing) landing.click(); return; }
    var tb=sessionStorage.getItem('fox-tab')||'foxnews';
    if(privatePage(tb)&&!PRIVATE_PREVIEW_ACCESS)tb='dash';
    if((tb==='fortress'||tb==='foundry'||tb==='canyon')&&!FORTRESS_ACCESS) tb='r4';
    if(!tb||tb==='dash') return;
    var b=document.querySelector('nav.tabs button[data-p="'+tb+'"]');
    if(b) b.click();
  }catch(e){}
}

/* ---------- headroom ----------
   The phone header wraps to two rows and the hero takes another 236px below it,
   so leaving the bar on screen would eat a third of the view, and leaving it
   static — which is what it did — put the tabs out of reach as soon as you
   scrolled. This does what a reader expects of a bar instead: it lifts away
   while you move down the page and returns on any upward flick, so the tabs are
   always one gesture away. The CSS only arms this below 820px; desktop keeps
   the plain sticky bar it already had. */
var hrEl=null, hrLast=0, hrTick=false, hrMq=null;
var HR_REVEAL=90;  /* stay put over the brand row; there is nothing to gain yet */
var HR_TOL=5;      /* ignore the jitter a soft keyboard or a rubber-band produces */
function headroomShow(){ if(hrEl) hrEl.classList.remove('hr-off'); }
function headroomApply(){
  hrTick=false;
  if(!hrEl) return;
  if(hrMq&&!hrMq.matches){ hrEl.classList.remove('hr-off','hr-stuck'); hrLast=0; return; }
  var y=window.pageYOffset||document.documentElement.scrollTop||0;
  if(y<0) y=0;
  hrEl.classList.toggle('hr-stuck',y>4);
  var d=y-hrLast;
  if(d>HR_TOL||d<-HR_TOL){
    /* Past the end of the document the browser is bouncing, not scrolling, and
       hiding the bar on a bounce reads as a glitch rather than a gesture. */
    var floor=document.documentElement.scrollHeight-window.innerHeight-2;
    if(d>0&&y>HR_REVEAL&&y<floor) hrEl.classList.add('hr-off');
    else if(d<0) headroomShow();
    hrLast=y;
  }
  if(y<=HR_REVEAL) headroomShow();
}
function headroomScroll(){
  if(hrTick) return;
  hrTick=true;
  if(window.requestAnimationFrame) requestAnimationFrame(headroomApply); else setTimeout(headroomApply,16);
}
function headroom(){
  hrEl=document.querySelector('header.top');
  if(!hrEl||!window.matchMedia) return;
  hrMq=window.matchMedia('(max-width:820px)');
  if(hrMq.addEventListener) hrMq.addEventListener('change',headroomApply);
  else if(hrMq.addListener) hrMq.addListener(headroomApply);
  window.addEventListener('scroll',headroomScroll,false);
  window.addEventListener('resize',headroomScroll,false);
  /* Reaching the sign-out button by keyboard must not leave you typing into a
     bar that is parked off the top of the screen. */
  hrEl.addEventListener('focusin',headroomShow,false);
  headroomApply();
}

/* ---------- password ----------
   The reset email signs the member in through its link; they then pick a new password
   here. The same box lets anyone change their password at any time. */
function pwMsg(t,ok){ var e=$('pw-msg'); if(e){ e.textContent=t||'\u00a0'; e.style.color=ok?'var(--good)':''; } }
async function changePassword(){
  var el=$('newpw'); if(!el||!SB) return;
  var v=el.value;
  if(v.length<8){ pwMsg('Use at least 8 characters.'); el.focus(); return; }
  pwMsg('Saving…');
  try{
    var r=await SB.auth.updateUser({password:v});
    if(r.error){ pwMsg(r.error.message); return; }
    el.value=''; pwMsg('Password changed. Use it next time you sign in.',1);
  }catch(err){ pwMsg('Could not reach the server. Try again.'); }
}
function openPasswordBox(){
  var b=document.querySelector('nav.tabs button[data-p="ref"]'); if(b) b.click();
  pwMsg('Choose a new password to finish resetting it.',1);
  var el=$('newpw'); if(el){ el.scrollIntoView({block:'center'}); el.focus(); }
}

async function boot(){
  /* Read before the client consumes and clears the link's #fragment. */
  var hash=location.hash||'';
  var recovering=/type=recovery/.test(hash);
  SKIP_NEWS=recovering;
  var linkErr=/error_description=([^&]*)/.exec(hash);
  if(!window.CONFIG||!CONFIG.url||CONFIG.url.indexOf('YOUR-')===0){
    $('auth').innerHTML='<div class="card"><h3>Not configured yet</h3>'+
      '<p class="hint">Add your Supabase project URL and anon key at the top of index.html.</p></div>';
    return; }
  SB=window.supabase.createClient(CONFIG.url,CONFIG.key);
  SB.auth.onAuthStateChange(function(event,session){
    if(event==='SIGNED_OUT'||(U&&session&&session.user.id!==U.id)){
      resetPrivatePreview();syncCategories();
    }
  });
  /* Listeners go on before the first network call. If that call fails the sign-in
     form still has to work, rather than sitting there inert behind a blank page. */
  wireUp();
  try{
    var s=await SB.auth.getSession();
    if(s.data.session){ identifyUser(s.data.session.user); await loadAll(); if(recovering) openPasswordBox(); }
    else{
      showAuth();
      if(linkErr) authMsg('That link did not work ('+decodeURIComponent(linkErr[1].replace(/\+/g,' '))+'). Ask for a new one with "Forgot your password?".');
    }
  }catch(e){
    fatal('Could not reach the server',(e&&e.message)||String(e));
  }
}

function wireUp(){
  if($('toast-x')) $('toast-x').addEventListener('click',function(){ $('toast').hidden=true; });
  wireNews();
  if($('fatal-retry')) $('fatal-retry').addEventListener('click',function(){ location.reload(); });
  if($('dispname')){
    $('dispname').addEventListener('input',saveDisplayName);
    $('dispname').addEventListener('blur',saveDisplayName);
  }
  $('signin').addEventListener('submit',async function(e){
    e.preventDefault(); authMsg('Signing in…');
    try{
      var r=await SB.auth.signInWithPassword({email:$('si-email').value.trim(),password:$('si-pw').value});
      if(r.error) return authMsg(r.error.message);
      identifyUser(r.data.user); authMsg(''); await loadAll();
    }catch(err){ authMsg('Could not reach the server. Check your connection and try again.'); }
  });
  $('signup').addEventListener('submit',async function(e){
    e.preventDefault();
    if($('su-pw').value.length<8) return authMsg('Password needs at least 8 characters.');
    authMsg('Creating your account…');
    try{
      var r=await SB.auth.signUp({email:$('su-email').value.trim(),password:$('su-pw').value,
        options:{data:{name:$('su-name').value.trim()}}});
      if(r.error) return authMsg(r.error.message);
      if(r.data.session){ identifyUser(r.data.user); authMsg(''); await loadAll(); }
      else authMsg('Check your email to confirm the account, then sign in.',1);
    }catch(err){ authMsg('Could not reach the server. Check your connection and try again.'); }
  });
  $('forgot').addEventListener('click',async function(){
    var em=$('si-email').value.trim();
    if(!em) return authMsg('Type your email above first.');
    authMsg('Sending…');
    try{
      /* The link must come back to the tracker itself, without any old #fragment. */
      var r=await SB.auth.resetPasswordForEmail(em,{redirectTo:location.origin+location.pathname});
      authMsg(r.error?r.error.message:'If '+em+' has an account, a reset link is on its way. Check your spam folder too.',!r.error);
    }catch(err){ authMsg('Could not reach the server. Check your connection and try again.'); }
  });
  if($('pw-save')) $('pw-save').addEventListener('click',changePassword);
  if($('svs-save')) $('svs-save').addEventListener('click',saveSvsDate);
  if($('newpw')) $('newpw').addEventListener('keydown',function(e){ if(e.key==='Enter'){ e.preventDefault(); changePassword(); } });
  $('signout').addEventListener('click',async function(){
    resetPrivatePreview();
    await SB.auth.signOut(); location.reload();
  });
  if($('cur-select')){
    $('cur-select').addEventListener('change',function(){
      var code=$('cur-select').value; CUR.code=code;
      if(CURR[code]){ CUR.symbol=CURR[code].symbol; CUR.rate=CURR[code].rate; }
      fillCurrencyInputs(); render(); saveCurrency();
    });
    $('cur-symbol').addEventListener('input',function(){
      CUR.symbol=$('cur-symbol').value||'£'; CUR.code='CUSTOM'; $('cur-select').value='CUSTOM';
      render(); saveCurrency();
    });
    $('cur-rate').addEventListener('input',function(){
      CUR.rate=n($('cur-rate').value)||1; render(); saveCurrency();
    });
  }
  [].forEach.call(document.querySelectorAll('.authtab'),function(b){
    b.addEventListener('click',function(){
      [].forEach.call(document.querySelectorAll('.authtab'),function(x){
        x.setAttribute('aria-selected',String(x===b)); });
      $('signin').style.display = b.dataset.a==='in'?'':'none';
      $('signup').style.display = b.dataset.a==='up'?'':'none';
      authMsg('');
    });
  });
}

/* Building plans are private account metadata; targets remain in user_items. */
var buildingPlanner=null, buildingOwner=null;
function mountBuildings(){
  if(!window.FOXBuildings||!$('p-buildings')) return;
  if(buildingPlanner) buildingPlanner.dispose();
  buildingOwner=U.id;
  var owner=U.id;
  buildingPlanner=window.FOXBuildings.mount($('p-buildings'),{
    plan:U.user_metadata&&U.user_metadata.fox_building_plan,
    stock:function(){
      var out={}; ['Fire Crystals','Refined Fire Crystals','Construction Speedups'].forEach(function(name,i){
        var it=D.items.find(function(x){return x.name===name;});
        if(it){var c=calcItem(it);out[['fc','rfc','speedups'][i]]={have:c.have,target:it.target,projected:svsInfo().state==='missing'||svsInfo().state==='past'?null:c.proj};}
      }); return out;
    },
    savePlan:async function(plan){
      if(!U||U.id!==owner) throw new Error('Please sign in again.');
      var r=await SB.auth.updateUser({data:{fox_building_plan:plan}});
      if(r.error) throw r.error;
      if(U&&U.id===owner) U=r.data.user;
    },
    applyTargets:async function(changes){
      if(!U||U.id!==owner) throw new Error('Please sign in again.');
      var applied=0;
      try{
        for(var k=0;k<changes.length;k++){
          var c=changes[k],it=D.items.find(function(x){return x.name===c.name;});
          if(!it||!Number.isFinite(c.target)||c.target<0||(c.name!=='Construction Speedups'&&!Number.isSafeInteger(c.target))) throw new Error('Invalid target.');
          clearTimeout(timers['i'+it.sort+'target']);
          var r=await SB.from('user_items').update({target:c.target}).eq('sort',it.sort).eq('user_id',owner).select('sort');
          if(r.error||!r.data||r.data.length!==1) throw new Error('Target was not saved.');
          it.target=c.target;applied++;
        }
      }catch(err){render();throw new Error((applied?'Some targets were saved. ':'')+'Could not save all targets. Check your connection and retry.');}
      render();say('saved');toast('Building targets updated in Backpack.');
    }
  });
}


/* Per-account charms, saved separately from building plans. */

/* Navigation groups use the existing page switch, including its access checks. */
(function(){
  var subwrap=$('category-subwrap'),header=document.querySelector('header.top');
  if(!subwrap||!header)return;
  function syncHeaderHeight(){subwrap.style.setProperty('--fox-header-height',header.offsetHeight+'px');}
  syncHeaderHeight();
  if(window.ResizeObserver)new ResizeObserver(syncHeaderHeight).observe(header);
  else window.addEventListener('resize',syncHeaderHeight);
})();
var categoryLast={prep:'dash',alliance:'r4',resources:'events'},categoryPages={foxnews:[['foxnews','FOX News']],prep:[['dash','Dashboard'],['stock','Backpack'],['packs','Things to buy'],['private-profile','My profile']],planner:[['planner','All planners'],['buildings','Buildings'],['gear','Chief Gear'],['war','War Academy'],['pets','Pets'],['experts','Experts'],['hero','Hero Gear'],['widgets','Widgets'],['charms','Chief Charms']],alliance:[['admin','Members'],['r4','R4 roles'],['fortress','Fortress rewards'],['foundry','Foundry planner'],['canyon','Canyon planner'],['layout','Layout planner']],resources:[['events','Event guide'],['companion','FOX Companion'],['svs-prep','SvS Prep Guide'],['matrix','Pack contents'],['ref','Reference']]};
function syncCategories(page){if(!categoryPages||!$('category-nav'))return;page=page||(document.querySelector('.panel.on')||{}).id;page=String(page||'dash').replace(/^p-/,'');var section=document.querySelector('.hero');if(section)section.hidden=page==='svs-prep';var heroTitle=document.querySelector('.hero h1');if(heroTitle)heroTitle.innerHTML='<span class="fox">FOX</span> '+(page==='foxnews'?'News':page==='events'?'Event Guide':'Prep Tracker');var heroSub=document.querySelector('.hero .sub');if(heroSub){if(!heroSub.dataset.prepText)heroSub.dataset.prepText=heroSub.textContent;heroSub.textContent=page==='foxnews'?'Stay up to date with Whiteout Survival: game updates, developer announcements and key takeaways, all in one place.':page==='events'?'Prepare for Whiteout Survival events, from a new state through hero Gen 6.':heroSub.dataset.prepText;}var group=Object.keys(categoryPages).find(function(k){return categoryPages[k].some(function(p){return p[0]===page;});})||'prep';categoryLast[group]=page;[].forEach.call($('category-nav').querySelectorAll('button'),function(b){b.setAttribute('aria-selected',String(b.dataset.category===group));});var sub=$('category-sub');sub.innerHTML=categoryPages[group].filter(function(p){return (!privatePage(p[0])||PRIVATE_PREVIEW_ACCESS)&&(p[0]!=='admin'||ADMIN)&&((p[0]!=='fortress'&&p[0]!=='foundry'&&p[0]!=='canyon')||FORTRESS_ACCESS);}).map(function(p){return '<button role="tab" data-page="'+p[0]+'" aria-selected="'+(p[0]===page)+'">'+p[1]+'</button>';}).join('');$('category-subwrap').hidden=!U||page==='planner'||page==='foxnews';var stats=document.querySelector('.statspanel');if(stats)stats.hidden=page==='private-profile'||['foxnews','planner','alliance','resources'].indexOf(group)>=0;}
/* Foundry Battle planner: a self-contained page (foundry.html) shown in an iframe, loaded the first time the tab opens.
   Plans live in the viewer's own browser (localStorage), one per legion; nothing is stored in Supabase. */
function mountFoundry(){var p=$('p-foundry');if(!p||p.querySelector('iframe'))return;p.innerHTML='<iframe class="foundry-frame" src="foundry.html?v=20261203-hardening" title="Foundry Battle planner"></iframe>';}
/* Canyon Clash planner: same idea as the Foundry planner, on the Lost Canyon map (canyon.html), R4s and admins only. */
function mountCanyon(){var p=$('p-canyon');if(!p||p.querySelector('iframe'))return;p.innerHTML='<iframe class="foundry-frame" src="canyon.html?v=20261203-hardening" title="Canyon Clash planner"></iframe>';}
/* Alliance layout planner: a self-contained page (layout.html) in an iframe, open to every member. Each member's
   layout is saved on their account (table user_layouts, own row only) through FOXLayoutStore, so it follows them
   on every device; the browser keeps a copy, keyed by the account id passed in the hash. load() resolves
   undefined when signed out, null when the account has no layout yet. */
window.FOXLayoutStore={
  load:function(){if(!SB||!U)return Promise.resolve(undefined);
    return SB.from('user_layouts').select('data').eq('user_id',U.id).maybeSingle().then(function(r){if(r.error)throw r.error;return r.data?r.data.data:null;});},
  save:function(data){if(!SB||!U)return Promise.reject(new Error('signed out'));
    return SB.from('user_layouts').upsert({user_id:U.id,data:data,updated_at:new Date().toISOString()},{onConflict:'user_id'}).then(function(r){if(r.error)throw r.error;});}};
function mountLayout(){
  var panel=$('p-layout');
  if(!panel||panel.querySelector('iframe'))return;
  var url='layout.html?v=20261209-maptools',owner=U&&U.id;
  function frame(src,title,ready){
    var f=document.createElement('iframe');
    f.className='foundry-frame';f.title=title;
    f.onload=function(){
      var app=f.contentDocument&&f.contentDocument.querySelector('.app');
      if(!app)return;
      var queued=false;
      function size(){
        if(queued)return;
        queued=true;
        requestAnimationFrame(function(){
          queued=false;
          if(!f.clientWidth)return;
          var height=window.matchMedia('(max-width:820px)').matches?(app.scrollHeight+48)+'px':'';
          if(f.style.height!==height)f.style.height=height;
        });
      }
      size();
      if(window.ResizeObserver){
        var observer=new ResizeObserver(size);
        observer.observe(app);
        observer.observe(f);
        f.contentWindow.addEventListener('pagehide',function(){observer.disconnect();},{once:true});
      }
      if(ready)ready(f);
    };
    f.src=src;panel.appendChild(f);return f;
  }
  var plan=frame(url+'#u='+encodeURIComponent(owner||''),'Alliance layout planner');
  if(!ADMIN||!owner)return;
  var bar=document.createElement('div'),actual=null,latest=null,loading=false,stopped=false;
  bar.style.marginBottom='10px';
  bar.innerHTML='<button class="chip" type="button" disabled>Actual map</button> <button class="chip" type="button">Planned layout</button> <button class="chip" type="button">Refresh map</button> <span role="status">Checking the server map…</span> <small hidden><span>Last checked</span> <time></time></small>';
  panel.insertBefore(bar,plan);
  var buttons=bar.querySelectorAll('button'),status=bar.querySelector('span');
  function select(showActual){
    plan.style.display=showActual?'none':'';
    if(actual)actual.style.display=showActual?'':'none';
    buttons[0].setAttribute('aria-pressed',String(showActual));
    buttons[1].setAttribute('aria-pressed',String(!showActual));
  }
  var preferActual=true,saving=false,readId=0;
  var layoutKey='fox-actual-layout-'+owner;
  function withLayout(snapshot){
    try{
      var stored=JSON.parse(localStorage.getItem(layoutKey)||'null');
      if(stored&&Array.isArray(stored.fixtures))return Object.assign({},snapshot,{layout:stored});
    }catch(e){console.warn('Could not read Actual map settings.',e);}
    return snapshot;
  }
  function mapPositions(snapshot){
    return {hq:snapshot.hq,cities:snapshot.cities,flags:snapshot.flags};
  }
  function authorized(){return !stopped&&U&&U.id===owner&&ADMIN;}
  function dirty(){
    var editor=actual&&actual.contentWindow;
    return !!(editor&&editor.hasFoxMapEdits&&editor.hasFoxMapEdits());
  }
  function beforeLeave(event){
    if(!saving&&!dirty())return;
    event.preventDefault();event.returnValue='';
  }
  window.addEventListener('beforeunload',beforeLeave);
  select(false);
  buttons[2].onclick=poll;
  buttons[0].onclick=function(){preferActual=true;select(true);};
  buttons[1].onclick=function(){preferActual=false;select(false);};
  function clear(message){
    select(false);bar.hidden=stopped;latest=null;
    buttons[0].disabled=true;
    status.textContent=message||'';
    delete status.dataset.revision;
    bar.querySelector('small').hidden=true;
    if(actual)actual.remove();
    actual=null;
  }
  function display(f){
    if(f!==actual||!latest)return;
    if(!f.contentWindow.showFoxMap||!f.contentWindow.showFoxMap(latest)){
      clear('The server map could not be displayed.');return;
    }
    buttons[0].disabled=false;
    select(preferActual);
    showRevision();
  }
  function showRevision(){
    var when=Date.parse(latest.updatedAt);
    if(status.dataset.revision!==String(latest.revision)){
      status.innerHTML='<span></span> · <span>Last map update</span> <time></time>';
      status.querySelector('span').textContent='Cities '+latest.cities.length+' · Flags '+latest.flags.length+' · Revision '+latest.revision;
      status.querySelector('time').textContent=Number.isFinite(when)?new Date(when).toLocaleString():'—';
      if(!latest.cities.length&&!latest.flags.length){
        var hint=document.createElement('strong');
        hint.style.display='block';
        hint.textContent='Only HQ is on the server. Add positions here or scan them in FOX Companion.';
        status.appendChild(hint);
      }
      status.dataset.revision=String(latest.revision);
    }
    bar.querySelector('small').hidden=false;
    bar.querySelector('small time').textContent=new Date().toLocaleTimeString();
  }
  function failedRead(){
    var message='Could not check the server map. Try Refresh map.';
    if(!dirty()){clear(message);return;}
    status.textContent=message;
    delete status.dataset.revision;
  }
  function denied(error){
    return error&&['42501','PGRST301','PGRST303'].includes(error.code);
  }
  async function readForSave(){
    if(!authorized()||!actual)throw Error('Map access unavailable.');
    var r=await SB.rpc('fox_map_snapshot');
    if(!authorized()||!actual)throw Error('Map access unavailable.');
    if(denied(r.error)||(!r.error&&!r.data)){
      clear('No map has been saved on the server yet.');
      throw Error('Map access unavailable.');
    }
    if(r.error)throw Error('Could not check the saved map. Try again.');
    return r.data;
  }
  window.FOXActualStore={save:async function(base,edited){
    if(saving||!authorized()||!actual)throw Error('Map access unavailable.');
    var changes=window.FOXMapChanges;
    if(!changes)throw Error('Reload the tracker to enable map editing.');
    var batch=changes.batch(mapPositions(base),edited);
    saving=true;readId++;loading=false;buttons[2].disabled=true;
    try{
      var current=await readForSave();
      var browserMap=withLayout(current);
      if(JSON.stringify(browserMap.layout)!==JSON.stringify(base.layout)){
        latest=browserMap;display(actual);
        throw Error('Another tab saved layout changes. Review the latest map before saving.');
      }
      // A lost response can follow a successful save. A retry must not repeat the write.
      if(!changes.same(current,mapPositions(edited))){
        if(current.revision!==base.revision||!changes.same(current,mapPositions(base))){
          latest=withLayout(current);display(actual);
          throw Error('The server map changed. Review the newer map before saving.');
        }
        var result=await SB.rpc('fox_map_sync',{p_batch:batch});
        if(!authorized()||!actual)throw Error('Map access unavailable.');
        if(denied(result.error)){clear();throw Error('Map access unavailable.');}
        if(result.error||!result.data||result.data.ok!==true){
          throw Error(result.error&&result.error.code==='22023'?result.error.message:
            'Save not confirmed. Your edits are still here. Try again.');
        }
        current=await readForSave();
        if(current.revision<result.data.revision||!changes.same(current,mapPositions(edited))){
          latest=withLayout(current);display(actual);
          throw Error('The saved map differs from your edits. Check the latest map before retrying.');
        }
      }
      if(edited.layout){
        try{localStorage.setItem(layoutKey,JSON.stringify(edited.layout));}
        catch(e){throw Error('This browser could not save the map tools and buildings. Free some space and retry.');}
      }
      latest=withLayout(current);showRevision();
      return latest;
    }finally{
      saving=false;buttons[2].disabled=false;
    }
  }};
  async function poll(){
    if(stopped||loading||saving||document.hidden||!panel.offsetWidth)return;
    var id=++readId;
    loading=true;buttons[2].disabled=true;
    try{
      var r=await SB.rpc('fox_map_snapshot');
      if(id!==readId)return;
      if(!authorized()||denied(r.error)){clear();bar.hidden=true;return;}
      bar.hidden=false;
      if(r.error)throw r.error;
      if(!r.data){clear('No map has been saved on the server yet.');return;}
      if(latest&&r.data.revision<latest.revision)throw Error('Older map revision');
      latest=withLayout(r.data);
      if(!actual){
        actual=frame(url+'&view=actual','Actual map',display);
        actual.style.display='none';
      }else if(actual.contentWindow.showFoxMap)display(actual);
    }catch(e){if(id===readId)failedRead();}
    finally{if(id===readId){loading=false;buttons[2].disabled=false;}}
  }
  var timer=setInterval(poll,15000);
  document.addEventListener('visibilitychange',poll);
  if(window.IntersectionObserver){
    var observer=new IntersectionObserver(function(entries){if(entries[0].isIntersecting)poll();});
    observer.observe(panel);
  }
  var auth=SB.auth.onAuthStateChange(function(event,session){
    if(event!=='SIGNED_OUT'&&(!session||session.user.id===owner))return;
    stopped=true;readId++;clear();clearInterval(timer);
    delete window.FOXActualStore;
    window.removeEventListener('beforeunload',beforeLeave);
    document.removeEventListener('visibilitychange',poll);
    if(observer)observer.disconnect();
    if(auth&&auth.data)auth.data.subscription.unsubscribe();
  });
  poll();
}
function mountEventGuide(){var p=$('p-events');if(!p||p.querySelector('iframe'))return;p.innerHTML='<iframe class="foundry-frame" src="events.html?v=20261208-guides" title="Whiteout Survival event guide"></iframe>';}
function mountSvsPrepGuide(){
  var panel=$('p-svs-prep');
  if(!panel||panel.querySelector('iframe'))return;
  var frame=document.createElement('iframe');
  frame.className='foundry-frame';
  frame.title='SvS Prep Guide';
  frame.allow='clipboard-write';
  var observer,pendingFit=0;
  frame.addEventListener('load',function(){
    if(observer)observer.disconnect();
    if(pendingFit)window.cancelAnimationFrame(pendingFit);
    pendingFit=0;
    var body=frame.contentDocument&&frame.contentDocument.body;
    if(!body)return;
    function queueFit(){
      if(pendingFit)return;
      // Resizing the frame can reflow its body. Do it after ResizeObserver delivery.
      pendingFit=window.requestAnimationFrame(function(){
        pendingFit=0;
        var height=Math.ceil(body.getBoundingClientRect().height);
        var next=(height+2)+'px';
        if(height>0&&frame.style.height!==next)frame.style.height=next;
      });
    }
    queueFit();
    if(window.ResizeObserver){
      observer=new ResizeObserver(queueFit);
      observer.observe(body);
    }
  });
  frame.src='svs-prep-preview.html?embedded=1&v=20261130-svs-guide-icons';
  panel.appendChild(frame);
}
function goCategoryPage(page){if(privatePage(page)&&!PRIVATE_PREVIEW_ACCESS)page='dash';if((page==='admin'&&!ADMIN)||((page==='fortress'||page==='foundry'||page==='canyon')&&!FORTRESS_ACCESS))page='r4';var b=document.querySelector('#navtabs button[data-p="'+page+'"]');if(b)b.click();}
if($('category-nav'))$('category-nav').onclick=function(e){var b=e.target.closest('[data-category]');if(!b)return;var g=b.dataset.category;goCategoryPage(g==='dash'?'dash':g==='planner'?'planner':categoryLast[g]||(g==='alliance'&&ADMIN?'admin':categoryPages[g][0][0]));};
if($('category-sub'))$('category-sub').onclick=function(e){var b=e.target.closest('[data-page]');if(b)goCategoryPage(b.dataset.page);};
if($('p-planner'))$('p-planner').onclick=function(e){var b=e.target.closest('[data-go]');if(b)goCategoryPage(b.dataset.go);};
var gearPlanner=null,gearOwner=null,GEAR_NAMES={hardenedAlloy:'Hardened Alloy',polishingSolution:'Polishing Solution',designPlans:'Design Plans',lunarAmber:'Lunar Amber'};
function gearItem(key){return D.items.find(function(it){return it.name===GEAR_NAMES[key];});}
function mountGear(){if(!window.FOXGear||!$('p-gear'))return;if(gearPlanner)gearPlanner.dispose();var owner=U.id;gearOwner=owner;gearPlanner=window.FOXGear.mount($('p-gear'),{plan:U.user_metadata&&U.user_metadata.fox_gear_plan,stock:function(){var out={};Object.keys(GEAR_NAMES).forEach(function(k){var it=gearItem(k);if(it)out[k]={have:calcItem(it).have,target:it.target};});return out;},savePlan:async function(plan){if(!U||U.id!==owner)throw new Error('Please sign in again.');var r=await SB.auth.updateUser({data:{fox_gear_plan:plan}});if(r.error)throw r.error;if(U&&U.id===owner)U=r.data.user;},applyTargets:async function(changes){if(!U||U.id!==owner)throw new Error('Please sign in again.');var applied=0;try{for(var k=0;k<changes.length;k++){var c=changes[k],it=gearItem(c.key);if(!it||!Number.isSafeInteger(c.target)||c.target<0)throw new Error('Required material is missing from your Backpack.');clearTimeout(timers['i'+it.sort+'target']);var r=await SB.from('user_items').update({target:c.target}).eq('sort',it.sort).eq('user_id',owner).select('sort');if(r.error||!r.data||r.data.length!==1)throw new Error('Target could not be saved.');it.target=c.target;applied++;}}catch(e){render();throw new Error(applied?'Some targets were saved before the connection failed. Review them and retry.':e.message);}render();say('saved');toast('Backpack targets updated.');}});}

var heroPlanner=null,heroOwner=null,HERO_NAMES={essence:'Essence Stones',mithril:'Mithril',mythic:'Mythic Hero Gear',xp:'100 Enhancement XP Component'};
function heroItem(key){return D.items.find(function(it){return it.name===HERO_NAMES[key]||(key==='xp'&&/^(100 )?Enhancement XP Components?$/.test(it.name));});}
function mountHero(){if(!window.FOXHero||!$('p-hero'))return;if(heroPlanner)heroPlanner.dispose();var owner=U.id;heroOwner=owner;heroPlanner=window.FOXHero.mount($('p-hero'),{plan:U.user_metadata&&U.user_metadata.fox_hero_plan,stock:function(){var out={};Object.keys(HERO_NAMES).forEach(function(k){var it=heroItem(k);if(it)out[k]={have:calcItem(it).have,target:it.target};});if(!out.xp)out.xp={have:0,target:0};return out;},savePlan:async function(plan){if(!U||U.id!==owner)throw new Error('Please sign in again.');var r=await SB.auth.updateUser({data:{fox_hero_plan:plan}});if(r.error)throw r.error;if(U&&U.id===owner)U=r.data.user;},applyTargets:async function(changes){if(!U||U.id!==owner)throw new Error('Please sign in again.');var applied=0;try{for(var k=0;k<changes.length;k++){var c=changes[k],it=heroItem(c.key);if(!it&&c.key==='xp'&&Number.isSafeInteger(c.target)&&c.target>0){var sort=Math.max.apply(null,D.items.map(function(i){return i.sort;}).concat([0]))+1;var fresh={user_id:owner,sort:sort,grp:'Hero Gear',icon:'🔩',name:HERO_NAMES.xp,have:0,target:c.target,free:0};var created=await SB.from('user_items').insert(fresh).select('sort');if(created.error||!created.data||created.data.length!==1)throw new Error('XP Components could not be added to your Backpack.');it={sort:sort,grp:fresh.grp,icon:fresh.icon,name:fresh.name,have:0,target:c.target,free:0};D.items.push(it);}if(!it||!Number.isSafeInteger(c.target)||c.target<0)throw new Error('Required material is missing from your Backpack.');clearTimeout(timers['i'+it.sort+'target']);var r=await SB.from('user_items').update({target:c.target}).eq('sort',it.sort).eq('user_id',owner).select('sort');if(r.error||!r.data||r.data.length!==1)throw new Error('Target could not be saved.');it.target=c.target;applied++;}}catch(e){render();throw new Error(applied?'Some targets were saved before the connection failed. Review them and retry.':e.message);}render();say('saved');toast('Backpack targets updated.');}});}

var warPlanner=null,warOwner=null,WAR_NAMES={fcShards:'Fire Crystal Shards',steel:'Steel',refinedFC:'Refined Fire Crystals'};
function warItem(key){return D.items.find(function(it){return it.name===WAR_NAMES[key];});}
var expertsPlanner=null,expertsOwner=null;
function expertsItem(name){return D.items.find(function(it){return it.name===name;});}
function mountExperts(){if(!window.FOXExperts||!$('p-experts'))return;if(expertsPlanner)expertsPlanner.dispose();var owner=U.id;expertsOwner=owner;expertsPlanner=window.FOXExperts.mount($('p-experts'),{plan:U.user_metadata&&U.user_metadata.fox_expert_plan,stock:function(){var out={};D.items.forEach(function(it){if(/ Sigils$/.test(it.name)||it.name==='Books of Knowledge'||it.name==='Expert Skill Learning Speedups')out[it.name]={have:calcItem(it).have,target:n(it.target)};});return out;},savePlan:async function(plan){if(!U||U.id!==owner)throw new Error('Please sign in again.');var r=await SB.auth.updateUser({data:{fox_expert_plan:plan}});if(r.error)throw r.error;if(U&&U.id===owner)U=r.data.user;},applyTargets:async function(changes){if(!U||U.id!==owner)throw new Error('Please sign in again.');var applied=0;try{for(var k=0;k<changes.length;k++){var c=changes[k],it=expertsItem(c.name);if(!it||!Number.isFinite(c.target)||c.target<0||(c.name!=='Expert Skill Learning Speedups'&&!Number.isSafeInteger(c.target)))throw new Error('Required material is missing from your Backpack.');clearTimeout(timers['i'+it.sort+'target']);var r=await SB.from('user_items').update({target:c.target}).eq('sort',it.sort).eq('user_id',owner).select('sort');if(r.error||!r.data||r.data.length!==1)throw new Error('Target could not be saved.');it.target=c.target;applied++;}}catch(e){render();throw new Error(applied?'Some targets were saved before the connection failed. Review them and retry.':e.message);}render();say('saved');toast('Backpack targets updated.');}});}
function mountWar(){if(!window.FOXWar||!$('p-war'))return;if(warPlanner)warPlanner.dispose();var owner=U.id;warOwner=owner;warPlanner=window.FOXWar.mount($('p-war'),{plan:U.user_metadata&&U.user_metadata.fox_war_plan,stock:function(){var out={};Object.keys(WAR_NAMES).forEach(function(k){var it=warItem(k);if(it)out[k]={have:calcItem(it).have,target:it.target};});return out;},savePlan:async function(plan){if(!U||U.id!==owner)throw new Error('Please sign in again.');var r=await SB.auth.updateUser({data:{fox_war_plan:plan}});if(r.error)throw r.error;if(U&&U.id===owner)U=r.data.user;},applyTargets:async function(changes){if(!U||U.id!==owner)throw new Error('Please sign in again.');var applied=0;try{for(var k=0;k<changes.length;k++){var c=changes[k],it=warItem(c.key);if(!it||!Number.isSafeInteger(c.target)||c.target<0)throw new Error('Required material is missing from your Backpack.');clearTimeout(timers['i'+it.sort+'target']);var r=await SB.from('user_items').update({target:c.target}).eq('sort',it.sort).eq('user_id',owner).select('sort');if(r.error||!r.data||r.data.length!==1)throw new Error('Target could not be saved.');it.target=c.target;applied++;}}catch(e){render();throw new Error(applied?'Some targets were saved before the connection failed. Review them and retry.':e.message);}render();say('saved');toast('Backpack targets updated.');}});}

var widgetsPlanner=null,widgetsOwner=null;
function mountWidgets(){
  if(!window.FOXWidgets||!$('p-widgets'))return;
  if(widgetsPlanner)widgetsPlanner.dispose();
  var owner=U.id;widgetsOwner=owner;
  widgetsPlanner=window.FOXWidgets.mount($('p-widgets'),{
    plan:U.user_metadata&&U.user_metadata.fox_widget_plan,
    stock:function(){var out={};window.WIDGETS_DATA.heroes.forEach(function(hero){var name=hero.name+' widget',it=D.items.find(function(x){return x.name===name;});if(it)out[name]={have:calcItem(it).have,target:n(it.target)};});return out;},
    savePlan:async function(plan){if(!U||U.id!==owner)throw new Error('Please sign in again.');var r=await SB.auth.updateUser({data:{fox_widget_plan:plan}});if(r.error)throw r.error;if(U&&U.id===owner)U=r.data.user;},
    applyTargets:async function(changes){
      if(!U||U.id!==owner)throw new Error('Please sign in again.');
      var allowed=new Set(window.WIDGETS_DATA.heroes.map(function(h){return h.name+' widget';}));
      var items=changes.map(function(c){return {change:c,item:D.items.find(function(x){return x.name===c.name;})};});
      if(items.some(function(x){return !allowed.has(x.change.name)||!x.item||!Number.isSafeInteger(x.change.target)||x.change.target<0;}))throw new Error('A required hero widget is missing from your Backpack.');
      var applied=0;
      try{for(var k=0;k<items.length;k++){var it=items[k].item;clearTimeout(timers['i'+it.sort+'target']);var r=await SB.from('user_items').update({target:items[k].change.target}).eq('sort',it.sort).eq('user_id',owner).select('sort');if(r.error||!r.data||r.data.length!==1)throw new Error('Target could not be saved.');it.target=items[k].change.target;applied++;}}
      catch(e){render();throw new Error(applied?'Some targets were saved before the connection failed. Review them before retrying.':e.message);}
      render();say('saved');toast('Backpack targets updated.');
    }
  });
}
var petsPlanner=null,petsOwner=null;
function mountPets(){
  if(!window.FOXPets||!$('p-pets'))return;
  if(petsPlanner)petsPlanner.dispose();
  var owner=U.id;petsOwner=owner;
  petsPlanner=window.FOXPets.mount($('p-pets'),{
    plan:U.user_metadata&&U.user_metadata.fox_pet_plan,
    stock:function(){
      var names=['Pet Food','Taming Manuals','Energizing Potions','Strengthening Serum','Common Wild Marks','Advanced Wild Marks'],out={};
      names.forEach(function(name){var it=D.items.find(function(x){return x.name===name;});if(it)out[name]={have:calcItem(it).have,target:n(it.target)};});
      return out;
    },
    savePlan:async function(plan){
      if(!U||U.id!==owner)throw new Error('Please sign in again.');
      var r=await SB.auth.updateUser({data:{fox_pet_plan:plan}});
      if(r.error)throw r.error;
      if(U&&U.id===owner)U=r.data.user;
    },
    applyTargets:async function(changes){
      if(!U||U.id!==owner)throw new Error('Please sign in again.');
      var items=changes.map(function(c){return {change:c,item:D.items.find(function(x){return x.name===c.name;})};});
      if(items.some(function(x){return !x.item||!Number.isSafeInteger(x.change.target)||x.change.target<0;}))throw new Error('A required material is missing from your Backpack.');
      var applied=0;
      try{
        for(var k=0;k<items.length;k++){
          var it=items[k].item;
          clearTimeout(timers['i'+it.sort+'target']);
          var r=await SB.from('user_items').update({target:items[k].change.target}).eq('sort',it.sort).eq('user_id',owner).select('sort');
          if(r.error||!r.data||r.data.length!==1)throw new Error('Target could not be saved.');
          it.target=items[k].change.target;applied++;
        }
      }catch(e){render();throw new Error(applied?'Some targets were saved. Review them before retrying.':e.message);}
      render();say('saved');toast('Pet targets updated in Backpack.');
    }
  });
}
var charmPlanner=null,charmOwner=null;
function charmItem(key){var names={guides:['Charm Guides'],designs:['Charm Designs'],secrets:['Jewel Secrets','Charm Secrets']};return D.items.find(function(it){return names[key]&&names[key].indexOf(it.name)>=0;});}
function mountCharms(){
  if(!window.FOXCharms||!$('p-charms'))return;
  if(charmPlanner)charmPlanner.dispose();
  var owner=U.id;charmOwner=owner;
  charmPlanner=window.FOXCharms.mount($('p-charms'),{
    plan:U.user_metadata&&U.user_metadata.fox_charm_plan,
    stock:function(){var stock={};['guides','designs','secrets'].forEach(function(key){var it=charmItem(key);if(it)stock[key]={have:calcItem(it).have,target:it.target};});return stock;},
    savePlan:async function(plan){if(!U||U.id!==owner)throw new Error('Please sign in again.');var r=await SB.auth.updateUser({data:{fox_charm_plan:plan}});if(r.error)throw r.error;if(U&&U.id===owner)U=r.data.user;},
    applyTargets:async function(changes){
      if(!U||U.id!==owner)throw new Error('Please sign in again.');
      var applied=0;
      try{for(var k=0;k<changes.length;k++){
        var c=changes[k];if(['guides','designs','secrets'].indexOf(c.key)<0||!Number.isSafeInteger(c.target)||c.target<0)throw new Error('Invalid target');
        var it=charmItem(c.key);
        if(!it&&c.key==='secrets'){
          /* Create only this user's missing material when they approve a target. */
          var fresh=await SB.from('user_items').select('*').eq('user_id',owner);if(fresh.error)throw fresh.error;
          var existing=(fresh.data||[]).find(function(x){return x.name==='Jewel Secrets'||x.name==='Charm Secrets';});
          if(existing){it=existing;D.items.push(it);}
          else{var guide=charmItem('guides');var row={user_id:owner,sort:Math.max.apply(null,[0].concat((fresh.data||[]).map(function(x){return Number(x.sort)||0;})))+1,grp:guide?guide.grp:'Chief Charms',icon:'💎',name:'Jewel Secrets',have:0,target:c.target,free:0};var added=await SB.from('user_items').insert(row).select('*');if(added.error||!added.data||added.data.length!==1)throw new Error('Could not add Jewel Secrets');it=added.data[0];var gi=guide?D.items.indexOf(guide):-1;D.items.splice(gi>=0?gi+1:D.items.length,0,it);applied++;continue;}
        }
        if(!it)throw new Error('Material missing from Backpack');
        clearTimeout(timers['i'+it.sort+'target']);
        var r=await SB.from('user_items').update({target:c.target}).eq('sort',it.sort).eq('user_id',owner).select('sort');if(r.error||!r.data||r.data.length!==1)throw new Error('Target not saved');it.target=c.target;applied++;
      }}catch(e){render();throw new Error((applied?'Some targets were saved. ':'')+'Could not save all charm targets. Check your connection and retry.');}
      render();say('saved');toast('Charm targets updated in Backpack.');
    }
  });
}

/* ---------- Backpack export ----------
   Every item with a target, as one small card (icon, Have, Target), drawn on a
   canvas that is sized to the screen so all cards show without scrolling. The
   column count is the smallest one whose rows still fit, which keeps cards as large
   as possible. The same canvas is what Save, Copy and Share send out. */
var XP={mode:'all',art:{},busy:0};
function xpItems(){
  var out=[];
  D.items.forEach(function(it){
    var c=calcItem(it); if(!(c.tgt>0)) return;
    var met=c.have>=c.tgt;
    out.push({it:it,have:c.have,tgt:c.tgt,met:met,behind:!met&&!c.ok});
  });
  return out;
}
function xpNum(v){ v=Math.round(n(v)); return v>=100000?(Math.round(v/100)/10)+'k':String(v); }
function xpArt(it){
  var src=ITEM_ART[it.name]; if(!src) return Promise.resolve(null);
  if(!XP.art[src]) XP.art[src]=new Promise(function(res){
    var im=new Image(); im.onload=function(){ res(im); }; im.onerror=function(){ res(null); }; im.src=src; });
  return XP.art[src];
}
function xpRound(ctx,x,y,w,h,r){
  ctx.beginPath(); ctx.moveTo(x+r,y); ctx.arcTo(x+w,y,x+w,y+h,r); ctx.arcTo(x+w,y+h,x,y+h,r);
  ctx.arcTo(x,y+h,x,y,r); ctx.arcTo(x,y,x+w,y,r); ctx.closePath();
}
function xpText(ctx,txt,cx,y,size,weight,color,maxW){
  var s=size; ctx.font=weight+' '+s+'px "IBM Plex Mono",ui-monospace,Consolas,monospace';
  while(s>8&&ctx.measureText(txt).width>maxW){ s--; ctx.font=weight+' '+s+'px "IBM Plex Mono",ui-monospace,Consolas,monospace'; }
  ctx.fillStyle=color; ctx.textAlign='center'; ctx.textBaseline='alphabetic'; ctx.fillText(txt,cx,y);
}
async function xpRender(){
  var token=++XP.busy, cv=$('xp-canvas'), view=$('xp-view'); if(!cv||!view) return;
  var all=xpItems(), list=XP.mode==='behind'?all.filter(function(r){ return r.behind; }):all;
  var vw=Math.max(view.clientWidth,200), vh=Math.max(view.clientHeight,200);
  var W=1080, aspect=Math.min(2.4,Math.max(.6,vh/vw)), H=Math.round(W*aspect);
  try{ await document.fonts.load('600 20px "IBM Plex Mono"'); }catch(e){}
  var arts=await Promise.all(list.map(function(r){ return xpArt(r.it); }));
  if(token!==XP.busy) return;
  cv.width=W; cv.height=H;
  var ctx=cv.getContext('2d');
  var g=ctx.createLinearGradient(0,0,0,H); g.addColorStop(0,'#0B1B2D'); g.addColorStop(1,'#071320');
  ctx.fillStyle=g; ctx.fillRect(0,0,W,H);
  var P=34, met=all.filter(function(r){ return r.met; }).length;
  ctx.textBaseline='alphabetic'; ctx.textAlign='left';
  ctx.font='700 46px "Chakra Petch",sans-serif'; ctx.fillStyle='#FF7A3D'; ctx.fillText('FOX',P,P+40);
  var fw=ctx.measureText('FOX ').width; ctx.fillStyle='#F5F7FF'; ctx.fillText('Backpack',P+fw,P+40);
  var who=String((U&&U.user_metadata&&U.user_metadata.name)||'').trim();
  ctx.font='500 24px "IBM Plex Sans",sans-serif'; ctx.fillStyle='#9AB6D0';
  ctx.fillText((who?who+' · ':'')+'State #3685',P,P+76);
  ctx.textAlign='right'; ctx.font='600 26px "IBM Plex Mono",monospace'; ctx.fillStyle='#F5F7FF';
  ctx.fillText(met+'/'+all.length+' met',W-P,P+34);
  ctx.font='500 22px "IBM Plex Mono",monospace'; ctx.fillStyle='#9AB6D0';
  ctx.fillText(days()+' days to SvS · '+prettyDay(todayKey()),W-P,P+70);
  var gx=P, gy=P+104, gw=W-2*P, gh=H-gy-P, gap=12, n_=list.length, best=null;
  if(!n_){
    ctx.textAlign='center'; ctx.font='600 34px "Chakra Petch",sans-serif'; ctx.fillStyle='#5CF28F';
    ctx.fillText(all.length?'Nothing behind. Every target is on track.':'No targets set yet.',W/2,H/2);
  }
  for(var cols=3;n_&&cols<=16;cols++){
    var cw=Math.floor((gw-(cols-1)*gap)/cols), pad=Math.round(cw*.06);
    var ch=pad+(cw-2*pad)+Math.round(cw*.07)+Math.round(cw*.27)+Math.round(cw*.22)+pad, rows=Math.ceil(n_/cols);
    best={cols:cols,cw:cw,ch:ch,pad:pad};
    if(rows*ch+(rows-1)*gap<=gh) break;
  }
  if(n_){
    var used=best.cols*best.cw+(best.cols-1)*gap, ox=gx+Math.floor((gw-used)/2);
    list.forEach(function(r,i){
      var col=i%best.cols, row=Math.floor(i/best.cols), x=ox+col*(best.cw+gap), y=gy+row*(best.ch+gap);
      var cw2=best.cw, pad2=best.pad, ts=cw2-2*pad2;
      xpRound(ctx,x,y,cw2,best.ch,Math.round(cw2*.1)); ctx.fillStyle='#0C3A6E'; ctx.fill();
      ctx.lineWidth=2; ctx.strokeStyle=r.met?'#2E8F6B':'#1B5A9C'; ctx.stroke();
      xpRound(ctx,x+pad2,y+pad2,ts,ts,Math.round(cw2*.07)); ctx.fillStyle='#071423'; ctx.fill();
      var im=arts[i];
      if(im){ var s=Math.round(ts*.88); ctx.drawImage(im,x+pad2+(ts-s)/2,y+pad2+(ts-s)/2,s,s); }
      else{ ctx.font=Math.round(ts*.5)+'px sans-serif'; ctx.textAlign='center'; ctx.textBaseline='middle'; ctx.fillStyle='#F5F7FF';
        ctx.fillText(String(r.it.icon||'·'),x+cw2/2,y+pad2+ts/2); ctx.textBaseline='alphabetic'; }
      var fs=Math.min(40,Math.round(cw2*.23)), ty=y+pad2+ts+Math.round(cw2*.07);
      xpText(ctx,xpNum(r.have),x+cw2/2,ty+fs,fs,'600',r.met?'#5CF28F':'#FF7B7B',cw2-2*pad2);
      xpText(ctx,xpNum(r.tgt),x+cw2/2,ty+fs+Math.round(cw2*.22),Math.round(fs*.85),'400','#8DB4DB',cw2-2*pad2);
    });
  }
  $('xp-msg').textContent=list.length?list.length+' of '+all.length+' targets':'';
}
function xpBlob(){ return new Promise(function(res){ $('xp-canvas').toBlob(res,'image/png'); }); }
function xpMsg(t){ var m=$('xp-msg'); if(m) m.textContent=t; }
function openExport(){
  var d=$('export'); if(!d) return;
  XP.mode='all'; $('xp-all').setAttribute('aria-pressed','true'); $('xp-behind').setAttribute('aria-pressed','false');
  if(d.showModal){ if(!d.open) d.showModal(); } else d.setAttribute('open','');
  var canShare=!!(navigator.canShare&&window.File&&navigator.canShare({files:[new File([''],'a.png',{type:'image/png'})]}));
  $('xp-share').hidden=!canShare;
  xpRender();
}
function wireExport(){
  var d=$('export'); if(!d||!$('export-open')) return;
  $('export-open').addEventListener('click',openExport);
  $('xp-close').addEventListener('click',function(){ d.close?d.close():d.removeAttribute('open'); });
  [['xp-all','all'],['xp-behind','behind']].forEach(function(p){
    $(p[0]).addEventListener('click',function(){
      XP.mode=p[1]; $('xp-all').setAttribute('aria-pressed',String(p[1]==='all'));
      $('xp-behind').setAttribute('aria-pressed',String(p[1]==='behind')); xpRender(); }); });
  var rz; window.addEventListener('resize',function(){ if(d.open){ clearTimeout(rz); rz=setTimeout(xpRender,150); } });
  $('xp-save').addEventListener('click',async function(){
    var b=await xpBlob(); if(!b){ xpMsg('Could not make the image. Try again.'); return; }
    var a=document.createElement('a'); a.href=URL.createObjectURL(b); a.download='fox-backpack-'+todayKey()+'.png';
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(function(){ URL.revokeObjectURL(a.href); },4000);
    xpMsg('Saved to your downloads.');
  });
  $('xp-copy').addEventListener('click',async function(){
    if(!navigator.clipboard||!window.ClipboardItem){ xpMsg('Copying images is not supported here. Use Save as image.'); return; }
    try{ var b=await xpBlob(); await navigator.clipboard.write([new ClipboardItem({'image/png':b})]); xpMsg('Image copied. Paste it in your chat.'); }
    catch(e){ xpMsg('Copy was blocked. Use Save as image instead.'); }
  });
  $('xp-share').addEventListener('click',async function(){
    try{ var b=await xpBlob(); await navigator.share({files:[new File([b],'fox-backpack.png',{type:'image/png'})],title:'FOX Backpack'}); }
    catch(e){ if(e&&e.name!=='AbortError') xpMsg('Sharing failed. Use Save as image instead.'); }
  });
}
wireExport();

headroom();
boot();
})();
