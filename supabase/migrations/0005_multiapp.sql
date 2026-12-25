-- 0005: multi-application messaging upgrade
-- Adds app identity, activity categorization, conversation keys, origin
-- tracking, archive state, deletion tombstones, and server-side ingestion
-- with offline-delete protection.

-- ---------------------------------------------------------------- columns
alter table public.notifications
  add column if not exists app_package text,
  add column if not exists app_name text,
  add column if not exists category text not null default 'message',
  add column if not exists conversation_key text,
  add column if not exists is_group boolean not null default false,
  add column if not exists origin text not null default 'notification',
  add column if not exists account_label text,
  add column if not exists activity_category text;

-- Backfill existing WhatsApp rows.
update public.notifications
   set app_package = coalesce(app_package, 'com.whatsapp'),
       app_name     = coalesce(app_name, 'WhatsApp'),
       conversation_key = coalesce(
         conversation_key,
         'com.whatsapp||' || lower(coalesce(
           nullif(trim(conversation_name), ''),
           nullif(trim(sender_name), ''),
           nullif(trim(notification_title), ''),
           'unknown'))
       )
 where conversation_key is null;

create index if not exists notifications_conv_idx
  on public.notifications (user_id, app_package, conversation_key, received_at desc);
create index if not exists notifications_app_idx
  on public.notifications (user_id, app_package, received_at desc);
create index if not exists notifications_category_idx
  on public.notifications (user_id, category, received_at desc);

-- Manual/imported messages have no collector device.
alter table public.notifications alter column device_id drop not null;

-- ------------------------------------------------------- conversation meta
-- Per-conversation state that must survive message deletion: archive flag.
create table if not exists public.conversation_meta (
  user_id          uuid not null references auth.users (id) on delete cascade,
  conversation_key text not null,
  app_package      text not null,
  title            text not null default '',
  archived         boolean not null default false,
  updated_at       timestamptz not null default now(),
  primary key (user_id, conversation_key)
);

alter table public.conversation_meta enable row level security;

drop policy if exists conversation_meta_all on public.conversation_meta;
create policy conversation_meta_all on public.conversation_meta
  for all using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- ------------------------------------------------------- deletion tombstones
-- Records inbox deletions so queued offline uploads cannot resurrect them.
create table if not exists public.deletion_tombstones (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users (id) on delete cascade,
  scope           text not null check (scope in ('conversation', 'app', 'all')),
  app_package     text,
  conversation_key text,
  deleted_at      timestamptz not null default now()
);

create index if not exists tombstones_user_idx
  on public.deletion_tombstones (user_id, deleted_at desc);

alter table public.deletion_tombstones enable row level security;

drop policy if exists tombstones_all on public.deletion_tombstones;
create policy tombstones_all on public.deletion_tombstones
  for all using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- ------------------------------------------------------------- device meta
alter table public.devices
  add column if not exists app_version text,
  add column if not exists enabled_apps text[];

-- ------------------------------------------------------------- ingest RPC
-- Single ingestion path for collector uploads AND web imports/manual entries.
-- Security definer so it can enforce auth.uid() itself and evaluate
-- tombstones; never trusts client-supplied user_id.
create or replace function public.ingest_notifications(payload jsonb)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user    uuid := auth.uid();
  v_row     jsonb;
  v_blocked boolean;
  v_inserted int := 0;
  v_key     text;
  v_device  uuid;
begin
  if v_user is null then
    raise exception 'not authenticated';
  end if;

  for v_row in select * from jsonb_array_elements(payload) loop
    -- The device must belong to this user.
    v_device := nullif(v_row->>'device_id', '')::uuid;
    if v_device is not null and not exists (
      select 1 from public.devices d where d.id = v_device and d.user_id = v_user
    ) then
      continue;
    end if;

    -- Stable conversation identity (same formula used everywhere).
    v_key := coalesce(
      nullif(v_row->>'conversation_key', ''),
      (coalesce(v_row->>'app_package', 'com.whatsapp'))
        || '|' || coalesce(nullif(v_row->>'account_label', ''), '')
        || '|' || lower(coalesce(
             nullif(trim(v_row->>'conversation_name'), ''),
             nullif(trim(v_row->>'sender_name'), ''),
             nullif(trim(v_row->>'notification_title'), ''),
             'unknown'))
    );

    -- Offline deletion protection: drop rows that predate a tombstone.
    -- A message is only blocked when its received_at is at/before the
    -- deletion time, so genuinely new messages still get through.
    select exists (
      select 1 from public.deletion_tombstones t
      where t.user_id = v_user
        and t.deleted_at >= coalesce((v_row->>'received_at')::timestamptz, now())
        and (
          t.scope = 'all'
          or (t.scope = 'app' and t.app_package = v_row->>'app_package')
          or (t.scope = 'conversation'
              and (t.conversation_key = v_row->>'conversation_key'
                   or t.conversation_key = v_key))
        )
    ) into v_blocked;
    if v_blocked then
      continue;
    end if;

    insert into public.notifications (
      user_id, device_id, app_package, app_name, sender_name, notification_title,
      message_preview, notification_category, conversation_name, received_at,
      is_read, deduplication_key, is_outgoing, category, conversation_key,
      is_group, origin, account_label, activity_category
    ) values (
      v_user,
      v_device,
      coalesce(v_row->>'app_package', 'com.whatsapp'),
      v_row->>'app_name',
      coalesce(v_row->>'sender_name', ''),
      coalesce(v_row->>'notification_title', ''),
      v_row->>'message_preview',
      v_row->>'notification_category',
      v_row->>'conversation_name',
      coalesce((v_row->>'received_at')::timestamptz, now()),
      coalesce((v_row->>'is_read')::boolean, false),
      coalesce(v_row->>'deduplication_key', 'auto-' || gen_random_uuid()::text),
      coalesce((v_row->>'is_outgoing')::boolean, false),
      coalesce(v_row->>'category', 'message'),
      v_key,
      coalesce((v_row->>'is_group')::boolean, false),
      coalesce(v_row->>'origin', 'notification'),
      v_row->>'account_label',
      v_row->>'activity_category'
    )
    on conflict (user_id, deduplication_key) do nothing;

    if found then
      v_inserted := v_inserted + 1;
    end if;
  end loop;

  return v_inserted;
end;
$$;

grant execute on function public.ingest_notifications(jsonb) to authenticated;

-- ------------------------------------------------------- conversation summary
-- One row per conversation for the app-first dashboard. Security definer is
-- not needed: plain select with RLS is fine, but we still scope by auth.uid().
create or replace function public.conversation_summaries()
returns table (
  app_package    text,
  app_name       text,
  conversation_key text,
  title          text,
  category       text,
  last_at        timestamptz,
  last_preview   text,
  last_is_outgoing boolean,
  last_origin    text,
  message_count  bigint,
  unread_count   bigint,
  archived       boolean
)
language sql
stable
security definer
set search_path = public
as $$
  with latest as (
    select distinct on (n.user_id, n.app_package, n.conversation_key)
      n.user_id, n.app_package, n.app_name, n.conversation_key, n.category,
      coalesce(nullif(n.conversation_name, ''), nullif(n.sender_name, ''),
               nullif(n.notification_title, ''), 'Unknown') as title,
      n.message_preview, n.received_at, n.is_outgoing, n.origin
    from public.notifications n
    where n.user_id = auth.uid()
    order by n.user_id, n.app_package, n.conversation_key, n.received_at desc
  ),
  agg as (
    select n.user_id, n.app_package, n.conversation_key,
           count(*)::bigint as message_count,
           count(*) filter (where not n.is_read)::bigint as unread_count
    from public.notifications n
    where n.user_id = auth.uid()
    group by n.user_id, n.app_package, n.conversation_key
  )
  select l.app_package,
         coalesce(l.app_name, initcap(replace(split_part(l.app_package, '.', -1), '_', ' '))),
         l.conversation_key,
         l.title,
         l.category,
         l.received_at,
         l.message_preview,
         l.is_outgoing,
         l.origin,
         a.message_count,
         a.unread_count,
         coalesce(cm.archived, false)
  from latest l
  join agg a
    on a.user_id = l.user_id
   and a.app_package is not distinct from l.app_package
   and a.conversation_key is not distinct from l.conversation_key
  left join public.conversation_meta cm
    on cm.user_id = l.user_id and cm.conversation_key = l.conversation_key
  order by l.received_at desc;
$$;

grant execute on function public.conversation_summaries() to authenticated;

-- ------------------------------------------------------------- app summary
-- One row per application for the Level-1 dashboard grid.
create or replace function public.app_summaries()
returns table (
  app_package     text,
  app_name        text,
  conversation_count bigint,
  message_count   bigint,
  unread_count    bigint,
  latest_at       timestamptz,
  has_data        boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select n.app_package,
         coalesce(max(n.app_name), initcap(replace(split_part(n.app_package, '.', -1), '_', ' '))),
         count(distinct n.conversation_key)::bigint,
         count(*)::bigint,
         count(*) filter (where not n.is_read)::bigint,
         max(n.received_at),
         true
  from public.notifications n
  where n.user_id = auth.uid()
    and n.category = 'message'
  group by n.app_package
  order by max(n.received_at) desc nulls last;
$$;

grant execute on function public.app_summaries() to authenticated;
