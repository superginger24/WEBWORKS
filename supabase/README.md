# Lead capture with Supabase

The Get Started form (`contact.html`, `lead-form.js`) inserts each lead into the `public.leads` table through Supabase's REST API.

## Setup

1. Open your Supabase project's **SQL Editor**, paste in [`migrations/20261202134000_leads.sql`](./migrations/20261202134000_leads.sql), and run it.
2. Submit a test lead on the Get Started page, then view it under **Table Editor → leads**.
3. Deploy the site.

## Security

- Row-level security allows the public key to **insert only**. Leads can't be read, changed, or deleted through the website's key, so visitors can't see anyone else's details.
- The URL and publishable key in `lead-form.js` are public by design. Never put a secret or service-role key in the site.
- Column limits and an email check in the table reject oversized or malformed submissions, and a hidden honeypot field filters simple bots. Add CAPTCHA if spam becomes a problem.
- Leads contain personal information; limit who has access to the Supabase project.
