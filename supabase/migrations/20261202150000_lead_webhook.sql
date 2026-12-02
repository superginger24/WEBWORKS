-- Calls the lead-confirmation Edge Function whenever a lead is inserted.
-- The shared secret is read from Supabase Vault (secret name: lead_webhook_secret),
-- so it never appears in this file. See supabase/README.md.

create extension if not exists pg_net;
create extension if not exists supabase_vault;

create or replace function public.notify_lead_created()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  webhook_secret text;
begin
  select decrypted_secret into webhook_secret
  from vault.decrypted_secrets
  where name = 'lead_webhook_secret'
  limit 1;

  if webhook_secret is not null then
    perform net.http_post(
      url := 'https://spoyhxwrpvxpkptzavjv.supabase.co/functions/v1/lead-confirmation',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', webhook_secret),
      body := jsonb_build_object('type', 'INSERT', 'table', 'leads', 'record', to_jsonb(new))
    );
  end if;
  return new;
exception when others then
  -- Never block a lead from being saved because the email step failed.
  raise warning 'lead webhook failed: %', sqlerrm;
  return new;
end;
$$;

revoke all on function public.notify_lead_created() from public, anon, authenticated;

drop trigger if exists lead_confirmation_webhook on public.leads;
create trigger lead_confirmation_webhook
  after insert on public.leads
  for each row execute function public.notify_lead_created();
