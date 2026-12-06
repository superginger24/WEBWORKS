-- Cold outreach bot: prospects, the emails sent to them, editable templates, and settings.
-- Everything here is private: only the outreach Edge Function (service role) can read or
-- write it. The website's public key has no access. See supabase/README.md.

create table if not exists public.outreach_settings (
  id int primary key default 1 check (id = 1),
  active boolean not null default false,
  mode text not null default 'review' check (mode in ('review', 'auto')),
  daily_cap int not null default 20 check (daily_cap between 0 and 200),
  followup_days int[] not null default '{4,7}',
  send_start_hour int not null default 8 check (send_start_hour between 0 and 23),
  send_end_hour int not null default 17 check (send_end_hour between 1 and 24),
  weekdays_only boolean not null default true,
  timezone text not null default 'America/Los_Angeles',
  min_gap_minutes int not null default 12 check (min_gap_minutes between 0 and 600),
  lead_goal int check (lead_goal is null or lead_goal > 0),
  sender_name text not null default '' check (char_length(sender_name) <= 100),
  physical_address text not null default '' check (char_length(physical_address) <= 300),
  site_url text not null default '' check (char_length(site_url) <= 300),
  last_error text,
  updated_at timestamptz not null default now()
);
insert into public.outreach_settings (id) values (1) on conflict do nothing;

create table if not exists public.outreach_prospects (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  business text not null check (char_length(btrim(business)) between 1 and 200),
  type text check (type is null or char_length(type) <= 100),
  address text check (address is null or char_length(address) <= 300),
  phone text check (phone is null or char_length(phone) <= 50),
  email text check (email is null or (char_length(email) <= 254 and email ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$')),
  website text check (website is null or char_length(website) <= 2048),
  issues text[] not null default '{}',
  score int not null default 0,
  status text not null default 'new' check (status in (
    'new', 'queued', 'contacted', 'replied', 'interested', 'not_interested',
    'no_reply', 'bounced', 'unsubscribed', 'skipped', 'no_email')),
  step int not null default 0,
  last_sent_at timestamptz,
  next_action_at timestamptz,
  thread_id text,
  first_subject text,
  notes text check (notes is null or char_length(notes) <= 5000),
  source text check (source is null or char_length(source) <= 200),
  unsubscribe_token uuid not null default gen_random_uuid() unique,
  email_key text generated always as (lower(email)) stored unique,
  biz_key text generated always as (lower(btrim(business)) || '|' || lower(coalesce(website, ''))) stored unique
);
create index if not exists outreach_prospects_status_idx on public.outreach_prospects (status, score desc, created_at);
create index if not exists outreach_prospects_due_idx on public.outreach_prospects (next_action_at) where status = 'contacted';

create table if not exists public.outreach_templates (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  step int not null check (step between 1 and 10),
  name text not null check (char_length(btrim(name)) between 1 and 100),
  -- Follow-ups (step 2+) can leave the subject empty to reply in the same thread ("Re: ...").
  subject text check (subject is null or char_length(subject) <= 200),
  body text not null check (char_length(body) between 1 and 10000),
  active boolean not null default true
);

create table if not exists public.outreach_messages (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  prospect_id uuid not null references public.outreach_prospects (id) on delete cascade,
  template_id uuid references public.outreach_templates (id) on delete set null,
  step int not null check (step between 1 and 10),
  subject text not null check (char_length(subject) <= 300),
  body text not null check (char_length(body) <= 10000),
  status text not null default 'draft' check (status in ('draft', 'approved', 'sending', 'sent', 'failed', 'skipped', 'cancelled')),
  error text,
  sent_at timestamptz,
  message_id text
);
-- One live email per business per step, so a retry can never double-send.
create unique index if not exists outreach_messages_one_per_step
  on public.outreach_messages (prospect_id, step)
  where status in ('draft', 'approved', 'sending', 'sent');
create index if not exists outreach_messages_status_idx on public.outreach_messages (status, created_at);
create index if not exists outreach_messages_sent_idx on public.outreach_messages (sent_at) where status = 'sent';

-- Addresses that must never be emailed again (unsubscribed or bounced).
create table if not exists public.outreach_suppressions (
  email_key text primary key,
  reason text not null,
  created_at timestamptz not null default now()
);

-- Failed dashboard logins, used to lock out password guessing.
create table if not exists public.outreach_auth_failures (
  id bigint generated always as identity primary key,
  at timestamptz not null default now()
);

alter table public.outreach_settings enable row level security;
alter table public.outreach_prospects enable row level security;
alter table public.outreach_templates enable row level security;
alter table public.outreach_messages enable row level security;
alter table public.outreach_suppressions enable row level security;
alter table public.outreach_auth_failures enable row level security;

revoke all on public.outreach_settings, public.outreach_prospects, public.outreach_templates,
  public.outreach_messages, public.outreach_suppressions, public.outreach_auth_failures from anon, authenticated;
grant all on public.outreach_settings, public.outreach_prospects, public.outreach_templates,
  public.outreach_messages, public.outreach_suppressions, public.outreach_auth_failures to service_role;

-- Emails sent today in the bot's time zone (used for the daily cap).
create or replace function public.outreach_sent_today(p_tz text)
returns int
language sql
stable
set search_path = ''
as $$
  select count(*)::int
  from public.outreach_messages
  where status = 'sent' and (sent_at at time zone p_tz)::date = (now() at time zone p_tz)::date;
$$;

-- Everything the dashboard's Overview tab shows, in one call.
create or replace function public.outreach_stats(p_tz text)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with sent as (
    select m.*, (m.sent_at at time zone p_tz)::date as d
    from public.outreach_messages m
    where m.status = 'sent'
  ),
  today as (select (now() at time zone p_tz)::date as d)
  select jsonb_build_object(
    'by_status', (select coalesce(jsonb_object_agg(status, n), '{}'::jsonb)
                  from (select status, count(*) as n from public.outreach_prospects group by status) s),
    'sent_today', (select count(*) from sent, today where sent.d = today.d),
    'sent_7d', (select count(*) from sent where sent_at >= now() - interval '7 days'),
    'sent_total', (select count(*) from sent),
    'contacted', (select count(*) from public.outreach_prospects where step > 0),
    'by_day', (select coalesce(jsonb_agg(jsonb_build_object('day', g.d::date, 'sent', coalesce(c.n, 0)) order by g.d), '[]'::jsonb)
               from generate_series((select d from today) - 13, (select d from today), interval '1 day') as g(d)
               left join (select d, count(*) as n from sent group by d) c on c.d = g.d::date),
    'templates', (select coalesce(jsonb_agg(t order by t.step, t.name), '[]'::jsonb) from (
                    select tp.id, tp.name, tp.step, tp.active,
                           count(m.id) as sent,
                           count(m.id) filter (where p.status in ('replied', 'interested', 'not_interested')) as replied,
                           count(m.id) filter (where p.status = 'interested') as interested
                    from public.outreach_templates tp
                    left join sent m on m.template_id = tp.id
                    left join public.outreach_prospects p on p.id = m.prospect_id
                    group by tp.id) t)
  );
$$;

revoke all on function public.outreach_sent_today(text) from public, anon, authenticated;
revoke all on function public.outreach_stats(text) from public, anon, authenticated;
grant execute on function public.outreach_sent_today(text) to service_role;
grant execute on function public.outreach_stats(text) to service_role;

-- Starter templates. Edit them in the dashboard; add more per step to A/B test.
insert into public.outreach_templates (step, name, subject, body)
select * from (values
  (1, 'Intro: site issues', 'Quick note about the {{business}} website',
'Hi {{business}} team,

I was looking at {{website}} and noticed a few things that are probably costing you customers:

{{issues}}

I''m {{sender_name}} with WebWorks. We design and build custom websites for local businesses. Here''s one we launched recently: https://indian-peach.vercel.app

Would it help if I sent over a couple of free ideas for fixing these? No strings attached.

{{sender_name}}
WebWorks
{{site_url}}'),
  (2, 'Follow-up 1', null,
'Hi again,

Just bumping this up in case it got buried. I''d be happy to put together a free mockup of what a refreshed {{business}} homepage could look like. Want me to send one over?

{{sender_name}}'),
  (3, 'Follow-up 2 (last)', null,
'Hi,

Last note from me, I won''t keep following up. If you ever want a hand with {{website}}, just reply to this email and I''ll get back to you.

Thanks,
{{sender_name}}')
) as v(step, name, subject, body)
where not exists (select 1 from public.outreach_templates);
