-- Copyright (c) 2026 Jack van Wyngaardt. All rights reserved.
-- Proprietary and confidential. Licensed to Van Wyngaardt Global Ltd. See LICENSE.txt.
-- VWG Staff: live location for everyone on a site, chauffeurs included (build 28).
-- Run once, after live_location.sql, BEFORE the build 28 app goes live. Safe to run again.
--
-- Replaces records_live_insert and records_live_select so that a site group's whole team,
-- chauffeurs included, may share and see live locations in that group (Jack, 10 Dec 2026).
-- Nothing else changes: direct messages as before, never "All Staff", updates by the sender only,
-- deleting managers only. Since build 27 a share also carries a short route trail (data.trail),
-- cleared when the share ends.

drop policy if exists records_live_insert on public.records;
drop policy if exists records_live_select on public.records;

create policy records_live_insert on public.records for insert to authenticated with check (
  collection = 'liveShares'
  and public.my_staff_id() is not null
  and owner = public.my_staff_id()
  and (
    (data->>'thread' like 'dm:%'
     and public.my_staff_id() = any (string_to_array(substr(data->>'thread', 4), ':')))
    or (data->>'thread' like 'site:%'
        and data->>'thread' in (select 'site:' || unnest(public.my_site_ids())))
  )
);

create policy records_live_select on public.records for select to authenticated using (
  collection = 'liveShares'
  and public.my_staff_id() is not null
  and (
    (data->>'thread' like 'dm:%'
     and public.my_staff_id() = any (string_to_array(substr(data->>'thread', 4), ':')))
    or (data->>'thread' like 'site:%'
        and data->>'thread' in (select 'site:' || unnest(public.my_site_ids())))
  )
);
