-- The shared ledger: who may start a session, and what the day has cost. The same rules as ledger.mjs, for many servers.
-- Each operation is one function call, so one transaction. `reserve` first locks the one row of live.service, so starts
-- happen one after another, at midnight too, and two servers can't both take the last place. Safe to run again.

create schema if not exists live;

create table if not exists live.service (
  one boolean primary key default true check (one),
  is_on boolean not null default false,                 -- the off switch. A new service starts switched off
  shut_until timestamptz not null default '-infinity',  -- a provider ran out of money or refused us
  shut_for text not null default 'provider' check (shut_for in ('provider', 'resting'))  -- resting: the day's budget is spent
);
insert into live.service default values on conflict do nothing;

-- One row a day stays, for the money and the count of refusals. `salt` turns a visitor's name into one that nobody can
-- turn back once the salt is gone.
create table if not exists live.days (day date primary key, salt text, spent bigint not null default 0, refused jsonb not null default '{}');
create table if not exists live.visits (day date, visitor text, mode text, n int not null, primary key (day, visitor, mode));
create table if not exists live.sessions (id text primary key, mode text not null, visitor text not null, cost bigint not null, day date not null, until timestamptz not null);

-- The store's own clock, not a server's. Tests replace it.
create or replace function live.clock() returns timestamptz language sql volatile as 'select clock_timestamp()';

-- Forgets who came before yesterday, and sessions that died without a word: their money stays spent.
create or replace function live.tidy(t timestamptz) returns void language plpgsql set search_path = '' as $$
begin
  delete from live.sessions where until <= t;
  delete from live.visits where day < (t at time zone 'UTC')::date - 1;
  update live.days set salt = null where day < (t at time zone 'UTC')::date - 1 and salt is not null;
end $$;

create or replace function live.count_refusals(d date, reason text, n int) returns void language sql set search_path = '' as $$
  insert into live.days (day, refused) values (d, jsonb_build_object(reason, n))
  on conflict (day) do update set refused = live.days.refused || jsonb_build_object(reason, coalesce((live.days.refused ->> reason)::int, 0) + n);
$$;

-- Null when the session may start, or why it may not. The caller makes the id, so asking twice reserves once.
create or replace function live.reserve(p_id text, p_mode text, p_visitor text, p_cost bigint, p_day bigint, p_portions int,
  p_together int, p_visits int, p_at_once int, p_session_ms int) returns text language plpgsql set search_path = '' set lock_timeout = '1500ms' as $$
declare s record; d record; t timestamptz; today date; who text; why text; step int;
begin
  if p_id is null or p_mode is null or p_visitor is null or p_cost is null or p_cost <= 0 or p_day is null or p_portions is null
    or p_together is null or p_visits is null or p_at_once is null or p_session_ms is null then raise exception 'a session needs a cost and every limit'; end if;
  select * into strict s from live.service for update;
  t := live.clock(); today := (t at time zone 'UTC')::date;
  perform live.tidy(t);
  if exists (select from live.sessions where id = p_id) then return null; end if;
  insert into live.days (day, salt) values (today, gen_random_uuid()::text || gen_random_uuid()::text)
    on conflict (day) do update set salt = coalesce(live.days.salt, excluded.salt);
  select * into strict d from live.days where day = today;
  who := encode(sha256(convert_to(d.salt || p_visitor, 'UTF8')), 'hex');
  step := floor(extract(epoch from (t at time zone 'UTC') - today) * p_portions / 86400) + 1; -- how many portions are free by now
  why := case
    when not s.is_on then 'off'
    when s.shut_until > t then s.shut_for
    when (select count(*) from live.sessions where visitor = who and mode = p_mode) >= p_together then 'already'
    when coalesce((select n from live.visits where day = today and visitor = who and mode = p_mode), 0) >= p_visits then 'visitor'
    when (select count(*) from live.sessions where mode = p_mode) >= p_at_once then 'busy'
    when (d.spent + p_cost) * p_portions > p_day * step then 'budget'
  end;
  if why is not null then perform live.count_refusals(today, why, 1); return why; end if;
  update live.days set spent = spent + p_cost where day = today;
  insert into live.visits values (today, who, p_mode, 1) on conflict (day, visitor, mode) do update set n = live.visits.n + 1;
  insert into live.sessions values (p_id, p_mode, who, p_cost, today, t + p_session_ms * interval '1 ms' + interval '1 minute');
  return null;
end $$;

-- The session is over. Null or a negative cost means unknown: the worst case stays. A second call finds nothing to do.
create or replace function live.settle(p_id text, p_cost bigint) returns void language plpgsql set search_path = '' set lock_timeout = '1500ms' as $$
declare r record;
begin
  delete from live.sessions where id = p_id returning * into r;
  if found and p_cost >= 0 then update live.days set spent = spent + p_cost - r.cost where day = r.day; end if;
end $$;

-- Why nothing may run now, or null. Running sessions ask every two seconds, so it takes no lock unless there is something to forget.
create or replace function live.closed() returns text language plpgsql set search_path = '' set lock_timeout = '1500ms' as $$
declare s record; t timestamptz := live.clock();
begin
  if exists (select from live.days where day < (t at time zone 'UTC')::date - 1 and salt is not null) then
    perform from live.service for update;
    perform live.tidy(t);
  end if;
  select * into strict s from live.service;
  return case when not s.is_on then 'off' when s.shut_until > t then s.shut_for end;
end $$;

create or replace function live.shut(p_ms int, p_why text) returns void language sql set search_path = '' set lock_timeout = '1500ms' as $$
  update live.service set shut_for = p_why, shut_until = live.clock() + p_ms * interval '1 ms' where shut_until < live.clock() + p_ms * interval '1 ms'; -- the longest one counts
$$;

-- What the door turned away, added up by each server once a minute.
create or replace function live.refused(p_counts jsonb) returns void language sql set search_path = '' set lock_timeout = '1500ms' as $$
  select live.count_refusals((live.clock() at time zone 'UTC')::date, key, value::int) from jsonb_each_text(p_counts);
$$;
