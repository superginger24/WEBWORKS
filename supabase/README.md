# Lead capture with Supabase

The Get Started form (`contact.html`) and the Marketing questionnaire (`marketing.html`) both use `lead-form.js` to insert each submission into the `public.leads` table through Supabase's REST API. Questionnaire answers (industry, needs, ad budget, timing, website) are stored in extra columns, and `inquiry_type` is `marketing` for those rows.

## Setup

1. Open your Supabase project's **SQL Editor** and run, in order, [`migrations/20261202134000_leads.sql`](./migrations/20261202134000_leads.sql), [`migrations/20261202140000_lead_confirmation_status.sql`](./migrations/20261202140000_lead_confirmation_status.sql) and [`migrations/20261202160000_marketing_questionnaire.sql`](./migrations/20261202160000_marketing_questionnaire.sql). The last one is required before the Marketing questionnaire can save; until it runs, that form shows an error (the Get Started form is unaffected).
2. Submit a test lead on the Get Started page and the Marketing questionnaire, then view them under **Table Editor → leads**.
3. Deploy the site.
4. Set up the confirmation email below. Redeploy the function after pulling changes so the owner alert includes the questionnaire answers.

## Confirmation email (database trigger → Edge Function → Resend)

When a lead is inserted, a Supabase database webhook calls the [`lead-confirmation`](./functions/lead-confirmation) Edge Function. It emails the visitor a confirmation through [Resend](https://resend.com) and, optionally, emails you the lead details. Each lead's result is stored in `leads.confirmation_status` (`sent`, `skipped`, `failed`). A visitor's address gets at most one confirmation per 24 hours so the form can't be used to spam someone.

### 1. Resend

1. In Resend, **add and verify your sending domain** (Domains → Add Domain, then add the DNS records it shows). Until a domain is verified, Resend only delivers to your own account email, using `onboarding@resend.dev` as the sender.
2. Create an API key (API Keys → Create, "Sending access" is enough) and keep it private.
3. Pick the sender, e.g. `WebWorks <hello@yourdomain.com>`.

### 2. Deploy the function (Supabase CLI)

```bash
npx supabase login
npx supabase link --project-ref spoyhxwrpvxpkptzavjv
npx supabase secrets set \
  WEBHOOK_SECRET=<long random string> \
  RESEND_API_KEY=<Resend API key> MAIL_FROM="WebWorks <hello@yourdomain.com>" \
  NOTIFY_EMAIL=<where lead alerts go> SITE_NAME=WebWorks
npx supabase functions deploy lead-confirmation --no-verify-jwt
```

`--no-verify-jwt` is intentional: the function authenticates the webhook with `WEBHOOK_SECRET` instead. Omit `NOTIFY_EMAIL` to skip the owner alert. Keep all of these values out of the repository.

### 3. Create the webhook

Run [`migrations/20261202150000_lead_webhook.sql`](./migrations/20261202150000_lead_webhook.sql) in the SQL Editor. It adds a trigger on `leads` that calls the function (through `pg_net`) and never blocks a lead from saving if the email step fails. The trigger reads the shared secret from Supabase Vault, so store the same value as `WEBHOOK_SECRET` once (replace the value; don't commit it):

```sql
select vault.create_secret('<WEBHOOK_SECRET value>', 'lead_webhook_secret');
```

(To change it later, use `vault.update_secret` or the dashboard's Vault page.)

Submit a test lead using an address you can check. If nothing arrives, look at `confirmation_status` in the table and the function's **Logs** in the dashboard.

## Security

- Row-level security allows the public key to **insert only**. Leads can't be read, changed, or deleted through the website's key, so visitors can't see anyone else's details.
- The URL and publishable key in `lead-form.js` are public by design. Never put a secret or service-role key in the site.
- Column limits and an email check in the table reject oversized or malformed submissions, and a hidden honeypot field filters simple bots. Add CAPTCHA if spam becomes a problem.
- Leads contain personal information; limit who has access to the Supabase project.
