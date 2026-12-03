export interface Env {
  WEBHOOK_SECRET?: string;
  SUPABASE_URL?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  RESEND_API_KEY?: string;
  MAIL_FROM?: string;
  NOTIFY_EMAIL?: string;
  SITE_NAME?: string;
}

interface Lead {
  id: string;
  name: string;
  email: string;
  phone?: string | null;
  business?: string | null;
  inquiry_type?: string | null;
  website?: string | null;
  industry?: string | null;
  services?: string | null;
  ad_budget?: string | null;
  timeline?: string | null;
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
  const required = ['WEBHOOK_SECRET', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'RESEND_API_KEY', 'MAIL_FROM'] as const;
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
    const siteName = env.SITE_NAME || 'WebWorks';
    const isMarketing = lead.inquiry_type === 'marketing';

    // Limit repeat emails to the same address so the form can't be used to spam someone.
    // Each form type is tracked separately so a Get Started message doesn't suppress a marketing confirmation.
    const since = new Date(Date.now() - DUPLICATE_WINDOW_MS).toISOString();
    const recent = await rest(
      'leads?select=id&confirmation_status=eq.sent&email=eq.' + encodeURIComponent(lead.email) +
        '&inquiry_type=' + (isMarketing ? 'eq.marketing' : 'neq.marketing') +
        '&created_at=gte.' + encodeURIComponent(since) + '&limit=1'
    );
    if (!recent.ok) throw new Error('Duplicate check failed: ' + recent.status);
    const alreadyConfirmed = (await recent.json()).length > 0;

    if (alreadyConfirmed) {
      await setStatus('skipped');
    } else {
      await sendMail(env, fetchFn, {
        idempotencyKey: 'lead-confirmation-' + lead.id,
        to: lead.email,
        subject: (isMarketing ? 'We received your marketing request - ' : 'We received your message - ') + siteName,
        html:
          '<p>Hi ' + escapeHtml(lead.name.slice(0, 100)) + ',</p>' +
          (isMarketing
            ? '<p>Thanks for telling ' + escapeHtml(siteName) + ' about your marketing needs. We received your request and will review your details and come back with a tailored marketing plan shortly.</p>'
            : '<p>Thanks for reaching out to ' + escapeHtml(siteName) + '. We received your message and will get back to you shortly.</p>') +
          '<p>If you didn\'t submit this request, you can safely ignore this email.</p>' +
          '<p>- The ' + escapeHtml(siteName) + ' team</p>'
      });
      await setStatus('sent');
    }

    if (env.NOTIFY_EMAIL) {
      try {
        await sendMail(env, fetchFn, {
          idempotencyKey: 'lead-notification-' + lead.id,
          to: env.NOTIFY_EMAIL,
          replyTo: lead.email,
          subject: (lead.inquiry_type === 'marketing' ? 'New marketing lead: ' : 'New lead: ') + lead.name.replace(/[\r\n]+/g, ' ').slice(0, 100),
          html:
            '<table cellpadding="4">' +
            [['Name', lead.name], ['Email', lead.email], ['Phone', lead.phone], ['Business', lead.business], ['Website', lead.website], ['Industry', lead.industry], ['Needs', lead.services], ['Ad budget', lead.ad_budget], ['Start', lead.timeline], ['Message', lead.message], ['Page', lead.source]]
              .filter(([, value]) => value)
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

async function sendMail(
  env: Env,
  fetchFn: Fetch,
  mail: { to: string; subject: string; html: string; replyTo?: string; idempotencyKey: string }
): Promise<void> {
  const response = await fetchFn('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + env.RESEND_API_KEY,
      'Content-Type': 'application/json',
      'Idempotency-Key': mail.idempotencyKey
    },
    body: JSON.stringify({
      from: env.MAIL_FROM,
      to: [mail.to],
      subject: mail.subject,
      html: mail.html,
      ...(mail.replyTo ? { reply_to: mail.replyTo } : {})
    })
  });
  if (!response.ok) throw new Error('Resend failed: ' + response.status + ' ' + (await response.text()).slice(0, 300));
}
