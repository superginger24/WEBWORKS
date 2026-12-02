create table public.client_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  company_name text,
  phone text,
  website text
);

alter table public.client_profiles enable row level security;

revoke all on public.client_profiles from anon, authenticated;
grant select, insert, update on public.client_profiles to authenticated;

create policy "Clients can view their own profile"
  on public.client_profiles for select to authenticated
  using ((select auth.uid()) = id);

create policy "Clients can create their own profile"
  on public.client_profiles for insert to authenticated
  with check ((select auth.uid()) = id);

create policy "Clients can update their own profile"
  on public.client_profiles for update to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);
