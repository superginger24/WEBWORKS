-- Runs the outreach bot every 5 minutes. Each run drafts any due emails and sends at most one,
-- within the sending window, daily cap, and spacing set in the dashboard.
-- The shared secret is read from Supabase Vault (secret name: outreach_tick_secret), so it never
-- appears in this file. See supabase/README.md.

create extension if not exists pg_cron;
create extension if not exists pg_net;
create extension if not exists supabase_vault;

create or replace function public.outreach_run_tick()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  tick_secret text;
begin
  select decrypted_secret into tick_secret
  from vault.decrypted_secrets
  where name = 'outreach_tick_secret'
  limit 1;

  if tick_secret is not null then
    perform net.http_post(
      url := 'https://spoyhxwrpvxpkptzavjv.supabase.co/functions/v1/outreach/tick',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-tick-secret', tick_secret),
      body := '{}'::jsonb,
      timeout_milliseconds := 60000
    );
  end if;
end;
$$;

revoke all on function public.outreach_run_tick() from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'outreach-tick';
select cron.schedule('outreach-tick', '*/5 * * * *', 'select public.outreach_run_tick()');
