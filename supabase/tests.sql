-- NotifyBridge database smoke tests.
-- Run in the Supabase SQL Editor AFTER migrations, inside a transaction you
-- roll back (or on a scratch project). Requires two test auth users; create
-- them via the dashboard sign-up flow first and substitute their UUIDs.
--
-- These verify RLS isolation and slot assignment. They are manual checks,
-- not automated CI — run them once after setup.

-- Setup: create users u1, u2 in Supabase Auth, then:
--   insert into public.profiles(id) values ('<u1>'), ('<u2>') on conflict do nothing;

-- 1. Slot assignment: simulate register_device for u1 three times.
--    (Run as u1 via PostgREST rpc, or test the function directly with
--     set local role authenticated; set request.jwt.claim.sub.)
-- Expected: slots 1, 2, 3 assigned; 4th call raises SLOTS_FULL.

-- 2. RLS isolation check (as u1):
--   select * from public.devices;         -- only u1's devices
--   select * from public.notifications;   -- only u1's notifications
--   insert into public.notifications (user_id, device_id, sender_name,
--     received_at, deduplication_key)
--   values ('<u2>', '<u1-device-id>', 'x', now(), 'bad');
--   -- expected: RLS violation error

-- 3. Dedup check:
--   insert two notifications with the same (user_id, deduplication_key);
--   -- expected: unique violation on the second insert.

-- 4. Realtime check:
--   In the dashboard, insert a notification row as u1 and confirm the PWA
--   updates without refresh (subscription to public.notifications).
