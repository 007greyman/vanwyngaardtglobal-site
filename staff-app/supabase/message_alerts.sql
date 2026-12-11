-- Copyright (c) 2026 Jack van Wyngaardt. All rights reserved.
-- Proprietary and confidential. Licensed to Van Wyngaardt Global Ltd. See LICENSE.txt.
-- VWG Staff: phone alerts for new chat messages, for ALL staff (build 31, Jack 10 Dec 2026).
-- Run once, after push.sql, BEFORE the vwg-push function with topic 'message' is deployed and
-- BEFORE the build 31 app goes live. Safe to run again.
--
-- What it does:
--   1. every staff member (not only managers) may subscribe their OWN devices to topic 'message'
--      (recreates push_own_insert / push_own_update; non-managers: topics <@ {brief,test,message});
--   2. new subscriptions default to {brief,test,message} (the app always sends its own list; this
--      default is one a non-manager is also allowed to insert);
--   3. devices already subscribed (managers today, and any staff test devices) get 'message' added,
--      so nobody has to turn alerts off and on again;
--   4. private.push_sent: one row per message already alerted, so each message alerts once however
--      often the app asks (dedupe), and a per-sender flood guard. In schema `private`, which the API
--      does not expose; only the vwg-push function (direct DB connection) reads and writes it.
-- Nothing else is changed or dropped.

-- 1. Who may subscribe to what (own devices only, as before).
drop policy if exists push_own_insert on public.push_subscriptions;
drop policy if exists push_own_update on public.push_subscriptions;
create policy push_own_insert on public.push_subscriptions for insert to authenticated
  with check (staff_id = public.my_staff_id() and (public.is_admin() or topics <@ array['brief', 'test', 'message']));
create policy push_own_update on public.push_subscriptions for update to authenticated
  using (staff_id = public.my_staff_id())
  with check (staff_id = public.my_staff_id() and (public.is_admin() or topics <@ array['brief', 'test', 'message']));

-- 2. Default topics for new rows.
alter table public.push_subscriptions alter column topics set default '{brief,test,message}';

-- 3. Existing devices also get message alerts.
update public.push_subscriptions set topics = array_append(topics, 'message')
  where not ('message' = any(topics));

-- 4. Messages already alerted (dedupe + flood guard). Rows older than 7 days are purged by vwg-push.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
create table if not exists private.push_sent (
  message_id text primary key,
  staff_id   text not null,
  sent_at    timestamptz not null default now()
);
create index if not exists push_sent_staff_idx on private.push_sent (staff_id, sent_at desc);
revoke all on private.push_sent from public, anon, authenticated;
