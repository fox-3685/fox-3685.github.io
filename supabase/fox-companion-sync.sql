begin;

create function public.fox_sync_backpack(changes jsonb, local_day date)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  account_id uuid := auth.uid();
  item record;
  updated_rows integer;
  stock jsonb;
  packs_now jsonb;
begin
  if account_id is null then
    raise exception 'Sign in to FOX' using errcode = '42501';
  end if;
  if jsonb_typeof(changes) is distinct from 'array'
      or local_day is null or abs(local_day - current_date) > 1 then
    raise exception 'Invalid request' using errcode = '22023';
  end if;
  if jsonb_array_length(changes) > 40 then
    raise exception 'Invalid request' using errcode = '22023';
  end if;

  if jsonb_array_length(changes) > 0 then
    -- Serialize confirmed changes and their history snapshot for this Backpack.
    perform 1 from public.user_items where user_id = account_id order by sort for update;
    if (select count(distinct value->>'name') from jsonb_array_elements(changes))
        <> jsonb_array_length(changes) then
      raise exception 'Missing or duplicate item' using errcode = '22023';
    end if;

    for item in
      select * from jsonb_to_recordset(changes) as entry(name text, previous numeric, quantity numeric)
    loop
      if item.quantity is null or item.quantity < 0 or item.quantity > 999999999
          or trunc(item.quantity) <> item.quantity then
        raise exception 'Invalid quantity' using errcode = '22023';
      end if;

      update public.user_items
         set have = item.quantity
       where user_id = account_id
         and name = item.name
         and coalesce(have, 0) = item.previous
         and coalesce(grp, '') not ilike '%Moonlight Festival%';
      get diagnostics updated_rows = row_count;
      if updated_rows <> 1 then
        raise exception 'Stock changed. Review again.' using errcode = '40001';
      end if;
    end loop;
  end if;

  select coalesce(jsonb_object_agg(name, coalesce(have, 0)), '{}'::jsonb)
    into stock
    from public.user_items
   where user_id = account_id and coalesce(grp, '') not ilike '%Moonlight Festival%';

  if jsonb_array_length(changes) > 0 then
    select coalesce(jsonb_object_agg(pack_id::text, freq), '{}'::jsonb)
      into packs_now
      from public.user_packs
     where user_id = account_id and freq <> 0;

    insert into public.stock_history (user_id, day, have, packs, updated_at)
      values (account_id, local_day, stock, packs_now, now())
      on conflict (user_id, day) do update
        set have = excluded.have, packs = excluded.packs, updated_at = excluded.updated_at;
  end if;
  return stock;
end;
$$;

revoke all on function public.fox_sync_backpack(jsonb, date) from public, anon, authenticated;
grant execute on function public.fox_sync_backpack(jsonb, date) to authenticated;

commit;
