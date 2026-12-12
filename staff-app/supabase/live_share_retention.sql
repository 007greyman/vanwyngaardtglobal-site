-- Copyright (c) 2026 Jack van Wyngaardt. All rights reserved.
-- Proprietary and confidential. Licensed to Van Wyngaardt Global Ltd. See LICENSE.txt.
-- VWG Staff: live location shares and shift positions are deleted 90 days after they end (build 32, staff
-- privacy notice).
-- Run once, after live_location*.sql, sos_recce.sql and the change-history set-up (private.records_history with
-- its trigger records_keep_history and nightly job vwg-history-purge), in Dashboard > SQL Editor.
-- Safe to run again. Running it deletes nothing: the first deletion happens at the next 03:25 UTC.
--
-- What was missing: vwg-history-purge (03:15) removes OLD versions of records 90 days after they were
-- replaced, but the liveShares row (last position) and the positions row (the whole shift's points) themselves
-- stayed in public.records for ever.
--
-- What this adds: job vwg-location-purge (daily, 03:25 UTC) calls private.purge_locations(), which
--   1. deletes every liveShares row that ended more than 90 days ago (a share ends when it is stopped or at its
--      end time, whichever is first; a running share is never touched), and every positions row whose last point
--      is more than 90 days old (points are only saved while clocked in, so that is the end of the shift);
--   2. then deletes the history of those rows. This is the important part: deleting a row fires
--      records_keep_history, which saves the deleted version, last position included, as a new history row
--      dated today, so vwg-history-purge would keep it another 90 days. The same goes for a route trail that
--      a phone only emptied weeks after the share ended. Their history is therefore removed by when
--      the SHARE or SHIFT ended, not by when the history row was written.
--   Both steps are one transaction: if either fails nothing is deleted, and the job tries again the next night.
--   The history trigger is not switched off, so every other record keeps its 90-day safety net.
--
-- Kept on purpose: the row of a share started by an SOS whose alert record still exists, because the notice
-- keeps positions "needed for an incident record". Delete that alert record and the share goes too.
-- Shift positions have no such exception. To include those shares too, remove the "and not exists (...)" lines and run this file again.
--
-- The job runs once a day, so a position is gone at most 24 hours after its 90 days are up.
--
-- NOT covered: the single positions saved with a clock-in / clock-out (entries), welfare check, SOS or recce photo.
-- They stay with those records, and the staff privacy notice says so.

-- When a share or a shift's positions ended. A missing or unreadable date falls back to when the row was last
-- written; a last point dated after that (a phone with a wrong clock) is brought back to it.
create or replace function private.location_ended(coll text, d jsonb, written timestamptz) returns timestamptz
language plpgsql stable set search_path = '' as $$
begin
  if coll = 'positions' then
    return least((d->'last'->>'t')::timestamptz, written);
  end if;
  return coalesce(least((d->>'stoppedAt')::timestamptz, (d->>'expiresAt')::timestamptz), written);
exception when others then
  return written;
end
$$;

create or replace function private.purge_locations() returns integer
language plpgsql set search_path = '' as $$
declare
  cutoff timestamptz := now() - interval '90 days';
  gone text[];
begin
  with d as (
    delete from public.records r
    where r.collection in ('liveShares', 'positions')
      and private.location_ended(r.collection, r.data, r.updated_at) < cutoff
      and not exists (select 1 from public.records a
                      where r.collection = 'liveShares' and a.collection = 'sosAlerts' and a.id = r.data->>'sos')
    returning r.collection || '/' || r.id as k
  )
  select coalesce(array_agg(k), '{}') into gone from d;
  -- A separate statement, so it also sees the rows the trigger has just written.
  delete from private.records_history h
  where h.collection in ('liveShares', 'positions')
    and (h.collection || '/' || h.id = any(gone) or private.location_ended(h.collection, h.data, h.changed_at) < cutoff);
  return cardinality(gone);
end
$$;
revoke all on function private.location_ended(text, jsonb, timestamptz) from public, anon, authenticated;
revoke all on function private.purge_locations() from public, anon, authenticated;

-- Same name = replaced, so running this file again never makes a second job.
select cron.schedule('vwg-location-purge', '25 3 * * *', 'select private.purge_locations()');

-- Check first what would go (changes nothing):
--   select collection, id, private.location_ended(collection, data, updated_at) as ended from public.records
--   where collection in ('liveShares', 'positions')
--     and private.location_ended(collection, data, updated_at) < now() - interval '90 days';

-- ---------- Undo ----------
-- Stops future deletions. Positions already deleted cannot be brought back (that is the point).
/*
select cron.unschedule('vwg-location-purge');
drop function if exists private.purge_locations();
drop function if exists private.location_ended(text, jsonb, timestamptz);
*/
