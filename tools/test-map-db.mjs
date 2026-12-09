// Run with Node and a local @electric-sql/pglite installation.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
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
    create table public.profiles(id uuid primary key, is_admin boolean);
    insert into auth.users values ('${owner}'),('${other}');
    insert into public.profiles values ('${owner}',true),('${other}',false);`);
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
  await sql('reset role; update public.profiles set is_admin=false');
  await login(owner);
  assert.equal(await read(),null);
  await assert.rejects(sync(batch),{code:'42501'});
  console.log('Private map access, merge, retry, removal and rollback passed.');
} finally { await db.close(); }
