-- Run after fox-map-alliances.sql. The existing snapshot and saved plans stay in place.
begin;

create or replace function fox_map.check_layout(settings jsonb) returns void
language plpgsql set search_path='' as $$
declare fixture jsonb;
begin
  if jsonb_typeof(settings) is distinct from 'object' or octet_length(settings::text)>500000
     or settings-array['fixtures','cityDetails','anchor','alliances','locks','gen','rebuild','rotation','coords'] <> '{}'::jsonb
     or jsonb_typeof(settings->'fixtures') is distinct from 'array'
     or jsonb_typeof(settings->'cityDetails') is distinct from 'array'
     or jsonb_typeof(settings->'alliances') is distinct from 'array'
     or jsonb_typeof(settings->'anchor') is distinct from 'object'
     or jsonb_typeof(settings->'locks') is distinct from 'object'
     or jsonb_typeof(settings->'gen') is distinct from 'object' then
    raise exception 'Check map buildings and layout settings.' using errcode='22023';
  end if;
  if jsonb_array_length(settings->'fixtures') > 5000 then
    raise exception 'The map can contain up to 5000 manual objects.' using errcode='22023';
  end if;
  for fixture in select value from jsonb_array_elements(settings->'fixtures') loop
    if jsonb_typeof(fixture) is distinct from 'object' or not (fixture ?& array['type','x','y'])
       or fixture-array['x','y','type','tag'] <> '{}'::jsonb
       or coalesce(fixture->>'type','') not in ('hq','building','node','obstacle')
       or jsonb_typeof(fixture->'x') is distinct from 'number' or jsonb_typeof(fixture->'y') is distinct from 'number'
       or fixture->>'x' !~ '^[0-9]{1,4}$' or fixture->>'y' !~ '^[0-9]{1,4}$'
       or fixture ? 'tag' and (jsonb_typeof(fixture->'tag') is distinct from 'string'
           or fixture->>'tag' !~ '^([[:alnum:]]{1,4}|[?])$') then
      raise exception 'Check the type, tag and coordinates of manually placed objects.' using errcode='22023';
    end if;
  end loop;
end $$;

create or replace function fox_map.apply_changes(batch jsonb, expected_revision bigint, web_layout jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  prev jsonb;
  result jsonb;
  k text;
  item jsonb;
  axis text;
  names text[] := '{}';
  cities jsonb;
  flags jsonb;
  conflict text;
begin
  select snapshot into strict prev from fox_map.state where singleton for update;
  if expected_revision is not null and expected_revision <> coalesce((prev->>'revision')::bigint,0) then
    raise exception 'The map changed. Reload it before saving.' using errcode='40001';
  end if;
  if web_layout is not null then
    perform fox_map.check_layout(web_layout);
  end if;
  if jsonb_typeof(batch) is distinct from 'object' or octet_length(batch::text)>300000
     or not (batch ?& array['hq','cities','flags'])
     or batch - array['hq','cities','flags','removedCities','removedFlags'] <> '{}'::jsonb then
    raise exception 'Check the HQ and the list of changes.' using errcode='22023';
  end if;
  batch := jsonb_build_object('removedCities','[]'::jsonb,'removedFlags','[]'::jsonb) || batch;
  foreach k in array array['cities','flags','removedCities','removedFlags','hq'] loop
    if k='hq' then batch := jsonb_set(batch,'{hq}',jsonb_build_array(batch->'hq')); end if;
    if jsonb_typeof(batch->k)<>'array' or jsonb_array_length(batch->k)>500 then
      raise exception 'Expected up to 500 entries in %.',k using errcode='22023';
    end if;
    for item in select value from jsonb_array_elements(batch->k) loop
      if jsonb_typeof(item)<>'object' then
        raise exception 'Invalid map entry in %.',k using errcode='22023';
      end if;
      if k in ('cities','flags') and item ? 'tag' then
        if jsonb_typeof(item->'tag')<>'string' or
           (item->>'tag'<>'?' and item->>'tag' !~ '^[[:alnum:]]{1,4}$') then
          raise exception 'Check the alliance tag. Use 1 to 4 letters or digits, or ?.' using errcode='22023';
        end if;
        item := item-'tag';
      end if;
      if k in ('cities','removedCities') then
        if jsonb_typeof(item->'name') is distinct from 'string'
           or length(btrim(item->>'name')) not between 1 and 80
           or item->>'name' ~ '[[:cntrl:]]' or btrim(item->>'name')<>item->>'name'
           or lower(item->>'name')=any(names) then
          raise exception 'Check for blank, invalid or repeated city names.' using errcode='22023';
        end if;
        names := array_append(names,lower(item->>'name'));
        item := item-'name';
      end if;
      if k<>'removedCities' then
        foreach axis in array array['x','y'] loop
          if jsonb_typeof(item->axis) is distinct from 'number'
             or item->>axis !~ '^[0-9]{1,4}$' or (item->>axis)::numeric > 1200 then
            raise exception 'Check % coordinates (0 to 1200).',k using errcode='22023';
          end if;
        end loop;
        item := item-'x'-'y';
      end if;
      if item<>'{}'::jsonb then raise exception 'Unexpected map fields.' using errcode='22023'; end if;
    end loop;
  end loop;
  select coalesce(jsonb_agg(v order by lower(v->>'name')),'[]') into cities from (
    select value v from jsonb_array_elements(prev->'cities') where not (lower(value->>'name')=any(names))
    union all select value from jsonb_array_elements(batch->'cities')
  ) c;
  if exists(select 1 from jsonb_array_elements(batch->'flags') where batch->'removedFlags' @> jsonb_build_array(value-'tag')) then
    raise exception 'A flag cannot be added and removed together.' using errcode='22023';
  end if;
  select coalesce(jsonb_agg(v order by v),'[]') into flags from (
    select old.value v from jsonb_array_elements(prev->'flags') old
      where not exists (
        select 1 from jsonb_array_elements((batch->'flags')||(batch->'removedFlags')) incoming
        where incoming.value-'tag'=old.value-'tag'
      )
    union select value from jsonb_array_elements(batch->'flags')
  ) f;
  -- gameCoord uses the lowest game X and Y of each footprint.
  with objects as (
    select batch->'hq'->0 v,3 w,'HQ' label
    union all select value,2,value->>'name' from jsonb_array_elements(cities)
    union all select value,1,'flag' from jsonb_array_elements(flags)
    union all select value,case value->>'type' when 'node' then 2 when 'obstacle' then 1 else 3 end,
      value->>'type' from jsonb_array_elements(web_layout->'fixtures')
  ), tiles as (
    select label,(v->>'x')::int+dx x,(v->>'y')::int+dy y
    from objects cross join lateral generate_series(0,w-1) dx cross join lateral generate_series(0,w-1) dy
  )
  select format('Check %s at X%s Y%s. Tiles overlap or exceed the map edge.',string_agg(label,', '),x,y)
    into conflict from tiles group by x,y having count(*)>1 or x>1200 or y>1200 limit 1;
  if conflict is not null then raise exception '%',conflict using errcode='22023'; end if;
  result := jsonb_build_object('hq',batch->'hq'->0,'cities',cities,'flags',flags);
  if web_layout is not null or prev ? 'layout' then
    result := result || jsonb_build_object('layout',coalesce(web_layout,prev->'layout'));
  end if;
  if (prev-'revision'-'updatedAt') is distinct from result then
    result := result || jsonb_build_object('revision',coalesce((prev->>'revision')::bigint,0)+1,'updatedAt',clock_timestamp());
    update fox_map.state set snapshot=result where singleton;
  else result := prev;
  end if;
  return jsonb_build_object('ok',true,'revision',result->'revision');
end $$;

create or replace function fox_map.sync(batch jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
  if not fox_map.allowed() then
    raise exception 'Private map access required' using errcode='42501';
  end if;
  return fox_map.apply_changes(batch,null,null);
end $$;

create or replace function fox_map.can_edit_alliance() returns boolean
language sql stable security definer set search_path='' as $$
  select fox_map.allowed() or exists (
    select 1 from public.profiles where id=auth.uid() and r4_editor is true
  );
$$;

create or replace function fox_map.read_alliance() returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('snapshot',snapshot,'canEdit',fox_map.can_edit_alliance(),
      'isOwner',fox_map.allowed())
    from fox_map.state
    where singleton and exists (select 1 from public.profiles where id=auth.uid());
$$;

create or replace function fox_map.save_alliance(batch jsonb, expected_revision bigint, settings jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
  if not fox_map.can_edit_alliance() then
    raise exception 'Only the map owner and R4 editors can save.' using errcode='42501';
  end if;
  if expected_revision is null or expected_revision<0 or settings is null then
    raise exception 'Reload the map before saving.' using errcode='22023';
  end if;
  return fox_map.apply_changes(batch,expected_revision,settings);
end $$;

create or replace function public.fox_alliance_map() returns jsonb
language sql stable security invoker set search_path='' as $$
  select fox_map.read_alliance();
$$;
create or replace function public.fox_alliance_map_save(p_batch jsonb, p_revision bigint, p_layout jsonb) returns jsonb
language sql security invoker set search_path='' as $$
  select fox_map.save_alliance(p_batch,p_revision,p_layout);
$$;

revoke all on function fox_map.apply_changes(jsonb,bigint,jsonb),fox_map.check_layout(jsonb),
  fox_map.can_edit_alliance(),fox_map.read_alliance(),fox_map.save_alliance(jsonb,bigint,jsonb),
  public.fox_alliance_map(),public.fox_alliance_map_save(jsonb,bigint,jsonb) from public,anon,authenticated;
grant execute on function fox_map.read_alliance(),fox_map.save_alliance(jsonb,bigint,jsonb),
  public.fox_alliance_map(),public.fox_alliance_map_save(jsonb,bigint,jsonb) to authenticated;
notify pgrst, 'reload schema';
commit;
