# Lead capture to Google Sheets

The Get Started form (`contact.html`, `lead-form.js`) posts to a Google Apps Script web app that appends each lead to a sheet.

## Setup

1. Create a new Google Sheet (e.g. "WebWorks Leads") signed in as the account that should own the data.
2. In the sheet, open **Extensions → Apps Script**. Replace the default code with the contents of [`Code.gs`](./Code.gs) and save.
3. Click **Deploy → New deployment**, choose type **Web app**, and set:
   - **Execute as:** Me
   - **Who has access:** Anyone
4. Authorize when prompted, then copy the **Web app URL** (ends in `/exec`).
5. Paste it into `LEAD_ENDPOINT` at the top of [`lead-form.js`](../lead-form.js), commit, and deploy the site.
6. Submit a test lead on the Get Started page. A `Leads` tab with headers is created on the first submission.

If you change `Code.gs` later, use **Deploy → Manage deployments → Edit → New version** so the same URL serves the update.

## Notes

- The web app URL is public by design; it can only append rows. Don't put anything else sensitive in that spreadsheet's script.
- Spam protection: a hidden honeypot field, server-side validation, length limits, and formula-injection escaping. Add CAPTCHA if spam becomes a problem.
- Optional: in the sheet, use **Tools → Notification rules** to get an email for each new row.
- Leads contain personal information; limit who the sheet is shared with.
