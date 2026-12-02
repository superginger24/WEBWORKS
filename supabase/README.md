# Lead capture with Supabase

The Get Started form (`contact.html`, `lead-form.js`) inserts each lead into the `public.leads` table through Supabase's REST API.

## Setup

1. Open your Supabase project's **SQL Editor** and run, in order, [`migrations/20261202134000_leads.sql`](./migrations/20261202134000_leads.sql) and [`migrations/20261202140000_lead_confirmation_status.sql`](./migrations/20261202140000_lead_confirmation_status.sql).
2. Submit a test lead on the Get Started page, then view it under **Table Editor → leads**.
3. Deploy the site.
4. Set up the confirmation email below.

## Confirmation email (database webhook → Edge Function → Microsoft Graph)

When a lead is inserted, a Supabase database webhook calls the [`lead-confirmation`](./functions/lead-confirmation) Edge Function. It emails the visitor a confirmation from your Microsoft 365 mailbox and, optionally, emails you the lead details. Each lead's result is stored in `leads.confirmation_status` (`sent`, `skipped`, `failed`). A visitor's address gets at most one confirmation per 24 hours so the form can't be used to spam someone.

### 1. Microsoft 365 (an admin must do this)

1. Choose the sending mailbox, e.g. `hello@yourdomain.com`. A shared mailbox works and needs no license.
2. In **Microsoft Entra ID → App registrations**, create an app (single tenant). Note the **Application (client) ID** and **Directory (tenant) ID**, then add a **client secret** under *Certificates & secrets* and copy its value.
3. Do **not** add the tenant-wide `Mail.Send` permission in Entra; it would let the app send as anyone. Instead, scope it to the one mailbox with Exchange Online [RBAC for Applications](https://learn.microsoft.com/en-us/exchange/permissions-exo/application-rbac). In Exchange Online PowerShell, using the IDs from **Enterprise applications** (not App registrations):

   ```powershell
   New-ServicePrincipal -AppId <client ID> -ObjectId <enterprise app object ID> -DisplayName "WebWorks mailer"
   New-ManagementScope -Name "WebWorks mailbox" -RecipientRestrictionFilter "PrimarySmtpAddress -eq 'hello@yourdomain.com'"
   New-ManagementRoleAssignment -App <client ID> -Role "Application Mail.Send" -CustomResourceScope "WebWorks mailbox"
   Test-ServicePrincipalAuthorization -Identity <client ID> -Resource hello@yourdomain.com
   ```

### 2. Deploy the function (Supabase CLI)

```bash
npx supabase login
npx supabase link --project-ref spoyhxwrpvxpkptzavjv
npx supabase secrets set \
  WEBHOOK_SECRET=<long random string> \
  MS_TENANT_ID=<tenant ID> MS_CLIENT_ID=<client ID> MS_CLIENT_SECRET=<client secret value> \
  MAIL_SENDER=hello@yourdomain.com NOTIFY_EMAIL=<where lead alerts go> SITE_NAME=WebWorks
npx supabase functions deploy lead-confirmation --no-verify-jwt
```

`--no-verify-jwt` is intentional: the function authenticates the webhook with `WEBHOOK_SECRET` instead. Omit `NOTIFY_EMAIL` to skip the owner alert. Keep all of these values out of the repository.

### 3. Create the webhook

In the dashboard, open **Database → Webhooks → Create a new hook**:

- **Table:** `leads`, **Events:** Insert
- **Type:** Supabase Edge Functions → `lead-confirmation`, method `POST`
- **HTTP headers:** add `x-webhook-secret` with the same value as `WEBHOOK_SECRET`

Submit a test lead using an address you can check. If nothing arrives, look at `confirmation_status` in the table and the function's **Logs** in the dashboard.

## Security

- Row-level security allows the public key to **insert only**. Leads can't be read, changed, or deleted through the website's key, so visitors can't see anyone else's details.
- The URL and publishable key in `lead-form.js` are public by design. Never put a secret or service-role key in the site.
- Column limits and an email check in the table reject oversized or malformed submissions, and a hidden honeypot field filters simple bots. Add CAPTCHA if spam becomes a problem.
- Leads contain personal information; limit who has access to the Supabase project.
