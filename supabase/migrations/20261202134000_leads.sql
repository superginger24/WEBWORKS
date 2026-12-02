-- Leads submitted from the "Get Started" form.
-- The public (anon) key can only INSERT; nobody can read leads through the API.
-- View them in the Supabase Table Editor, which uses admin access.

create table if not exists public.leads (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  name text not null check (char_length(btrim(name)) between 1 and 200),
  email text not null check (char_length(email) <= 254 and email ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  phone text check (phone is null or char_length(phone) <= 50),
  business text check (business is null or char_length(business) <= 200),
  message text check (message is null or char_length(message) <= 5000),
  source text check (source is null or char_length(source) <= 200)
);

alter table public.leads enable row level security;

revoke all on public.leads from anon, authenticated;
grant insert on public.leads to anon;

drop policy if exists "Anyone can submit a lead" on public.leads;
create policy "Anyone can submit a lead"
  on public.leads
  for insert
  to anon
  with check (true);
