-- More than one person: every row belongs to a user, and each person reads and writes only their own rows.
-- Existing rows go to the owner recorded by setup (private.owner). The database enforces the separation, so a mistake
-- in app code shows nothing rather than someone else's data. Who can sign in is now ALLOWED_EMAILS in the app.

-- ---- Owner column on every table, filled with the current owner ----

do $$
declare
  owner uuid := (select u.id from auth.users u join private.owner o on lower(u.email) = o.email limit 1);
  t text;
begin
  -- A fresh install (nobody signed in yet) only has the starting categories; each person now gets their own.
  if owner is null then delete from public.categories; end if;
  foreach t in array array['plaid_items', 'accounts', 'balance_snapshots', 'holdings', 'investment_transactions', 'manual_cost',
    'categories', 'subcategories', 'transactions', 'category_rules', 'transaction_splits', 'owed'] loop
    execute format('alter table public.%I add column user_id uuid references auth.users (id) on delete cascade', t);
    if owner is not null then execute format('update public.%I set user_id = %L', t, owner); end if;
    -- Fails if rows exist without an owner, rather than leaving them readable by nobody or everybody.
    execute format('alter table public.%I alter column user_id set default auth.uid(), alter column user_id set not null', t);
    execute format('create index %I on public.%I (user_id)', t || '_user_idx', t);
  end loop;
end $$;

-- ---- Keys: names unique per person, and children always belong to their parent's owner ----

alter table public.plaid_items add constraint plaid_items_user_id_id_key unique (user_id, id);
alter table public.accounts add constraint accounts_user_id_id_key unique (user_id, id);
alter table public.transactions add constraint transactions_user_id_id_key unique (user_id, id);

alter table public.accounts
  drop constraint accounts_plaid_item_id_fkey,
  add constraint accounts_plaid_item_id_fkey foreign key (user_id, plaid_item_id)
    references public.plaid_items (user_id, id) on delete set null (plaid_item_id),
  drop constraint accounts_parent_id_fkey,
  add constraint accounts_parent_id_fkey foreign key (user_id, parent_id)
    references public.accounts (user_id, id) on delete set null (parent_id);

do $$
declare t text;
begin
  foreach t in array array['balance_snapshots', 'holdings', 'investment_transactions', 'manual_cost', 'transactions'] loop
    execute format('alter table public.%I drop constraint %I', t, t || '_account_id_fkey');
    execute format('alter table public.%I add constraint %I foreign key (user_id, account_id) references public.accounts (user_id, id) on delete cascade',
      t, t || '_account_id_fkey');
  end loop;
  foreach t in array array['transaction_splits', 'owed'] loop
    execute format('alter table public.%I drop constraint %I', t, t || '_transaction_id_fkey');
    execute format('alter table public.%I add constraint %I foreign key (user_id, transaction_id) references public.transactions (user_id, id) on delete cascade',
      t, t || '_transaction_id_fkey');
  end loop;
end $$;

alter table public.subcategories drop constraint subcategories_category_fkey, drop constraint subcategories_pkey;
alter table public.categories drop constraint categories_pkey, add primary key (user_id, name);
alter table public.subcategories
  add primary key (user_id, category, name),
  add constraint subcategories_category_fkey foreign key (user_id, category)
    references public.categories (user_id, name) on update cascade on delete cascade;

alter table public.category_rules drop constraint category_rules_match_key, add constraint category_rules_user_id_match_key unique (user_id, match);

-- ---- Access: each person their own rows, only from a session that passed the authenticator code ----

do $$
declare t text; p record;
begin
  foreach t in array array['accounts', 'balance_snapshots', 'holdings', 'investment_transactions', 'manual_cost', 'categories',
    'subcategories', 'transactions', 'category_rules', 'transaction_splits', 'owed'] loop
    for p in select policyname from pg_policies where schemaname = 'public' and tablename = t loop
      execute format('drop policy %I on public.%I', p.policyname, t);
    end loop;
    execute format($p$create policy "own rows" on public.%I for all to authenticated
      using (user_id = (select auth.uid()) and (select auth.jwt() ->> 'aal') = 'aal2')
      with check (user_id = (select auth.uid()) and (select auth.jwt() ->> 'aal') = 'aal2')$p$, t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

-- Plaid logins hold access tokens: still server only, no policies.
revoke all on public.plaid_items from anon, authenticated;

drop function private.is_owner();
drop function public.set_owner(text);
drop table private.owner;

-- ---- Starting categories for someone new (the app calls this after sign-in; it does nothing once they have any) ----

create or replace function public.ensure_starting_categories()
returns void
language plpgsql
set search_path = ''
as $$
begin
  if exists (select 1 from public.categories where user_id = auth.uid()) then return; end if;
  insert into public.categories (name, color, sort) values
    ('Housing & living', 'g1', 1), ('Groceries', 'g2', 2), ('Dining', 'g3', 3), ('Getting around', 'g7', 4),
    ('Shopping', 'g5', 5), ('Subscriptions', 'g4', 6), ('Health & fitness', 'g10', 7), ('Fun', 'g6', 8),
    ('Travel', 'g8', 9), ('Gifts & giving', 'g9', 10), ('Fees & services', 'g11', 11), ('Other', 'g11', 12);
  insert into public.subcategories (category, name, sort)
  select c, s, ord from (values
    ('Housing & living', array['Rent', 'Utilities', 'Internet', 'Renters insurance']),
    ('Dining', array['Restaurants', 'Delivery', 'Coffee']),
    ('Getting around', array['Metro & transit', 'Rideshare', 'Gas', 'Parking', 'Car', 'Car insurance']),
    ('Shopping', array['Household', 'Personal care', 'Clothes', 'Other']),
    ('Subscriptions', array['Streaming', 'Software & apps']),
    ('Health & fitness', array['Gym', 'Medical & pharmacy']),
    ('Fun', array['Events & tickets', 'Movies', 'Sports', 'Games', 'Books']),
    ('Travel', array['Flights', 'Lodging', 'Travel insurance']),
    ('Fees & services', array['Fees & taxes', 'Services'])
  ) v(c, subs), unnest(subs) with ordinality as u(s, ord);
end $$;
revoke execute on function public.ensure_starting_categories() from public, anon;
grant execute on function public.ensure_starting_categories() to authenticated;
