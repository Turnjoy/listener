-- NotifyBridge initial schema
-- Profiles, devices (collector phones), notifications (captured events)

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- profiles: one row per Supabase auth user
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

-- Auto-create a profile when a user signs up.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id) values (new.id)
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- devices: one row per installed collector (max 3 active slots per user)
-- ---------------------------------------------------------------------------
create table if not exists public.devices (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users (id) on delete cascade,
  installation_id text not null,
  slot_number     smallint not null check (slot_number between 1 and 3),
  display_name    text not null default '',
  whatsapp_number text not null default '',
  platform        text not null default 'android',
  last_seen_at    timestamptz,
  last_sync_at    timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (user_id, installation_id),
  unique (user_id, slot_number)
);

create index if not exists devices_user_id_idx on public.devices (user_id);

-- ---------------------------------------------------------------------------
-- notifications: captured WhatsApp notification events
-- ---------------------------------------------------------------------------
create table if not exists public.notifications (
  id                   uuid primary key default gen_random_uuid(),
  user_id              uuid not null references auth.users (id) on delete cascade,
  device_id            uuid not null references public.devices (id) on delete cascade,
  sender_name          text not null default '',
  notification_title   text not null default '',
  message_preview      text,
  notification_category text,
  conversation_name    text,
  received_at          timestamptz not null,
  is_read              boolean not null default false,
  deduplication_key    text not null,
  created_at           timestamptz not null default now(),
  unique (user_id, deduplication_key)
);

create index if not exists notifications_user_received_idx
  on public.notifications (user_id, received_at desc);
create index if not exists notifications_device_idx
  on public.notifications (device_id);
create index if not exists notifications_unread_idx
  on public.notifications (user_id) where is_read = false;

-- updated_at trigger for devices
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists devices_set_updated_at on public.devices;
create trigger devices_set_updated_at
  before update on public.devices
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- register_device: atomic slot assignment for a collector installation.
-- SECURITY DEFINER so slot selection is consistent; still scoped to auth.uid().
-- Returns the device row. Raises 'SLOTS_FULL' when all 3 slots are taken.
-- ---------------------------------------------------------------------------
create or replace function public.register_device(
  p_installation_id text,
  p_platform        text default 'android'
)
returns public.devices
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user   uuid := auth.uid();
  v_device public.devices;
  v_slot   smallint;
begin
  if v_user is null then
    raise exception 'not authenticated';
  end if;

  -- Reconnect: same installation already registered -> return existing row.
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

  -- Assign the lowest free slot.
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

  insert into public.devices (user_id, installation_id, slot_number, platform, last_seen_at)
  values (v_user, p_installation_id, v_slot, p_platform, now())
  returning * into v_device;

  return v_device;
end;
$$;

-- ---------------------------------------------------------------------------
-- Row Level Security: users only ever see their own rows.
-- ---------------------------------------------------------------------------
alter table public.profiles      enable row level security;
alter table public.devices       enable row level security;
alter table public.notifications enable row level security;

drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles
  for select using (id = auth.uid());

drop policy if exists devices_all on public.devices;
create policy devices_all on public.devices
  for all using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists notifications_select on public.notifications;
create policy notifications_select on public.notifications
  for select using (user_id = auth.uid());

drop policy if exists notifications_insert on public.notifications;
create policy notifications_insert on public.notifications
  for insert with check (user_id = auth.uid());

drop policy if exists notifications_update on public.notifications;
create policy notifications_update on public.notifications
  for update using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists notifications_delete on public.notifications;
create policy notifications_delete on public.notifications
  for delete using (user_id = auth.uid());
