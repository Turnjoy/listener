-- Distinguish messages sent by the phone owner (captured via the
-- accessibility reply-capture service) from incoming notifications.
alter table public.notifications
  add column if not exists is_outgoing boolean not null default false;
