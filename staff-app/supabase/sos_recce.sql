-- Copyright (c) 2026 Jack van Wyngaardt. All rights reserved.
-- Proprietary and confidential. Licensed to Van Wyngaardt Global Ltd. See LICENSE.txt.
-- VWG Staff: SOS / duress alarms + route recces (build 32, Jack 11 Dec 2026).
-- Run once, after schema.sql, need_to_know.sql, live_location*.sql, push.sql and message_alerts.sql,
-- in Dashboard > SQL Editor, BEFORE vwg-push with topic 'sos' is deployed and BEFORE the build 32 app
-- goes live. Safe to run again. Nothing existing is dropped except the two push policies it recreates.
--
-- 1. sosAlerts (public.records, collection 'sosAlerts', owner = data->>'staffId' = the sender):
--      data = { id, staffId, type: 'sos'|'duress', status: 'open'|'acknowledged'|'resolved', createdAt,
--               siteId, shiftId, entryId, geo{t,lat,lng,acc}, liveShareId, thread,
--               acks: [{by, at}], resolvedAt, resolvedBy, resolution, log: [{t, by, ev, note}] }
--    * insert: staff for themselves only, type sos|duress, on no site or on one of their own sites;
--    * read:   managers all (existing rules); the sender their own (existing "else owner" rule);
--              staff on the same job (my_site_ids()) an SOS, NEVER a duress;
--    * update: managers (existing); the sender (resolve, link the live share); staff on the same job may
--              only add their own acknowledgement to an SOS (the trigger below rebuilds the row, so nothing
--              else can be changed that way);
--    * delete: managers only (existing). Every version is kept in private.records_history as for all records.
-- 2. recces (collection 'recces', owner = the author): insert/update/delete by the author (managers: all),
--    on no site or one of their own sites; read by the author, the team on that site (my_site_ids()) and managers.
-- 3. Phone alerts: every staff member may subscribe their own devices to topic 'sos'; existing devices get it.
-- 4. private.sos_sent: when each alert was last alarmed (repeats every >= 55 s while open; abuse guard).
--
-- Privacy: an SOS (and a duress alert, where the phone already allows location) automatically shares the
-- sender's live location for 60 minutes (liveShares, existing rules; the route trail is emptied when it ends).
-- Update the staff privacy notice before go-live.

-- ---------- 1. sosAlerts ----------
drop policy if exists records_sos_insert on public.records;
drop policy if exists records_sos_select on public.records;
drop policy if exists records_sos_update on public.records;

-- The app saves with an upsert (insert ... on conflict do update), and Postgres checks the INSERT rule even
-- when the row is already there. So a teammate's acknowledgement needs this: true only for an SOS that
-- already exists on one of the caller's own sites (the update rule and the guard below then apply).
create or replace function public.sos_on_my_site(alert_id text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.records r
    where r.collection = 'sosAlerts' and r.id = alert_id
      and r.data->>'type' = 'sos' and r.data->>'siteId' = any(public.my_site_ids()))
$$;
revoke execute on function public.sos_on_my_site(text) from public, anon;
grant execute on function public.sos_on_my_site(text) to authenticated;

create policy records_sos_insert on public.records for insert to authenticated with check (
  collection = 'sosAlerts'
  and public.my_staff_id() is not null
  and (
    (owner = public.my_staff_id()
     and data->>'type' in ('sos', 'duress')
     and (data->>'siteId' is null or data->>'siteId' = any(public.my_site_ids())))
    or public.sos_on_my_site(id)
  )
);

create policy records_sos_select on public.records for select to authenticated using (
  collection = 'sosAlerts'
  and public.my_staff_id() is not null
  and data->>'type' = 'sos'
  and data->>'siteId' = any(public.my_site_ids())
);

create policy records_sos_update on public.records for update to authenticated
  using (
    collection = 'sosAlerts' and public.my_staff_id() is not null
    and (owner = public.my_staff_id()
         or (data->>'type' = 'sos' and data->>'siteId' = any(public.my_site_ids())))
  )
  with check (
    collection = 'sosAlerts' and public.my_staff_id() is not null
    and (owner = public.my_staff_id()
         or (data->>'type' = 'sos' and data->>'siteId' = any(public.my_site_ids())))
  );

-- What non-managers may change (managers and dashboard edits are not limited).
create or replace function public.records_sos_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  me text := public.my_staff_id();
  ack jsonb;
begin
  if auth.uid() is null or public.is_admin() then
    return new;
  end if;
  if new.collection = 'sosAlerts' then
    if tg_op = 'INSERT' then
      -- An upsert of an alert that already exists: the UPDATE branch below decides what may change. (Resetting it
      -- here would carry over to the update, and nobody could ever end their own SOS.)
      if exists (select 1 from public.records r where r.collection = new.collection and r.id = new.id) then
        return new;
      end if;
      -- A new alert always starts open, unacknowledged and unresolved.
      new.data := (new.data || jsonb_build_object('status', 'open', 'acks', '[]'::jsonb))
                  - 'resolvedAt' - 'resolvedBy' - 'resolution';
      return new;
    end if;
    if old.owner = me then
      -- The sender: may resolve and link the live share; who/what/when and the acknowledgements stay as they were.
      if old.data->>'status' = 'resolved' then
        new.data := old.data;
        return new;
      end if;
      new.data := new.data || jsonb_build_object(
        'staffId', old.data->'staffId', 'type', old.data->'type', 'createdAt', old.data->'createdAt',
        'siteId', old.data->'siteId', 'acks', coalesce(old.data->'acks', '[]'::jsonb),
        'status', case when new.data->>'status' = 'resolved' then 'resolved' else old.data->>'status' end);
      if old.data->>'type' = 'duress' and new.data->>'status' = 'resolved' then
        new.data := (new.data || jsonb_build_object('status', old.data->>'status'))
                    - 'resolvedAt' - 'resolvedBy' - 'resolution';   -- only managers close a duress alert
      end if;
      return new;
    end if;
    -- Someone on the same job: only their own acknowledgement is added, nothing else changes.
    if old.data->>'status' = 'resolved'
       or exists (select 1 from jsonb_array_elements(coalesce(old.data->'acks', '[]'::jsonb)) a where a->>'by' = me) then
      new.data := old.data;
      return new;
    end if;
    ack := jsonb_build_object('by', me, 'at', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'));
    new.data := old.data || jsonb_build_object(
      'acks', coalesce(old.data->'acks', '[]'::jsonb) || jsonb_build_array(ack),
      'status', case when old.data->>'status' = 'open' then 'acknowledged' else old.data->>'status' end,
      'log', coalesce(old.data->'log', '[]'::jsonb) || jsonb_build_array(jsonb_build_object('t', ack->'at', 'by', me, 'ev', 'acknowledged')));
    return new;
  end if;
  if new.collection = 'recces' and tg_op = 'UPDATE' then
    -- The author stays the author.
    new.data := new.data || jsonb_build_object('staffId', old.data->'staffId');
  end if;
  return new;
end
$$;
revoke execute on function public.records_sos_guard() from public, anon, authenticated;
drop trigger if exists records_sos_guard on public.records;
create trigger records_sos_guard before insert or update on public.records
  for each row when (new.collection in ('sosAlerts', 'recces'))
  execute function public.records_sos_guard();

-- ---------- 2. recces ----------
drop policy if exists records_recce_insert on public.records;
drop policy if exists records_recce_select on public.records;
drop policy if exists records_recce_update on public.records;
drop policy if exists records_recce_delete on public.records;

create policy records_recce_insert on public.records for insert to authenticated with check (
  collection = 'recces' and public.my_staff_id() is not null and owner = public.my_staff_id()
  and (data->>'siteId' is null or data->>'siteId' = any(public.my_site_ids()))
);
create policy records_recce_select on public.records for select to authenticated using (
  collection = 'recces' and public.my_staff_id() is not null
  and data->>'siteId' = any(public.my_site_ids())
);
create policy records_recce_update on public.records for update to authenticated
  using (collection = 'recces' and public.my_staff_id() is not null and owner = public.my_staff_id())
  with check (collection = 'recces' and public.my_staff_id() is not null and owner = public.my_staff_id()
              and (data->>'siteId' is null or data->>'siteId' = any(public.my_site_ids())));
create policy records_recce_delete on public.records for delete to authenticated using (
  collection = 'recces' and public.my_staff_id() is not null and owner = public.my_staff_id()
);

-- ---------- 3. Phone alerts: topic 'sos' for everyone ----------
drop policy if exists push_own_insert on public.push_subscriptions;
drop policy if exists push_own_update on public.push_subscriptions;
create policy push_own_insert on public.push_subscriptions for insert to authenticated
  with check (staff_id = public.my_staff_id() and (public.is_admin() or topics <@ array['brief', 'test', 'message', 'sos']));
create policy push_own_update on public.push_subscriptions for update to authenticated
  using (staff_id = public.my_staff_id())
  with check (staff_id = public.my_staff_id() and (public.is_admin() or topics <@ array['brief', 'test', 'message', 'sos']));
alter table public.push_subscriptions alter column topics set default '{brief,test,message,sos}';
update public.push_subscriptions set topics = array_append(topics, 'sos') where not ('sos' = any(topics));

-- ---------- 4. private.sos_sent ----------
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
create table if not exists private.sos_sent (
  alert_id text primary key,
  staff_id text not null,
  n        int not null default 1,
  first_at timestamptz not null default now(),
  last_at  timestamptz not null default now()
);
create index if not exists sos_sent_staff_idx on private.sos_sent (staff_id, first_at desc);
revoke all on private.sos_sent from public, anon, authenticated;

-- ---------- Undo (only if build 32 is withdrawn; go back to the build 31 app first) ----------
-- Alerts and recces already saved are kept (managers can still read them).
/*
begin;
drop trigger if exists records_sos_guard on public.records;
drop policy if exists records_sos_insert on public.records;
drop policy if exists records_sos_select on public.records;
drop policy if exists records_sos_update on public.records;
drop policy if exists records_recce_insert on public.records;
drop policy if exists records_recce_select on public.records;
drop policy if exists records_recce_update on public.records;
drop policy if exists records_recce_delete on public.records;
drop function if exists public.records_sos_guard();
drop function if exists public.sos_on_my_site(text);
update public.push_subscriptions set topics = array_remove(topics, 'sos') where 'sos' = any(topics);
alter table public.push_subscriptions alter column topics set default '{brief,test,message}';
drop policy if exists push_own_insert on public.push_subscriptions;
drop policy if exists push_own_update on public.push_subscriptions;
create policy push_own_insert on public.push_subscriptions for insert to authenticated
  with check (staff_id = public.my_staff_id() and (public.is_admin() or topics <@ array['brief', 'test', 'message']));
create policy push_own_update on public.push_subscriptions for update to authenticated
  using (staff_id = public.my_staff_id())
  with check (staff_id = public.my_staff_id() and (public.is_admin() or topics <@ array['brief', 'test', 'message']));
drop table if exists private.sos_sent;
commit;
*/
