-- 0007: harden register_device against concurrent registration races.
-- Idempotent on (user_id, installation_id); retries slot allocation when a
-- concurrent request takes the same slot between check and insert.
create or replace function public.register_device(
  p_installation_id text,
  p_platform text default 'android'
)
returns public.devices
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user    uuid := auth.uid();
  v_device  public.devices;
  v_slot    smallint;
  v_attempt int := 0;
begin
  if v_user is null then
    raise exception 'not authenticated';
  end if;

  -- Fast path: this installation already registered -> same device, same slot.
  select * into v_device
    from public.devices
   where user_id = v_user and installation_id = p_installation_id;
  if found then
    update public.devices
       set last_seen_at = now()
     where id = v_device.id
    returning * into v_device;
    return v_device;
  end if;

  -- Allocate the lowest free slot, retrying if a concurrent registration
  -- wins the race (unique_violation on slot_number or installation_id).
  loop
    v_attempt := v_attempt + 1;

    select s into v_slot
      from generate_series(1, 3) as s
     where not exists (
       select 1 from public.devices d
        where d.user_id = v_user and d.slot_number = s
     )
     order by s
     limit 1;

    if v_slot is null then
      raise exception 'SLOTS_FULL';
    end if;

    begin
      insert into public.devices (user_id, installation_id, slot_number, platform, last_seen_at)
      values (v_user, p_installation_id, v_slot, p_platform, now())
      returning * into v_device;
      return v_device;
    exception when unique_violation then
      -- Lost a race: either this installation registered concurrently
      -- (return it) or another device took the slot (retry allocation).
      select * into v_device
        from public.devices
       where user_id = v_user and installation_id = p_installation_id;
      if found then
        update public.devices
           set last_seen_at = now()
         where id = v_device.id
        returning * into v_device;
        return v_device;
      end if;
      if v_attempt >= 3 then
        raise;
      end if;
    end;
  end loop;
end;
$$;

grant execute on function public.register_device(text, text) to authenticated;
