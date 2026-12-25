-- 0006: expose is_group on conversation summaries so the dashboard can
-- badge group threads and show per-sender attribution inside them.
drop function if exists public.conversation_summaries();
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
    order by n.user_id, n.app_package, n.conversation_key, n.received_at desc
  ),
  agg as (
    select n.user_id, n.app_package, n.conversation_key,
           count(*)::bigint as message_count,
           count(*) filter (where not n.is_read)::bigint as unread_count,
           bool_or(n.is_group) as is_group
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

grant execute on function public.conversation_summaries() to authenticated;
