-- Copyright (c) 2026 Jack van Wyngaardt. All rights reserved.
-- Proprietary and confidential. Licensed to Van Wyngaardt Global Ltd. See LICENSE.txt.
-- VWG Staff: live location shares are deleted 90 days after they end (build 32, staff privacy notice).
-- Run once, after live_location*.sql, sos_recce.sql and the change-history set-up (private.records_history with
-- its trigger records_keep_history and nightly job vwg-history-purge), in Dashboard > SQL Editor.
-- Safe to run again. Running it deletes nothing: the first deletion happens at the next 03:25 UTC.
--
-- What was missing: vwg-history-purge (03:15) removes OLD versions of records 90 days after they were
-- replaced, but the liveShares row itself, with the last position, stayed in public.records for ever.
--
-- What this adds: job vwg-live-share-purge (daily, 03:25 UTC) calls private.purge_live_shares(), which
--   1. deletes every liveShares row that ended more than 90 days ago. A share ends when it is stopped or at its
--      end time, whichever is first. A running share is never touched;
--   2. then deletes the history of those shares. This is the important part: deleting a row fires
--      records_keep_history, which saves the deleted version, last position included, as a new history row
--      dated today, so vwg-history-purge would keep it another 90 days. The same goes for a route trail that
--      a phone only emptied weeks after the share ended. History of live shares is therefore removed by when
--      the SHARE ended, not by when the history row was written.
--   Both steps are one transaction: if either fails nothing is deleted, and the job tries again the next night.
--   The history trigger is not switched off, so every other record keeps its 90-day safety net.
--
-- Kept on purpose: the row of a share started by an SOS whose alert record still exists, because the notice
-- keeps positions "needed for an incident record". Delete that alert record and the share goes too.
-- To include them instead, remove the "and not exists (...)" lines and run this file again.
--
-- The job runs once a day, so a share is gone at most 24 hours after its 90 days are up.

-- When a share ended. A missing or unreadable date falls back to when the row was last written.
create or replace function private.live_share_ended(d jsonb, fallback timestamptz) returns timestamptz
language plpgsql stable set search_path = '' as $$
begin
  return coalesce(least((d->>'stoppedAt')::timestamptz, (d->>'expiresAt')::timestamptz), fallback);
exception when others then
  return fallback;
end
$$;

create or replace function private.purge_live_shares() returns integer
language plpgsql set search_path = '' as $$
declare
  cutoff timestamptz := now() - interval '90 days';
  gone text[];
begin
  with d as (
    delete from public.records r
    where r.collection = 'liveShares'
      and private.live_share_ended(r.data, r.updated_at) < cutoff
      and not exists (select 1 from public.records a
                      where a.collection = 'sosAlerts' and a.id = r.data->>'sos')
    returning r.id
  )
  select coalesce(array_agg(id), '{}') into gone from d;
  -- A separate statement, so it also sees the rows the trigger has just written.
  delete from private.records_history h
  where h.collection = 'liveShares'
    and (h.id = any(gone) or private.live_share_ended(h.data, h.changed_at) < cutoff);
  return cardinality(gone);
end
$$;
revoke all on function private.live_share_ended(jsonb, timestamptz) from public, anon, authenticated;
revoke all on function private.purge_live_shares() from public, anon, authenticated;

-- Same name = replaced, so running this file again never makes a second job.
select cron.schedule('vwg-live-share-purge', '25 3 * * *', 'select private.purge_live_shares()');

-- Check first what would go (changes nothing):
--   select id, private.live_share_ended(data, updated_at) as ended from public.records
--   where collection = 'liveShares' and private.live_share_ended(data, updated_at) < now() - interval '90 days';

-- ---------- Undo ----------
-- Stops future deletions. Positions already deleted cannot be brought back (that is the point).
/*
select cron.unschedule('vwg-live-share-purge');
drop function if exists private.purge_live_shares();
drop function if exists private.live_share_ended(jsonb, timestamptz);
*/
