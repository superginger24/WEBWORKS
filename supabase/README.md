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

# Outreach bot (cold email)

The [`outreach`](./functions/outreach) Edge Function emails businesses that the lead audit (`npm run leads`) flagged as needing a new website. It runs every 5 minutes and:

1. Drafts first emails for new businesses (best audit score first) from the templates, filling in each business's name, website, and audit findings.
2. In **review mode** (the default), waits for you to approve each draft in the dashboard. In **auto mode**, drafts are approved automatically.
3. Sends **one** approved email per run from your Gmail account, only during sending hours, under the daily limit, and spaced out (12 minutes by default).
4. Drafts follow-ups in the same email thread after the configured number of days (4 and 7 by default), then marks the business "No reply".
5. Stops a business's sequence the moment you mark it Replied, Interested, Not interested, Bounced, or Unsubscribed, or when they click the unsubscribe link. Unsubscribed and bounced addresses are never emailed again, even if they're re-imported.
6. Turns itself off if a send fails (for example, a bad Gmail password) or when the optional lead goal is reached. The reason shows at the top of the dashboard.

Every email automatically ends with your mailing address and an unsubscribe link, which US law (CAN-SPAM) requires for commercial email. The bot won't send until both your name and mailing address are set.

## Dashboard

`hq-7x4.html` is not linked anywhere on the site and is marked `noindex`. It holds no data itself; every request is checked against `ADMIN_PASSWORD` by the Edge Function, and 10 wrong passwords in 15 minutes locks sign-in for everyone for 15 minutes. Tabs:

- **Overview**: sent today vs. the daily limit, sends per day, reply rate, leads, pipeline by status, and reply rate per template.
- **Review queue**: edit, approve, or skip each drafted email.
- **Businesses**: import `leads/napa-leads.json` or a CSV, search and filter, add missing email addresses, and mark replies.
- **Templates**: edit the emails (placeholders like `{{business}}`, `{{issues}}`), preview them with a real business, and add variants per step to A/B test.
- **Settings**: name, mailing address, mode, daily limit, follow-up timing, sending hours, and lead goal.

## Setup

1. **Gmail App Password.** In the Google account you'll send from, turn on 2-Step Verification, then create an App Password (Google Account → Security → App passwords). Your normal Gmail password won't work.
2. **Database.** Run [`migrations/20261206120000_outreach.sql`](./migrations/20261206120000_outreach.sql) in the SQL Editor.
3. **Deploy the function** (pick a long, unique dashboard password and a random tick secret):

   ```bash
   npx supabase secrets set \
     ADMIN_PASSWORD=<dashboard password> \
     TICK_SECRET=<long random string> \
     SMTP_USER=<your Gmail address> SMTP_PASSWORD=<16-character App Password>
   npx supabase functions deploy outreach --no-verify-jwt
   ```

   Optionally set `ALLOWED_ORIGIN=https://your-site-domain` so only your site can call the dashboard API.
4. **Schedule it.** Store the same tick secret in Vault, then run [`migrations/20261206120100_outreach_cron.sql`](./migrations/20261206120100_outreach_cron.sql):

   ```sql
   select vault.create_secret('<TICK_SECRET value>', 'outreach_tick_secret');
   ```

5. Open `/hq-7x4.html` on the deployed site, sign in, fill in **Settings**, import businesses on the **Businesses** tab, and click **Run now** to create the first drafts. Approve some, then **Turn bot on**.

## Deliverability

- Gmail isn't designed for cold email. Keep the daily limit low (around 20-40), and expect Google to suspend sending if many people mark the emails as spam. If you scale up, switch to a separate domain or subdomain with a dedicated sending service so problems can't affect your main inbox.
- Short, personal, plain-text emails that reference a real problem on the business's site get more replies and fewer spam reports than sales copy. Use the template stats to see what works.
- Check your Gmail for replies and bounce notices and mark them in the dashboard, so the bot stops following up.

Run the bot's tests with `npm run test:outreach`.
