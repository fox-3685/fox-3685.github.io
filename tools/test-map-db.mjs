// Run with Node and a local @electric-sql/pglite installation.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import changes from '../actual-map.js';
const {PGlite} = await import(process.env.PGLITE_MODULE || '@electric-sql/pglite');
const db = new PGlite();
const owner = '00000000-0000-4000-8000-000000000001';
const other = '00000000-0000-4000-8000-000000000002';
const sql = s => db.exec(s);
const scalar = async (s,args=[]) => Object.values((await db.query(s,args)).rows[0])[0];
const sync = batch => scalar('select public.fox_map_sync($1::jsonb)',[JSON.stringify(batch)]);
const read = () => scalar('select public.fox_map_snapshot()');
const allowed = () => scalar('select public.fox_map_access()');
const login = id => sql("reset role; set role authenticated; set test.uid='"+id+"'");
try {
  await sql(`create role anon; create role authenticated; create schema auth;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$select current_setting('test.uid',true)::uuid$$;
    create table public.profiles(id uuid primary key, is_admin boolean, r4_editor boolean default false);
    insert into auth.users values ('${owner}'),('${other}');
    insert into public.profiles(id,is_admin) values ('${owner}',true),('${other}',false);`);
  await sql(`create schema cron;
    create table cron.job(jobid int,jobname text);
    insert into cron.job values (1,'wos-sync'),(2,'other');
    create function cron.unschedule(n int) returns void language sql as $$delete from cron.job where jobid=n$$;
    create function public.claim_private_profile_lookup() returns int language sql as $$select 1$$;`);
  await sql(readFileSync(new URL('../supabase/fox-map.sql',import.meta.url),'utf8'));
  assert.equal(await scalar('select string_agg(jobname,chr(44)) from cron.job'),'other');
  assert.equal(await scalar("select has_function_privilege('authenticated','public.claim_private_profile_lookup()','execute')"),false);
  const hq={x:750,y:470},city={name:'Tést Δ',x:747,y:468},flag={x:760,y:470};
  const batch={hq,cities:[city],flags:[flag,flag]};
  await sql('set role anon');
  await assert.rejects(read(),{code:'42501'});
  await assert.rejects(sync(batch),{code:'42501'});
  await login(owner);
  assert.equal(await allowed(),true);
  assert.equal(await read(),null);
  assert.deepEqual(await sync(batch),{ok:true,revision:1});
  await sql('reset role');
  await sql(readFileSync(new URL('../supabase/fox-map-alliances.sql',import.meta.url),'utf8'));
  await login(owner);
  assert.equal((await sync(batch)).revision,1);
  await sync({hq,cities:[],flags:[{x:761,y:471}]});
  assert.deepEqual((await read()).cities,[city]);
  assert.equal((await read()).flags.length,2);
  const moved={...city,x:740};
  await sync({hq,cities:[moved],flags:[],removedFlags:[flag]});
  const saved=await read();
  assert.deepEqual(saved.cities,[moved]);
  assert.deepEqual(saved.flags,[{x:761,y:471}]);
  assert.deepEqual(saved.hq,hq);
  for(const bad of [{hq:null},{hq:{x:-1,y:1}},{flags:[{x:751,y:470}]},
    {cities:[city,city]},{cities:[{...city,x:1200}]},{flags:[{x:1.5,y:2}]},
    {owner_id:other},{flags:[{x:'4',y:3}]},{cities:[{...city,name:' '}]}]){
    await assert.rejects(sync({...batch,...bad}),{code:'22023'});
    assert.deepEqual(await read(),saved);
  }
  await assert.rejects(sql('select * from fox_map.state'),{code:'42501'});
  await login(other);
  assert.equal(await allowed(),false);
  assert.equal(await read(),null);
  await assert.rejects(sync(batch),{code:'42501'});
  await sql('reset role; update public.profiles set is_admin=true');
  await login(other);
  assert.equal(await allowed(),false);
  assert.equal(await read(),null);
  await assert.rejects(sync(batch),{code:'42501'});
  await login(owner);
  const tagged={hq,cities:[{...moved,tag:'fox'}],flags:[{...flag,tag:'NGT'}]};
  await sync(tagged);
  assert.equal((await read()).cities[0].tag,'fox');
  assert.ok((await read()).flags.some(p=>p.tag==='NGT'));
  await sync({hq,cities:[],flags:[{...flag,tag:'SIN'}]});
  assert.equal((await read()).flags.length,2);
  assert.ok((await read()).flags.some(p=>p.tag==='SIN'));
  await assert.rejects(sync({...tagged,flags:[{...flag,tag:'<b>'}]}),{code:'22023'});
  await sync({hq,cities:[],flags:[],removedFlags:[flag]});
  assert.deepEqual((await read()).flags,saved.flags);
  await sync({hq,cities:[],flags:[],removedCities:[{name:city.name}]});
  assert.deepEqual((await read()).cities,[]);
  // Run the web editor's payload through the same RPC as a Companion scan.
  async function saveEdit(before,edited,expected){
    const patch=changes.batch(before,edited);
    assert.deepEqual(patch,expected);
    const receipt=await sync(patch);
    const stored=await read();
    assert.equal(stored.revision,receipt.revision);
    assert.equal(changes.same(stored,edited),true);
    assert.equal((await sync(patch)).revision,receipt.revision);
    return stored;
  }
  const east={name:'East',x:780,y:490,tag:'fox'};
  const west={name:'West',x:770,y:490};
  const oldFlag={x:761,y:471},newFlag={x:775,y:480,tag:'SIN'};
  const initial=await saveEdit(await read(),{hq,cities:[east,west],flags:[oldFlag,newFlag]},
    {hq,cities:[east,west],flags:[newFlag],removedCities:[],removedFlags:[]});
  const reordered={hq,cities:[{...west,tag:'FOX'},east],flags:[newFlag,{...oldFlag,tag:'FOX'}],revision:-1};
  assert.ok(changes.same(initial,reordered));
  assert.deepEqual(changes.batch(initial,reordered),{hq,cities:[],flags:[],removedCities:[],removedFlags:[]});
  const nextHQ={x:756,y:470},renamed={...west,name:'Δ North',x:772,y:493,tag:'?'};
  const retagged={...newFlag,tag:'sin'},relocated={x:765,y:472};
  const fineTuned={hq:nextHQ,cities:[east,renamed],flags:[retagged,relocated]};
  assert.equal(changes.same(initial,fineTuned),false);
  const edited=await saveEdit(initial,fineTuned,{
    hq:nextHQ,cities:[renamed],flags:[retagged,relocated],removedCities:[{name:'West'}],removedFlags:[oldFlag]
  });
  const swap=[{...east,name:renamed.name},{...renamed,name:east.name}];
  const swapped=await saveEdit(edited,{...edited,cities:swap},{
    hq:nextHQ,cities:swap,flags:[],removedCities:[],removedFlags:[]
  });
  const lower={...swap[1],name:'east'};
  await saveEdit(swapped,{hq:nextHQ,cities:[lower],flags:[relocated]},{
    hq:nextHQ,cities:[lower],flags:[],removedCities:[{name:renamed.name}],removedFlags:[{x:newFlag.x,y:newFlag.y}]
  });
  // An unrelated scan arriving during a save must survive the editor's patch.
  const base=await read(),stranger={name:'Outside',x:805,y:490,tag:'NGT'};
  const patch=changes.batch(base,{...base,cities:[{...lower,x:740}]});
  await sync({hq:nextHQ,cities:[stranger],flags:[]});
  await sync(patch);
  assert.ok((await read()).cities.some(p=>p.name===stranger.name));
  for(const invalid of [null,{hq},{cities:[],flags:[]},{hq,cities:null,flags:[]},
    {...base,cities:[east,{...west,name:'EAST'}]},{...base,flags:[flag,flag]},
    {...base,cities:[{...east,name:' '} ]},{...base,cities:[{...east,name:'x'.repeat(81)}]},
    {...base,cities:[{...east,tag:''}]},{...base,cities:[{...east,tag:'<a>'}]},
    {...base,flags:[{x:east.x+1,y:east.y}],cities:[east]},{...base,hq:{x:1199,y:5}},
    {...base,flags:[{x:'0',y:0}]},{...base,flags:[{x:2.5,y:0}]}]){
    assert.throws(()=>changes.batch(base,invalid));
    assert.throws(()=>changes.batch(invalid,base));
    assert.equal(changes.same(base,invalid),false);
  }
  const many={...base,flags:Array.from({length:501},(_,x)=>({x,y:100}))};
  assert.throws(()=>changes.batch(base,many),/500/);
  assert.throws(()=>changes.batch(many,base),/500/);
  assert.equal(changes.batch(many,{...many,flags:many.flags.slice(1)}).removedFlags.length,1);
  console.log('Actual map edits, renames, swaps, tags, removals and validation passed.');
  if(process.argv[2]){
    const replay=JSON.parse(readFileSync(process.argv[2],'utf8'));
    await sql('reset role; update fox_map.state set snapshot=null');
    await login(owner);
    assert.equal((await sync(replay)).revision,1);
    const actual=await read();
    assert.deepEqual(actual.hq,replay.hq);
    for(const key of ['cities','flags']){
      const sorted=rows=>rows.slice().sort((a,b)=>a.x-b.x||a.y-b.y);
      assert.deepEqual(sorted(actual[key]),sorted(replay[key]));
    }
    assert.equal((await sync(replay)).revision,1);
    console.log('Recovered the full Android batch from the disposable database.');
  }
  const beforeSharing=await read();
  await sql('reset role');
  await sql(readFileSync(new URL('../supabase/fox-map-sharing.sql',import.meta.url),'utf8'));
  const allianceMap=()=>scalar('select public.fox_alliance_map()');
  const saveShared=(revision,layout,patch={hq:beforeSharing.hq,cities:[],flags:[]})=>
    scalar('select public.fox_alliance_map_save($1::jsonb,$2,$3::jsonb)',[JSON.stringify(patch),revision,JSON.stringify(layout)]);
  const layout={fixtures:[{type:'building',x:1,y:1,tag:'FOX'}],cityDetails:[],alliances:[],
    anchor:beforeSharing.hq,gen:{},locks:{},rebuild:true,rotation:45,coords:true};
  await sql('set role anon');
  await assert.rejects(allianceMap(),{code:'42501'});
  await login(other);
  assert.deepEqual(await allianceMap(),{snapshot:beforeSharing,canEdit:false,isOwner:false});
  await assert.rejects(saveShared(beforeSharing.revision,layout),{code:'42501'});
  await assert.rejects(sql("select fox_map.apply_changes('{}',null,null)"),{code:'42501'});
  await assert.rejects(sync(batch),{code:'42501'});
  await sql("reset role; update public.profiles set r4_editor=true where id='"+other+"'");
  await login(other);
  assert.equal((await allianceMap()).canEdit,true);
  const receipt=await saveShared(beforeSharing.revision,layout);
  assert.deepEqual((await allianceMap()).snapshot.layout,layout);
  await assert.rejects(saveShared(beforeSharing.revision,layout),{code:'40001'});
  await assert.rejects(saveShared(receipt.revision,{...layout,fixtures:[{type:'building',...beforeSharing.hq}]}),{code:'22023'});
  await assert.rejects(saveShared(receipt.revision,{...layout,fixtures:[{type:'building',x:1199,y:3}]}),{code:'22023'});
  await sql("reset role; update public.profiles set r4_editor=false where id='"+other+"'");
  await login(other);
  assert.equal((await allianceMap()).canEdit,false);
  await assert.rejects(saveShared(receipt.revision,layout),{code:'42501'});
  await login(owner);
  await sync({hq:beforeSharing.hq,cities:[],flags:[{x:10,y:10}]});
  assert.deepEqual((await read()).layout,layout);
  assert.equal((await allianceMap()).isOwner,true);
  console.log('Shared reads, R4 rights, revoked access, revision checks and Companion compatibility passed.');
  await sql('reset role; update public.profiles set is_admin=false');
  await login(owner);
  assert.equal(await read(),null);
  await assert.rejects(sync(batch),{code:'42501'});
  console.log('Private map access, merge, retry, removal and rollback passed.');
} finally { await db.close(); }
