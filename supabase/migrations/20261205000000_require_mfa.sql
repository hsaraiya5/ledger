-- The owner reads only from a session that passed the authenticator code (aal2), not from an email link alone.
create or replace function private.is_owner()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from private.owner where email = lower(auth.jwt() ->> 'email'))
     and coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
$$;
