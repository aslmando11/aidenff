-- AidenFF database schema for the Supabase free tier.
-- Run this whole file once in Supabase → SQL Editor → New query → Run.
-- It is safe to run again; it only creates what is missing and replaces functions.
--
-- Every table has row-level security so each user can only read and write
-- their own rows. The site talks to the database through the functions at the
-- bottom, which run as the logged-in user (so the same security rules apply).

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text,
  created_at timestamptz not null default now()
);

create table if not exists public.leagues (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  source text not null default 'yahoo',          -- yahoo | sleeper | espn
  external_id text not null,                      -- the league ID on that site
  name text,
  season int,
  current_week int,
  scoring_format text,
  my_team_id text,
  settings jsonb not null default '{}'::jsonb,    -- stat values, roster slots, FAAB, deadlines…
  draft jsonb not null default '[]'::jsonb,
  matches jsonb not null default '{}'::jsonb,     -- manual player matches
  synced_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (user_id, source, external_id)
);

create table if not exists public.teams (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  league_id uuid not null references public.leagues (id) on delete cascade,
  team_id text,
  name text,
  manager text,
  logo_url text,
  wins int,
  losses int,
  ties int,
  points_for numeric,
  points_against numeric,
  rank int,
  streak text,
  waiver_priority int,
  faab_left numeric,
  is_mine boolean not null default false,
  raw jsonb not null default '{}'::jsonb
);

create table if not exists public.rosters (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  league_id uuid not null references public.leagues (id) on delete cascade,
  team_id text,
  yahoo_id text,
  player_id text,                                 -- matched AidenFF player id
  name text,
  positions jsonb,
  nfl_team text,
  slot text,
  injury text,
  bye int,
  points_week numeric,
  points_season numeric,
  raw jsonb not null default '{}'::jsonb
);

create table if not exists public.matchups (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  league_id uuid not null references public.leagues (id) on delete cascade,
  week int,
  team_a text,
  score_a numeric,
  team_b text,
  score_b numeric,
  projected_a numeric,
  projected_b numeric,
  raw jsonb not null default '{}'::jsonb
);

create table if not exists public.transactions (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  league_id uuid not null references public.leagues (id) on delete cascade,
  date text,
  type text,
  team_id text,
  player text,
  yahoo_id text,
  raw jsonb not null default '{}'::jsonb
);

create table if not exists public.yahoo_rankings (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  league_id uuid not null references public.leagues (id) on delete cascade,
  view text,                                      -- ros_projected | week_projected | season_actual
  position text,
  rank int,
  yahoo_id text,
  player_id text,
  name text,
  nfl_team text,
  owner_team_id text,
  scoring_format text,
  raw jsonb not null default '{}'::jsonb
);

create table if not exists public.user_rankings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  list_id text not null,
  name text,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  unique (user_id, list_id)
);

create table if not exists public.settings (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create index if not exists teams_league_idx on public.teams (league_id);
create index if not exists rosters_league_idx on public.rosters (league_id);
create index if not exists matchups_league_idx on public.matchups (league_id);
create index if not exists transactions_league_idx on public.transactions (league_id);
create index if not exists yahoo_rankings_league_idx on public.yahoo_rankings (league_id);
create index if not exists teams_user_idx on public.teams (user_id);
create index if not exists rosters_user_idx on public.rosters (user_id);
create index if not exists matchups_user_idx on public.matchups (user_id);
create index if not exists transactions_user_idx on public.transactions (user_id);
create index if not exists yahoo_rankings_user_idx on public.yahoo_rankings (user_id);

-- ---------------------------------------------------------------------------
-- Row-level security: users can only see and change their own rows.
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.leagues enable row level security;
alter table public.teams enable row level security;
alter table public.rosters enable row level security;
alter table public.matchups enable row level security;
alter table public.transactions enable row level security;
alter table public.yahoo_rankings enable row level security;
alter table public.user_rankings enable row level security;
alter table public.settings enable row level security;

drop policy if exists "own profile" on public.profiles;
create policy "own profile" on public.profiles for all to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

do $$
declare t text;
begin
  foreach t in array array['leagues','teams','rosters','matchups','transactions','yahoo_rankings','user_rankings','settings'] loop
    execute format('drop policy if exists "own rows" on public.%I', t);
    execute format('create policy "own rows" on public.%I for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;
revoke all on public.profiles from anon;
grant select, insert, update, delete on public.profiles to authenticated;

-- Create a profile row when someone signs up.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, email) values (new.id, new.email) on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Helpers: forgiving casts so a stray "12.5" string or empty value never fails a save.
-- ---------------------------------------------------------------------------

create or replace function public.aff_num(v jsonb) returns numeric
language plpgsql immutable set search_path = '' as $$
declare s text;
begin
  if v is null or jsonb_typeof(v) = 'null' then return null; end if;
  if jsonb_typeof(v) = 'number' then return (v #>> '{}')::numeric; end if;
  if jsonb_typeof(v) = 'string' then
    s := trim(v #>> '{}');
    if s ~ '^-?[0-9]+(\.[0-9]+)?$' then return s::numeric; end if;
  end if;
  return null;
end $$;

create or replace function public.aff_int(v jsonb) returns int
language sql immutable set search_path = '' as $$
  select round(public.aff_num(v))::int
$$;

create or replace function public.aff_arr(v jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(v) = 'array' then v else '[]'::jsonb end
$$;

-- ---------------------------------------------------------------------------
-- Functions the site calls (all run as the logged-in user).
-- ---------------------------------------------------------------------------

-- Save one league and everything in it. Re-syncing replaces the league's rows
-- in place, so there are never duplicates.
create or replace function public.save_league(p jsonb) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  uid uuid := auth.uid();
  lid uuid;
begin
  if uid is null then raise exception 'Not logged in'; end if;
  if coalesce(p->>'external_id', '') = '' then raise exception 'League ID is missing'; end if;

  insert into public.leagues as l (user_id, source, external_id, name, season, current_week, scoring_format,
                                   my_team_id, settings, draft, matches, synced_at, updated_at)
  values (uid, coalesce(nullif(p->>'source', ''), 'yahoo'), p->>'external_id', p->>'name',
          public.aff_int(p->'season'), public.aff_int(p->'current_week'), p->>'scoring_format', p->>'my_team_id',
          coalesce(p->'settings', '{}'::jsonb), public.aff_arr(p->'draft'), coalesce(p->'matches', '{}'::jsonb),
          coalesce(nullif(p->>'synced_at', '')::timestamptz, now()), now())
  on conflict (user_id, source, external_id) do update set
    name = excluded.name, season = excluded.season, current_week = excluded.current_week,
    scoring_format = excluded.scoring_format, my_team_id = excluded.my_team_id, settings = excluded.settings,
    draft = excluded.draft, matches = excluded.matches, synced_at = excluded.synced_at, updated_at = now()
  returning l.id into lid;

  delete from public.teams where league_id = lid;
  delete from public.rosters where league_id = lid;
  delete from public.matchups where league_id = lid;
  delete from public.transactions where league_id = lid;
  delete from public.yahoo_rankings where league_id = lid;

  insert into public.teams (user_id, league_id, team_id, name, manager, logo_url, wins, losses, ties,
                            points_for, points_against, rank, streak, waiver_priority, faab_left, is_mine, raw)
  select uid, lid, t->>'team_id', t->>'name', t->>'manager', t->>'logo_url', public.aff_int(t->'wins'),
         public.aff_int(t->'losses'), public.aff_int(t->'ties'), public.aff_num(t->'points_for'),
         public.aff_num(t->'points_against'), public.aff_int(t->'rank'), t->>'streak',
         public.aff_int(t->'waiver_priority'), public.aff_num(t->'faab_left'),
         coalesce(t->>'team_id' = p->>'my_team_id', false), t
  from jsonb_array_elements(public.aff_arr(p->'teams')) t;

  insert into public.rosters (user_id, league_id, team_id, yahoo_id, player_id, name, positions, nfl_team, slot,
                              injury, bye, points_week, points_season, raw)
  select uid, lid, r->>'team_id', r->>'yahoo_id', r->>'pid', r->>'name', r->'positions', r->>'nfl_team', r->>'slot',
         r->>'injury', public.aff_int(r->'bye'), public.aff_num(r->'points_week'), public.aff_num(r->'points_season'), r
  from jsonb_array_elements(public.aff_arr(p->'rosters')) r;

  insert into public.matchups (user_id, league_id, week, team_a, score_a, team_b, score_b, projected_a, projected_b, raw)
  select uid, lid, public.aff_int(m->'week'), m->>'team_a', public.aff_num(m->'score_a'), m->>'team_b',
         public.aff_num(m->'score_b'), public.aff_num(m->'projected_a'), public.aff_num(m->'projected_b'), m
  from jsonb_array_elements(public.aff_arr(p->'matchups')) m;

  insert into public.transactions (user_id, league_id, date, type, team_id, player, yahoo_id, raw)
  select uid, lid, x->>'date', x->>'type', x->>'team_id', x->>'player', x->>'yahoo_id', x
  from jsonb_array_elements(public.aff_arr(p->'transactions')) x;

  insert into public.yahoo_rankings (user_id, league_id, view, position, rank, yahoo_id, player_id, name, nfl_team,
                                     owner_team_id, scoring_format, raw)
  select uid, lid, k->>'view', k->>'position', public.aff_int(k->'rank'), k->>'yahoo_id', k->>'pid', k->>'name',
         k->>'nfl_team', k->>'owner_team_id', p->>'scoring_format', k
  from jsonb_array_elements(public.aff_arr(p->'rankings')) k;

  return lid;
end $$;

create or replace function public.delete_league(p_source text, p_external_id text) returns void
language sql security invoker set search_path = '' as $$
  delete from public.leagues where user_id = auth.uid() and source = p_source and external_id = p_external_id;
$$;

create or replace function public.save_rank_list(p_list_id text, p_name text, p_data jsonb) returns void
language sql security invoker set search_path = '' as $$
  insert into public.user_rankings (user_id, list_id, name, data, updated_at)
  values (auth.uid(), p_list_id, p_name, coalesce(p_data, '{}'::jsonb), now())
  on conflict (user_id, list_id) do update set name = excluded.name, data = excluded.data, updated_at = now();
$$;

create or replace function public.delete_rank_list(p_list_id text) returns void
language sql security invoker set search_path = '' as $$
  delete from public.user_rankings where user_id = auth.uid() and list_id = p_list_id;
$$;

create or replace function public.save_settings(p_data jsonb) returns void
language sql security invoker set search_path = '' as $$
  insert into public.settings (user_id, data, updated_at) values (auth.uid(), coalesce(p_data, '{}'::jsonb), now())
  on conflict (user_id) do update set data = excluded.data, updated_at = now();
$$;

-- Everything the signed-in user has saved, in one call.
create or replace function public.get_my_data() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'leagues', coalesce((
      select jsonb_agg(jsonb_build_object(
        'source', l.source, 'external_id', l.external_id, 'name', l.name, 'season', l.season,
        'current_week', l.current_week, 'scoring_format', l.scoring_format, 'my_team_id', l.my_team_id,
        'settings', l.settings, 'draft', l.draft, 'matches', l.matches, 'synced_at', l.synced_at,
        'teams', coalesce((select jsonb_agg(t.raw order by t.id) from public.teams t where t.league_id = l.id), '[]'::jsonb),
        'rosters', coalesce((select jsonb_agg(r.raw order by r.id) from public.rosters r where r.league_id = l.id), '[]'::jsonb),
        'matchups', coalesce((select jsonb_agg(m.raw order by m.id) from public.matchups m where m.league_id = l.id), '[]'::jsonb),
        'transactions', coalesce((select jsonb_agg(x.raw order by x.id) from public.transactions x where x.league_id = l.id), '[]'::jsonb),
        'rankings', coalesce((select jsonb_agg(k.raw order by k.id) from public.yahoo_rankings k where k.league_id = l.id), '[]'::jsonb)
      ) order by l.updated_at desc)
      from public.leagues l where l.user_id = auth.uid()), '[]'::jsonb),
    'rank_lists', coalesce((
      select jsonb_agg(jsonb_build_object('list_id', u.list_id, 'name', u.name, 'data', u.data) order by u.updated_at desc)
      from public.user_rankings u where u.user_id = auth.uid()), '[]'::jsonb),
    'settings', (select s.data from public.settings s where s.user_id = auth.uid())
  );
$$;

-- Deletes the signed-in user's account. Every table above cascades from
-- auth.users, so all of their rows go with it.
create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Not logged in'; end if;
  delete from auth.users where id = auth.uid();
end $$;

-- Used by the daily GitHub Action so the free project never pauses for inactivity.
create or replace function public.ping() returns text
language sql stable security invoker set search_path = '' as $$
  select 'ok at ' || now()::text;
$$;

-- Function permissions
revoke execute on function public.save_league(jsonb) from public, anon;
revoke execute on function public.delete_league(text, text) from public, anon;
revoke execute on function public.save_rank_list(text, text, jsonb) from public, anon;
revoke execute on function public.delete_rank_list(text) from public, anon;
revoke execute on function public.save_settings(jsonb) from public, anon;
revoke execute on function public.get_my_data() from public, anon;
revoke execute on function public.delete_my_account() from public, anon;
grant execute on function public.save_league(jsonb) to authenticated;
grant execute on function public.delete_league(text, text) to authenticated;
grant execute on function public.save_rank_list(text, text, jsonb) to authenticated;
grant execute on function public.delete_rank_list(text) to authenticated;
grant execute on function public.save_settings(jsonb) to authenticated;
grant execute on function public.get_my_data() to authenticated;
grant execute on function public.delete_my_account() to authenticated;
grant execute on function public.ping() to anon, authenticated;
