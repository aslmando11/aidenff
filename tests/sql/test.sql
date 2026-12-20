-- Tests for supabase/schema.sql. Run by tests/sql/run.sh.
\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000000001', 'one@example.com'),
  ('00000000-0000-0000-0000-000000000002', 'two@example.com');

do $$ begin
  assert (select count(*) from public.profiles) = 2, 'profiles created by trigger';
end $$;

-- User one saves the example league twice (a re-sync).
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', false);
select public.save_league(current_setting('test.payload')::jsonb) is not null as saved;
select public.save_league(current_setting('test.payload')::jsonb) is not null as resaved;

do $$
declare d jsonb := public.get_my_data(); lg jsonb := d->'leagues'->0;
begin
  assert jsonb_array_length(d->'leagues') = 1, 'one league after re-sync';
  assert jsonb_array_length(lg->'teams') = 12, 'teams';
  assert jsonb_array_length(lg->'rosters') = 181, 'roster rows';
  assert jsonb_array_length(lg->'matchups') = 90, 'matchups, no duplicates';
  assert jsonb_array_length(lg->'transactions') = 20, 'transactions';
  assert jsonb_array_length(lg->'draft') = 180, 'draft';
  assert jsonb_array_length(lg->'rankings') = 630, 'yahoo rankings';
  assert lg->>'name' = 'Sunday Funday League (example)', 'league name';
  assert (select count(*) from public.teams) = 12, 'own rows visible';
end $$;

select public.save_rank_list('list-1', 'My ranks', '{"ids": ["a", "b"]}');
select public.save_settings('{"scoring": "HALF"}');
do $$ declare d jsonb := public.get_my_data(); begin
  assert jsonb_array_length(d->'rank_lists') = 1, 'rank list saved';
  assert d->'settings'->>'scoring' = 'HALF', 'settings saved';
end $$;

-- User two sees nothing of user one's, and can't write into it.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000002', false);
do $$ declare d jsonb := public.get_my_data(); begin
  assert jsonb_array_length(d->'leagues') = 0, 'other user sees no leagues';
  assert jsonb_array_length(d->'rank_lists') = 0, 'other user sees no rank lists';
  assert d->'settings' is null or d->'settings' = 'null'::jsonb, 'other user has no settings';
  assert (select count(*) from public.leagues) = 0, 'RLS hides leagues';
  assert (select count(*) from public.yahoo_rankings) = 0, 'RLS hides Yahoo rankings';
  assert (select count(*) from public.profiles) = 1, 'RLS: only own profile';
end $$;
do $$ begin
  begin
    insert into public.leagues (user_id, source, external_id) values ('00000000-0000-0000-0000-000000000001', 'yahoo', 'evil');
    raise exception 'insert as another user should fail';
  exception when insufficient_privilege then null; end;
end $$;
select public.delete_league('yahoo', '424242');  -- someone else's league: no effect

-- Logged out (anon) can't call the data functions; ping works.
reset role;
set role anon;
select set_config('request.jwt.claim.sub', '', false);
do $$ begin
  begin
    perform public.get_my_data();
    raise exception 'anon should not read data';
  exception when insufficient_privilege then null; end;
end $$;
select public.ping() like 'ok at %' as ping_ok;

-- Back to user one: data still there, then delete the league and the account.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', false);
do $$ begin assert jsonb_array_length(public.get_my_data()->'leagues') = 1, 'user one data untouched'; end $$;
select public.delete_league('yahoo', '424242');
do $$ begin
  assert (select count(*) from public.leagues) = 0, 'league deleted';
  assert (select count(*) from public.rosters) = 0, 'rosters cascade';
  assert (select count(*) from public.yahoo_rankings) = 0, 'rankings cascade';
end $$;
select public.save_league(current_setting('test.payload')::jsonb) is not null as saved_again;
select public.delete_my_account();
reset role;
do $$ begin
  assert (select count(*) from auth.users) = 1, 'account deleted';
  assert (select count(*) from public.leagues) = 0, 'leagues gone with the account';
  assert (select count(*) from public.user_rankings) = 0, 'rank lists gone with the account';
  assert (select count(*) from public.settings) = 0, 'settings gone with the account';
end $$;
\echo 'SQL tests passed'
