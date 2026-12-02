export interface Env {
  WEBHOOK_SECRET?: string;
  SUPABASE_URL?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  MS_TENANT_ID?: string;
  MS_CLIENT_ID?: string;
  MS_CLIENT_SECRET?: string;
  MAIL_SENDER?: string;
  NOTIFY_EMAIL?: string;
  SITE_NAME?: string;
}

interface Lead {
  id: string;
  name: string;
  email: string;
  phone?: string | null;
  business?: string | null;
  message?: string | null;
  source?: string | null;
  confirmation_status?: string | null;
}

type Fetch = typeof fetch;

const DUPLICATE_WINDOW_MS = 24 * 60 * 60 * 1000;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function safeEqual(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

export async function handle(req: Request, env: Env, fetchFn: Fetch = fetch): Promise<Response> {
  const required = ['WEBHOOK_SECRET', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'MS_TENANT_ID', 'MS_CLIENT_ID', 'MS_CLIENT_SECRET', 'MAIL_SENDER'] as const;
  if (required.some(key => !env[key])) {
    console.error('Missing configuration: ' + required.filter(key => !env[key]).join(', '));
    return json({ error: 'Server is not configured' }, 500);
  }
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  if (!safeEqual(req.headers.get('x-webhook-secret') ?? '', env.WEBHOOK_SECRET!)) {
    return json({ error: 'Unauthorized' }, 401);
  }

  let payload: { type?: string; table?: string; record?: Lead };
  try {
    payload = await req.json();
  } catch {
    return json({ error: 'Invalid JSON' }, 400);
  }
  const lead = payload.record;
  if (payload.type !== 'INSERT' || payload.table !== 'leads' || !lead?.id || !lead.email || !lead.name) {
    return json({ skipped: 'Not a new lead' });
  }

  const rest = async (path: string, init: RequestInit = {}) =>
    fetchFn(env.SUPABASE_URL + '/rest/v1/' + path, {
      ...init,
      headers: {
        apikey: env.SUPABASE_SERVICE_ROLE_KEY!,
        Authorization: 'Bearer ' + env.SUPABASE_SERVICE_ROLE_KEY,
        'Content-Type': 'application/json',
        ...(init.headers as Record<string, string> | undefined)
      }
    });
  const setStatus = (status: string | null) =>
    rest('leads?id=eq.' + encodeURIComponent(lead.id), { method: 'PATCH', body: JSON.stringify({ confirmation_status: status }) });

  // Claim the lead so a duplicate delivery can't send a second email.
  const claim = await rest('leads?confirmation_status=is.null&id=eq.' + encodeURIComponent(lead.id), {
    method: 'PATCH',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ confirmation_status: 'sending' })
  });
  if (!claim.ok) {
    console.error('Could not claim lead', claim.status);
    return json({ error: 'Database error' }, 502);
  }
  if ((await claim.json()).length === 0) return json({ skipped: 'Already processed' });

  try {
    const token = await getGraphToken(env, fetchFn);
    const siteName = env.SITE_NAME || 'WebWorks';

    // Limit repeat emails to the same address so the form can't be used to spam someone.
    const since = new Date(Date.now() - DUPLICATE_WINDOW_MS).toISOString();
    const recent = await rest(
      'leads?select=id&confirmation_status=eq.sent&email=eq.' + encodeURIComponent(lead.email) +
        '&created_at=gte.' + encodeURIComponent(since) + '&limit=1'
    );
    if (!recent.ok) throw new Error('Duplicate check failed: ' + recent.status);
    const alreadyConfirmed = (await recent.json()).length > 0;

    if (alreadyConfirmed) {
      await setStatus('skipped');
    } else {
      await sendMail(env, token, fetchFn, {
        to: lead.email,
        subject: 'We received your message - ' + siteName,
        html:
          '<p>Hi ' + escapeHtml(lead.name.slice(0, 100)) + ',</p>' +
          '<p>Thanks for reaching out to ' + escapeHtml(siteName) + '. We received your message and will get back to you shortly.</p>' +
          '<p>If you didn\'t submit this request, you can safely ignore this email.</p>' +
          '<p>- The ' + escapeHtml(siteName) + ' team</p>'
      });
      await setStatus('sent');
    }

    if (env.NOTIFY_EMAIL) {
      try {
        await sendMail(env, token, fetchFn, {
          to: env.NOTIFY_EMAIL,
          replyTo: lead.email,
          subject: 'New lead: ' + lead.name.replace(/[\r\n]+/g, ' ').slice(0, 100),
          html:
            '<table cellpadding="4">' +
            [['Name', lead.name], ['Email', lead.email], ['Phone', lead.phone], ['Business', lead.business], ['Message', lead.message], ['Page', lead.source]]
              .map(([label, value]) => '<tr><td><b>' + label + '</b></td><td>' + escapeHtml(value ?? '') + '</td></tr>')
              .join('') +
            '</table>'
        });
      } catch (error) {
        console.error('Owner notification failed', error);
      }
    }
    return json({ ok: true });
  } catch (error) {
    console.error('Confirmation email failed', error);
    await setStatus('failed').catch(() => {});
    return json({ error: 'Email failed' }, 502);
  }
}

async function getGraphToken(env: Env, fetchFn: Fetch): Promise<string> {
  const response = await fetchFn(`https://login.microsoftonline.com/${encodeURIComponent(env.MS_TENANT_ID!)}/oauth2/v2.0/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.MS_CLIENT_ID!,
      client_secret: env.MS_CLIENT_SECRET!,
      scope: 'https://graph.microsoft.com/.default',
      grant_type: 'client_credentials'
    })
  });
  if (!response.ok) throw new Error('Microsoft token request failed: ' + response.status);
  return (await response.json()).access_token;
}

async function sendMail(
  env: Env,
  token: string,
  fetchFn: Fetch,
  mail: { to: string; subject: string; html: string; replyTo?: string }
): Promise<void> {
  const response = await fetchFn(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(env.MAIL_SENDER!)}/sendMail`, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: {
        subject: mail.subject,
        body: { contentType: 'HTML', content: mail.html },
        toRecipients: [{ emailAddress: { address: mail.to } }],
        ...(mail.replyTo ? { replyTo: [{ emailAddress: { address: mail.replyTo } }] } : {})
      },
      saveToSentItems: false
    })
  });
  if (!response.ok) throw new Error('Microsoft sendMail failed: ' + response.status + ' ' + (await response.text()).slice(0, 300));
}
