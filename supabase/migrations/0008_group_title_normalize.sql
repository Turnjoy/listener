-- 0008: merge WhatsApp group conversations split by volatile titles.
-- Captures stored group titles like "Group (5 messages)" or
-- "Group (5 messages): ~ Sender" / "Group: ~ Sender", producing a different
-- conversation_key per message count and per leading sender. Normalize the
-- conversation identity to the bare group name and recover the real sender.
with src as (
  select id, app_package, account_label, conversation_name, sender_name,
    notification_title,
    case
      when conversation_name ~ '\(\d+ messages?\)' then
        regexp_replace(conversation_name, '\s*\(\d+ messages?\)\s*(:.*)?$', '')
      when conversation_name ~ ':\s*~\s' then
        regexp_replace(conversation_name, '\s*:\s*~\s.*$', '')
      else null
    end as gname
  from public.notifications
  where is_group
    and app_package in ('com.whatsapp', 'com.whatsapp.w4b')
),
upd as (
  select s.id, s.gname,
    -- Real sender: text after "(N messages): ~" or after ": ~" in whichever
    -- field carries the volatile title.
    coalesce(
      nullif(regexp_replace(s.notification_title,
        '^.*\(\d+ messages?\)\s*:\s*~?\s*', ''), s.notification_title),
      nullif(regexp_replace(s.sender_name,
        '^.*\(\d+ messages?\)\s*:\s*~?\s*', ''), s.sender_name),
      nullif(regexp_replace(coalesce(s.notification_title, ''),
        '^.*:\s*~\s*', ''), coalesce(s.notification_title, '')),
      s.sender_name
    ) as sname
  from src s
  where s.gname is not null and s.gname <> s.conversation_name
)
update public.notifications n
   set conversation_name = u.gname,
       conversation_key  = n.app_package || '|' || coalesce(n.account_label, '') || '|' || lower(u.gname),
       sender_name       = case
         when u.sname ~ '\(\d+ messages?\)' then u.gname
         else u.sname
       end
  from upd u
 where n.id = u.id;
