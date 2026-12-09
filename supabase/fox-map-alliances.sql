-- Apply after fox-map.sql. Existing observations without a tag belong to FOX.
-- Replacing the implementation preserves its signature, owner and grants.
begin;
create or replace function fox_map.sync(batch jsonb) returns jsonb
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
  if not fox_map.allowed() then
    raise exception 'Private map access required' using errcode='42501';
  end if;
  select snapshot into strict prev from fox_map.state where owner_id=auth.uid() for update;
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
  ), tiles as (
    select label,(v->>'x')::int+dx x,(v->>'y')::int+dy y
    from objects cross join lateral generate_series(0,w-1) dx cross join lateral generate_series(0,w-1) dy
  )
  select format('Check %s at X%s Y%s. Tiles overlap or exceed the map edge.',string_agg(label,', '),x,y)
    into conflict from tiles group by x,y having count(*)>1 or x>1200 or y>1200 limit 1;
  if conflict is not null then raise exception '%',conflict using errcode='22023'; end if;
  result := jsonb_build_object('hq',batch->'hq'->0,'cities',cities,'flags',flags);
  if (prev-'revision'-'updatedAt') is distinct from result then
    result := result || jsonb_build_object('revision',coalesce((prev->>'revision')::bigint,0)+1,'updatedAt',clock_timestamp());
    update fox_map.state set snapshot=result where owner_id=auth.uid();
  else result := prev;
  end if;
  return jsonb_build_object('ok',true,'revision',result->'revision');
end $$;

commit;
