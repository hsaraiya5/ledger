-- Two people, one database: each sees and changes only their own rows. Runs in one transaction and rolls back.
-- A is an existing user who owns data; B is created here, brand new. Run with:
--   psql -v a=<user A id> -v ON_ERROR_STOP=1 -f supabase/tests/isolation.sql
-- Any failure stops with an error naming the check; success prints "isolation: all checks passed".

begin;

create function pg_temp.act_as(uid uuid, aal text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated', 'aal', aal)::text, true);
  execute 'set local role authenticated';
end $$;

create function pg_temp.must_fail(sql text, what text) returns void language plpgsql as $$
begin
  execute sql;
  raise exception 'FAILED: % was allowed', what;
exception when others then
  if sqlerrm like 'FAILED:%' then raise; end if;
end $$;

create function pg_temp.visible() returns bigint language sql as $$
  select (select count(*) from public.accounts) + (select count(*) from public.balance_snapshots) + (select count(*) from public.holdings)
    + (select count(*) from public.investment_transactions) + (select count(*) from public.manual_cost) + (select count(*) from public.categories)
    + (select count(*) from public.subcategories) + (select count(*) from public.transactions) + (select count(*) from public.category_rules)
    + (select count(*) from public.transaction_splits) + (select count(*) from public.owed)
$$;

insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at)
values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'isolation-test-b@example.invalid', now(), now());
select set_config('test.a', :'a', true),
       set_config('test.b', (select id::text from auth.users where email = 'isolation-test-b@example.invalid'), true);
do $$ begin execute format('grant usage on schema %s to authenticated, anon', pg_my_temp_schema()::regnamespace); end $$;

-- ---- B, new: starts from zero, then gets the starting categories ----
select pg_temp.act_as(current_setting('test.b')::uuid, 'aal2');
do $$ begin
  assert pg_temp.visible() = 0, 'FAILED: B sees rows before setting up';
  perform public.ensure_starting_categories();
  assert (select count(*) from public.categories) = 12, 'FAILED: B did not get 12 starting categories';
  perform public.ensure_starting_categories();
  assert (select count(*) from public.categories) = 12, 'FAILED: starting categories were added twice';
  assert (select count(*) from public.categories where user_id <> auth.uid()) = 0, 'FAILED: B sees A''s categories';
  assert (select count(*) from public.accounts) = 0, 'FAILED: B sees A''s accounts';
  assert (select count(*) from public.transactions) = 0, 'FAILED: B sees A''s transactions';
end $$;

-- B can't write into A's data, by any route. B can't see A's ids, so learn them as the superuser.
reset role;
select set_config('test.a_account', (select id from public.accounts where user_id = :'a' limit 1), true),
       set_config('test.a_txn', (select id from public.transactions where user_id = :'a' limit 1), true),
       set_config('test.a_cat', (select name from public.categories where user_id = :'a' limit 1), true);
do $$ begin
  assert current_setting('test.a_account') <> '' and current_setting('test.a_txn') <> '' and current_setting('test.a_cat') <> '',
    'FAILED: user A needs an account, a transaction and a category for this test';
end $$;
select pg_temp.act_as(current_setting('test.b')::uuid, 'aal2');
select pg_temp.must_fail(format($q$insert into public.transactions (id, account_id, date, amount, name) values ('x1', %L, current_date, 1, 'x')$q$, current_setting('test.a_account')),
  'B adding a transaction to A''s account');
select pg_temp.must_fail(format($q$insert into public.transactions (id, user_id, account_id, date, amount, name) values ('x2', %L, %L, current_date, 1, 'x')$q$, current_setting('test.a'), current_setting('test.a_account')),
  'B writing a row as A');
select pg_temp.must_fail(format($q$insert into public.owed (transaction_id, person, amount) values (%L, 'x', 1)$q$, current_setting('test.a_txn')),
  'B adding an owed amount to A''s transaction');
select pg_temp.must_fail(format($q$insert into public.accounts (id, name, institution, bucket, tax_treatment, data_source, sort_order, parent_id) values ('x3', 'x', 'x', 'cash', 'x', 'manual', 1, %L)$q$, current_setting('test.a_account')),
  'B grouping an account under A''s account');
select pg_temp.must_fail('select * from public.plaid_items', 'B reading Plaid logins');
do $$ begin
  update public.transactions set note = 'B was here' where id = current_setting('test.a_txn');
  delete from public.accounts where id = current_setting('test.a_account');
  delete from public.categories where name = current_setting('test.a_cat');
end $$;
-- Same names as A's are fine: names are per person.
insert into public.categories (name, color) values (current_setting('test.a_cat'), 'g1') on conflict do nothing;
insert into public.category_rules (match, kind, category) values ('isolation-test-rule', 'spend', current_setting('test.a_cat'));

-- ---- A, email link only (no code yet): sees nothing ----
reset role;
select pg_temp.act_as(:'a', 'aal1');
do $$ begin
  assert pg_temp.visible() = 0, 'FAILED: A sees rows without passing the code';
end $$;

-- ---- A, signed in fully: own data intact, none of B's ----
reset role;
select pg_temp.act_as(:'a', 'aal2');
do $$ begin
  assert (select count(*) from public.accounts where id = current_setting('test.a_account')) = 1, 'FAILED: B deleted A''s account';
  assert (select note is distinct from 'B was here' from public.transactions where id = current_setting('test.a_txn')), 'FAILED: B edited A''s transaction';
  assert (select count(*) from public.categories where name = current_setting('test.a_cat')) = 1, 'FAILED: A''s category missing or B''s visible';
  assert (select count(*) from public.category_rules where match = 'isolation-test-rule') = 0, 'FAILED: A sees B''s rule';
  assert (select count(*) from public.categories where user_id <> auth.uid()) = 0, 'FAILED: A sees B''s categories';
  update public.transactions set note = 'mine' where id = current_setting('test.a_txn');
  assert (select note from public.transactions where id = current_setting('test.a_txn')) = 'mine', 'FAILED: A can''t edit own transaction';
end $$;

-- ---- Signed out: nothing at all ----
reset role;
set local role anon;
select pg_temp.must_fail('select * from public.transactions', 'signed-out reading transactions');
select pg_temp.must_fail('select * from public.accounts', 'signed-out reading accounts');

reset role;
select 'isolation: all checks passed' as result;
rollback;
