-- Copyright (c) 2026 Jack van Wyngaardt. All rights reserved.
-- Proprietary and confidential. Licensed to Van Wyngaardt Global Ltd. See LICENSE.txt.
-- VWG Staff: limits for live routing (build 33). Run once in Dashboard > SQL Editor BEFORE the vwg-routes
-- function is deployed. Safe to run again; it changes nothing that already exists.
--
-- private.routes_usage counts Google calls per person per day, so one phone or a fault can't run up a bill.
-- It holds a staff id and numbers only: no positions, places, times or anything from Google. Kept 35 days.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table if not exists private.routes_usage (
  day      date not null,
  staff_id text not null,
  op       text not null check (op in ('routes', 'drive')),
  calls    int  not null default 0,
  units    int  not null default 0,   -- what Google bills: 1 per route request, 1 per destination
  minute   timestamptz not null,
  minute_calls int not null default 0,
  primary key (day, staff_id, op)
);
alter table private.routes_usage enable row level security;
revoke all on private.routes_usage from public, anon, authenticated;

-- Takes one call from the allowance. Returns 'ok', 'user_minute', 'user_day' or 'day_cap'; only 'ok' counts it.
create or replace function private.routes_take(p_staff text, p_op text, p_units int, p_user_minute int, p_user_day int, p_day_cap int)
returns text language plpgsql set search_path = '' as $$
declare
  d date := (now() at time zone 'Europe/London')::date;
  m timestamptz := date_trunc('minute', now());
begin
  perform pg_advisory_xact_lock(hashtext('private.routes_take'));   -- one at a time, so the caps are exact
  if (select coalesce(sum(u.minute_calls), 0) from private.routes_usage u where u.staff_id = p_staff and u.minute = m) >= p_user_minute then
    return 'user_minute';
  end if;
  if (select coalesce(sum(u.calls), 0) from private.routes_usage u where u.day = d and u.staff_id = p_staff) >= p_user_day then
    return 'user_day';
  end if;
  if (select coalesce(sum(u.units), 0) from private.routes_usage u where u.day = d and u.op = p_op) + p_units > p_day_cap then
    return 'day_cap';
  end if;
  insert into private.routes_usage as u (day, staff_id, op, calls, units, minute, minute_calls)
    values (d, p_staff, p_op, 1, p_units, m, 1)
    on conflict (day, staff_id, op) do update set calls = u.calls + 1, units = u.units + excluded.units,
      minute_calls = case when u.minute = excluded.minute then u.minute_calls + 1 else 1 end, minute = excluded.minute;
  delete from private.routes_usage u where u.day < d - 35;
  return 'ok';
end
$$;
revoke execute on function private.routes_take(text, text, int, int, int, int) from public, anon, authenticated;
