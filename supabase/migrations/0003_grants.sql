-- Grant table privileges to Supabase API roles.
-- RLS policies still restrict rows to auth.uid(); these grants only
-- allow the roles to attempt the operations at all.

grant usage on schema public to anon, authenticated, service_role;

grant select, insert, update, delete on public.profiles      to authenticated;
grant select, insert, update, delete on public.devices       to authenticated;
grant select, insert, update, delete on public.notifications to authenticated;

grant select on public.profiles to anon;

grant all on public.profiles      to service_role;
grant all on public.devices       to service_role;
grant all on public.notifications to service_role;

grant execute on function public.register_device(text, text) to authenticated;
grant execute on function public.handle_new_user()           to service_role;
