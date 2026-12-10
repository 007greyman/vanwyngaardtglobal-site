-- Copyright (c) 2026 Jack van Wyngaardt. All rights reserved.
-- Proprietary and confidential. Licensed to Van Wyngaardt Global Ltd. See LICENSE.txt.
-- VWG Staff: live location in messages (build 25). Run once, after schema.sql, in
-- Dashboard > SQL Editor, BEFORE the build 25 app goes live. Safe to run again.
--
-- Each live location is one row in public.records with collection = 'liveShares':
--   data = { id, thread, staffId, device, startedAt, expiresAt, stoppedAt, stopReason,
--            last: { t, lat, lng, acc } }   (newest point only, no trail)
-- owner = data->>'staffId' (the sender), as for every other record.
--
-- What the existing rules already do for this collection:
--   * managers (is_admin) can read and change every row;
--   * the sender can read their own row (records_select's "else owner = my_staff_id()").
-- What they do not do, and these three policies add (permissive policies are OR-ed with
-- the existing ones; nothing existing is changed or dropped):
--   1. staff may create a live location for themselves only, in a direct message they are
--      part of, or (not chauffeurs) in a site group;
--   2. staff may update only their own live location (to send new points or stop it);
--   3. the other person in that direct message, and the site's team in a site group
--      (except chauffeurs), may read it. Nobody else can.
-- Deleting stays managers only. Live locations follow the same retention as 'positions'
-- (kept in records; old versions in private.records_history purged after 90 days).

drop policy if exists records_live_insert on public.records;
drop policy if exists records_live_update on public.records;
drop policy if exists records_live_select on public.records;

create policy records_live_insert on public.records for insert to authenticated with check (
  collection = 'liveShares'
  and public.my_staff_id() is not null
  and owner = public.my_staff_id()
  and (
    (data->>'thread' like 'dm:%'
     and public.my_staff_id() = any (string_to_array(substr(data->>'thread', 4), ':')))
    or (data->>'thread' like 'site:%'
        and not public.my_is_chauffeur()
        and data->>'thread' in (select 'site:' || unnest(public.my_site_ids())))
  )
);

create policy records_live_update on public.records for update to authenticated
  using (collection = 'liveShares' and public.my_staff_id() is not null and owner = public.my_staff_id())
  with check (collection = 'liveShares' and public.my_staff_id() is not null and owner = public.my_staff_id());

create policy records_live_select on public.records for select to authenticated using (
  collection = 'liveShares'
  and public.my_staff_id() is not null
  and (
    (data->>'thread' like 'dm:%'
     and public.my_staff_id() = any (string_to_array(substr(data->>'thread', 4), ':')))
    or (data->>'thread' like 'site:%'
        and not public.my_is_chauffeur()
        and data->>'thread' in (select 'site:' || unnest(public.my_site_ids())))
  )
);
