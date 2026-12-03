-- Tracks the confirmation email for each lead. Only the Edge Function (service role)
-- can change it; the public key may insert only the form fields.

alter table public.leads
  add column if not exists confirmation_status text
  check (confirmation_status in ('sending', 'sent', 'skipped', 'failed'));

revoke insert on public.leads from anon;
grant insert (name, email, phone, business, message, source) on public.leads to anon;

grant select, update on public.leads to service_role;
