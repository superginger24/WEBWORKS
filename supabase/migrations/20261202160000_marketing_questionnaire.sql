-- Marketing questionnaire answers are stored on the same leads table as the Get Started form.
-- The public (anon) key may insert only these form columns; it still can't read or change leads.

alter table public.leads
  add column if not exists inquiry_type text not null default 'general'
    check (inquiry_type in ('general', 'marketing')),
  add column if not exists website text check (website is null or char_length(website) <= 2048),
  add column if not exists industry text check (industry is null or char_length(industry) <= 200),
  add column if not exists services text check (services is null or char_length(services) <= 500),
  add column if not exists ad_budget text check (ad_budget is null or char_length(ad_budget) <= 100),
  add column if not exists timeline text check (timeline is null or char_length(timeline) <= 100);

grant insert (inquiry_type, website, industry, services, ad_budget, timeline) on public.leads to anon;
