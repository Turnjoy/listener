-- 0009: optional device filter for dashboard summaries.
-- The dashboard lets the user pick one collector phone before browsing apps
-- and conversations; p_device_id scopes both RPCs to that phone's rows.
-- NULL keeps the previous merged-across-devices behaviour.

drop function if exists public.conversation_summaries();
drop function if exists public.app_summaries();

create or replace function public.conversation_summaries(p_device_id uuid default null)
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
  archived       boolean,
  is_group       boolean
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
      and (p_device_id is null or n.device_id = p_device_id)
    order by n.user_id, n.app_package, n.conversation_key, n.received_at desc
  ),
  agg as (
    select n.user_id, n.app_package, n.conversation_key,
           count(*)::bigint as message_count,
           count(*) filter (where not n.is_read)::bigint as unread_count,
           bool_or(n.is_group) as is_group
    from public.notifications n
    where n.user_id = auth.uid()
      and (p_device_id is null or n.device_id = p_device_id)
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
         coalesce(cm.archived, false),
         coalesce(a.is_group, false)
  from latest l
  join agg a
    on a.user_id = l.user_id
   and a.app_package is not distinct from l.app_package
   and a.conversation_key is not distinct from l.conversation_key
  left join public.conversation_meta cm
    on cm.user_id = l.user_id and cm.conversation_key = l.conversation_key
  order by l.received_at desc;
$$;

grant execute on function public.conversation_summaries(uuid) to authenticated;

create or replace function public.app_summaries(p_device_id uuid default null)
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
    and (p_device_id is null or n.device_id = p_device_id)
  group by n.app_package
  order by max(n.received_at) desc nulls last;
$$;

grant execute on function public.app_summaries(uuid) to authenticated;
