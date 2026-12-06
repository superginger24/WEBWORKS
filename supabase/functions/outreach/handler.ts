// Outreach bot: drafts cold emails from editable templates, sends approved ones from Gmail
// on a schedule, and serves the password-protected dashboard API and unsubscribe page.

export interface Settings {
  active: boolean;
  mode: 'review' | 'auto';
  daily_cap: number;
  followup_days: number[];
  send_start_hour: number;
  send_end_hour: number;
  weekdays_only: boolean;
  timezone: string;
  min_gap_minutes: number;
  lead_goal: number | null;
  sender_name: string;
  physical_address: string;
  site_url: string;
  last_error: string | null;
}

export type ProspectStatus =
  | 'new' | 'queued' | 'contacted' | 'replied' | 'interested' | 'not_interested'
  | 'no_reply' | 'bounced' | 'unsubscribed' | 'skipped' | 'no_email';

export interface Prospect {
  id: string;
  created_at?: string;
  business: string;
  type: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  issues: string[];
  score: number;
  status: ProspectStatus;
  step: number;
  last_sent_at: string | null;
  next_action_at: string | null;
  thread_id: string | null;
  first_subject: string | null;
  notes: string | null;
  source: string | null;
  unsubscribe_token: string;
}

export interface Template {
  id: string;
  step: number;
  name: string;
  subject: string | null;
  body: string;
  active: boolean;
}

export type MessageStatus = 'draft' | 'approved' | 'sending' | 'sent' | 'failed' | 'skipped' | 'cancelled';

export interface Message {
  id: string;
  created_at?: string;
  prospect_id: string;
  template_id: string | null;
  step: number;
  subject: string;
  body: string;
  status: MessageStatus;
  error: string | null;
  sent_at: string | null;
  message_id: string | null;
}

export type NewProspect = Pick<Prospect, 'business' | 'type' | 'address' | 'phone' | 'email' | 'website' | 'issues' | 'score' | 'status' | 'source'>;
export type NewMessage = Pick<Message, 'prospect_id' | 'template_id' | 'step' | 'subject' | 'body' | 'status'>;

export interface Store {
  getSettings(): Promise<Settings>;
  updateSettings(patch: Partial<Settings>): Promise<Settings>;
  listTemplates(): Promise<Template[]>;
  saveTemplate(t: Partial<Template>): Promise<Template>;
  deleteTemplate(id: string): Promise<void>;
  getProspect(id: string): Promise<Prospect | null>;
  prospectByToken(token: string): Promise<Prospect | null>;
  updateProspect(id: string, patch: Partial<Prospect>): Promise<void>;
  listProspects(opts: { status?: string; q?: string; limit: number; offset: number }): Promise<{ rows: Prospect[]; total: number }>;
  countProspects(status: ProspectStatus): Promise<number>;
  /** Status "new" with an email, best score first. */
  newProspects(limit: number): Promise<Prospect[]>;
  /** Status "contacted" whose next_action_at has passed. */
  dueProspects(nowIso: string): Promise<Prospect[]>;
  existingKeys(emailKeys: string[], bizKeys: string[]): Promise<{ emails: Set<string>; biz: Set<string> }>;
  insertProspects(rows: NewProspect[]): Promise<number>;
  suppressedAmong(emailKeys: string[]): Promise<Set<string>>;
  suppress(emailKey: string, reason: string): Promise<void>;
  /** Returns null if a live message already exists for that prospect and step. */
  insertMessage(m: NewMessage): Promise<Message | null>;
  getMessage(id: string): Promise<Message | null>;
  /** Applies the patch only if the message is currently in one of onlyIf; returns null otherwise. */
  updateMessage(id: string, patch: Partial<Message>, onlyIf?: MessageStatus[]): Promise<Message | null>;
  listMessages(statuses: MessageStatus[], limit: number): Promise<Message[]>;
  countMessages(statuses: MessageStatus[]): Promise<number>;
  nextApproved(): Promise<Message | null>;
  cancelPending(prospectId: string): Promise<void>;
  approveAllDrafts(): Promise<number>;
  sentToday(tz: string): Promise<number>;
  lastSentAt(): Promise<string | null>;
  stats(tz: string): Promise<unknown>;
  authFailuresSince(iso: string): Promise<number>;
  addAuthFailure(): Promise<void>;
}

export interface OutgoingMail {
  to: string;
  fromName: string;
  subject: string;
  text: string;
  messageId: string;
  inReplyTo?: string;
  unsubscribeUrl: string;
}

export interface Env {
  ADMIN_PASSWORD?: string;
  TICK_SECRET?: string;
  SMTP_USER?: string;
  SMTP_PASSWORD?: string;
  SUPABASE_URL?: string;
  ALLOWED_ORIGIN?: string;
}

export interface Deps {
  store: Store;
  send: (mail: OutgoingMail) => Promise<void>;
  env: Env;
  now?: () => Date;
}

const DONE: ProspectStatus[] = ['replied', 'interested', 'not_interested', 'no_reply', 'bounced', 'unsubscribed', 'skipped', 'no_email'];
const MARKABLE: ProspectStatus[] = ['new', 'replied', 'interested', 'not_interested', 'no_reply', 'bounced', 'unsubscribed', 'skipped'];
const LOCKOUT_LIMIT = 10;
const LOCKOUT_WINDOW_MS = 15 * 60 * 1000;
const NO_REPLY_AFTER_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/* ------------------------------------------------------------------ helpers */

export function safeEqual(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function hostOf(url: string | null): string {
  if (!url) return '';
  try { return new URL(/^https?:\/\//i.test(url) ? url : 'http://' + url).hostname.replace(/^www\./, ''); } catch { return url; }
}

/** Turns raw audit findings into short, readable bullet points. */
export function cleanIssues(issues: string[]): string[] {
  return issues
    .map(i => i.replace(/\s*Confirm the business is still operating[^]*$/i, '').trim())
    .filter(i => i && !/^note:/i.test(i) && !/^could not check/i.test(i))
    .map(i => i.charAt(0).toUpperCase() + i.slice(1).replace(/\.$/, ''));
}

export function templateVars(p: Prospect, s: Settings): Record<string, string> {
  const issues = cleanIssues(p.issues).slice(0, 3);
  const city = (p.address || '').split(',').map(x => x.trim()).filter(Boolean).pop() || '';
  return {
    business: p.business,
    website: hostOf(p.website) || 'your website',
    website_url: p.website || '',
    issues: issues.length ? issues.map(i => '- ' + i).join('\n') : '- A few things that look dated on phones',
    top_issue: issues[0] || 'a few things that look dated on phones',
    type: p.type || 'business',
    city,
    sender_name: s.sender_name,
    site_url: s.site_url
  };
}

export const PLACEHOLDERS = ['business', 'website', 'website_url', 'issues', 'top_issue', 'type', 'city', 'sender_name', 'site_url'];

export function render(text: string, vars: Record<string, string>): string {
  return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (m, key) => (key in vars ? vars[key] : m));
}

export function footer(s: Settings, unsubscribeUrl: string): string {
  return '\n\n--\n' + (s.physical_address ? s.physical_address + '\n' : '') +
    "Not interested? Reply \"no thanks\" or unsubscribe here and I won't email again: " + unsubscribeUrl;
}

function localTime(now: Date, tz: string): { hour: number; weekday: string } {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', hourCycle: 'h23', weekday: 'short' }).formatToParts(now);
  return {
    hour: Number(parts.find(p => p.type === 'hour')?.value ?? 0),
    weekday: parts.find(p => p.type === 'weekday')?.value ?? ''
  };
}

export function inSendWindow(now: Date, s: Settings): boolean {
  const { hour, weekday } = localTime(now, s.timezone);
  if (s.weekdays_only && (weekday === 'Sat' || weekday === 'Sun')) return false;
  return hour >= s.send_start_hour && hour < s.send_end_hour;
}

function pick<T>(items: T[]): T | undefined {
  return items[Math.floor(Math.random() * items.length)];
}

const unsubscribeUrl = (env: Env, token: string) =>
  (env.SUPABASE_URL || '').replace(/\/$/, '') + '/functions/v1/outreach/unsubscribe?t=' + encodeURIComponent(token);

/* ------------------------------------------------------------------ the bot */

export interface TickResult {
  drafted: number;
  followups: number;
  closed: number;
  sent: number;
  notes: string[];
}

async function draftFor(d: Deps, p: Prospect, step: number, templates: Template[], s: Settings): Promise<Message | null> {
  const tpl = pick(templates.filter(t => t.active && t.step === step));
  if (!tpl) return null;
  const vars = templateVars(p, s);
  const subject = step > 1 && !tpl.subject?.trim()
    ? 'Re: ' + (p.first_subject || render(templates.find(t => t.step === 1)?.subject || 'Following up', vars))
    : render(tpl.subject || '', vars);
  return d.store.insertMessage({
    prospect_id: p.id,
    template_id: tpl.id,
    step,
    subject: subject.slice(0, 300),
    body: render(tpl.body, vars),
    status: s.mode === 'auto' ? 'approved' : 'draft'
  });
}

export async function tick(d: Deps): Promise<TickResult> {
  const { store } = d;
  const now = (d.now ?? (() => new Date()))();
  const s = await store.getSettings();
  const templates = await store.listTemplates();
  const result: TickResult = { drafted: 0, followups: 0, closed: 0, sent: 0, notes: [] };

  if (s.active && s.lead_goal && (await store.countProspects('interested')) >= s.lead_goal) {
    await store.updateSettings({ active: false, last_error: 'Lead goal of ' + s.lead_goal + ' reached, so the bot turned itself off.' });
    s.active = false;
    result.notes.push('Lead goal reached; bot turned off');
  }

  // Follow-ups for businesses that haven't replied, and closing out finished sequences.
  for (const p of await store.dueProspects(now.toISOString())) {
    if (p.step > s.followup_days.length) {
      await store.updateProspect(p.id, { status: 'no_reply', next_action_at: null });
      result.closed++;
      continue;
    }
    const msg = await draftFor(d, p, p.step + 1, templates, s);
    if (msg) {
      await store.updateProspect(p.id, { next_action_at: null });
      result.followups++;
    } else if (!templates.some(t => t.active && t.step === p.step + 1)) {
      // No template for this follow-up, so the sequence ends here.
      await store.updateProspect(p.id, { status: 'no_reply', next_action_at: null });
      result.closed++;
    }
  }

  // Keep about one day's worth of first emails queued up.
  const room = s.daily_cap - (await store.countMessages(['draft', 'approved']));
  if (room > 0) {
    if (!templates.some(t => t.active && t.step === 1)) {
      result.notes.push('No active first-email template');
    } else {
      const fresh = await store.newProspects(room);
      const blocked = await store.suppressedAmong(fresh.map(p => (p.email || '').toLowerCase()));
      for (const p of fresh) {
        if (blocked.has((p.email || '').toLowerCase())) {
          await store.updateProspect(p.id, { status: 'unsubscribed' });
          continue;
        }
        if (await draftFor(d, p, 1, templates, s)) {
          await store.updateProspect(p.id, { status: 'queued' });
          result.drafted++;
        }
      }
    }
  }

  const blocker = await sendBlocker(d, s, now);
  if (blocker) result.notes.push(blocker);
  else if (await sendNext(d, s, now)) result.sent++;
  return result;
}

async function sendBlocker(d: Deps, s: Settings, now: Date): Promise<string | null> {
  if (!s.active) return 'Bot is off';
  if (!d.env.SMTP_USER || !d.env.SMTP_PASSWORD) return 'Gmail is not connected (SMTP_USER / SMTP_PASSWORD)';
  if (!s.sender_name.trim() || !s.physical_address.trim()) return 'Add your name and mailing address in Settings';
  if (!inSendWindow(now, s)) return 'Outside sending hours';
  if ((await d.store.sentToday(s.timezone)) >= s.daily_cap) return 'Daily limit reached';
  const last = await d.store.lastSentAt();
  if (last && now.getTime() - new Date(last).getTime() < s.min_gap_minutes * 60 * 1000) return 'Spacing out sends';
  return null;
}

async function sendNext(d: Deps, s: Settings, now: Date): Promise<boolean> {
  const { store } = d;
  const next = await store.nextApproved();
  if (!next) return false;
  const msg = await store.updateMessage(next.id, { status: 'sending' }, ['approved']);
  if (!msg) return false;

  const p = await store.getProspect(msg.prospect_id);
  if (!p || !p.email || DONE.includes(p.status)) {
    await store.updateMessage(msg.id, { status: 'cancelled', error: 'Business is no longer in an active sequence' });
    return false;
  }
  const emailKey = p.email.toLowerCase();
  if ((await store.suppressedAmong([emailKey])).has(emailKey)) {
    await store.updateMessage(msg.id, { status: 'cancelled', error: 'Address is on the do-not-contact list' });
    await store.updateProspect(p.id, { status: 'unsubscribed', next_action_at: null });
    return false;
  }
  if (/\{\{\s*\w+\s*\}\}/.test(msg.subject + msg.body)) {
    await store.updateMessage(msg.id, { status: 'failed', error: 'Email still contains an unfilled {{placeholder}}' });
    return false;
  }

  const domain = (d.env.SMTP_USER || '').split('@')[1] || 'localhost';
  const messageId = '<' + crypto.randomUUID() + '@' + domain + '>';
  const unsub = unsubscribeUrl(d.env, p.unsubscribe_token);
  try {
    await d.send({
      to: p.email,
      fromName: s.sender_name,
      subject: msg.subject,
      text: msg.body.trim() + footer(s, unsub),
      messageId,
      inReplyTo: p.thread_id || undefined,
      unsubscribeUrl: unsub
    });
  } catch (error) {
    const reason = String((error as Error)?.message || error).slice(0, 500);
    await store.updateMessage(msg.id, { status: 'failed', error: reason });
    await store.updateSettings({ active: false, last_error: 'Sending failed, so the bot turned itself off: ' + reason });
    return false;
  }

  const wait = msg.step <= s.followup_days.length ? s.followup_days[msg.step - 1] : NO_REPLY_AFTER_DAYS;
  await store.updateMessage(msg.id, { status: 'sent', sent_at: now.toISOString(), message_id: messageId, error: null });
  await store.updateProspect(p.id, {
    status: 'contacted',
    step: msg.step,
    last_sent_at: now.toISOString(),
    next_action_at: new Date(now.getTime() + wait * DAY_MS).toISOString(),
    thread_id: p.thread_id || messageId,
    first_subject: p.first_subject || msg.subject
  });
  return true;
}

/* ------------------------------------------------------------------ import */

const str = (v: unknown, max: number) => {
  const s = typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '';
  return s ? s.slice(0, max) : null;
};

/** Accepts rows from scripts/find-leads.js (napa-leads.json) or a CSV converted to objects. */
export function normalizeProspect(raw: Record<string, unknown>): NewProspect | null {
  const business = str(raw.business ?? raw.name, 200);
  if (!business) return null;
  let email = str(raw.email, 254)?.toLowerCase().replace(/^mailto:/, '') ?? null;
  if (email && !EMAIL_RE.test(email)) email = null;
  const issuesRaw = raw.issues ?? raw.found ?? raw.what_is_wrong;
  const issues = (Array.isArray(issuesRaw) ? issuesRaw : typeof issuesRaw === 'string' ? issuesRaw.split(/;\s*|\n/) : [])
    .map(i => String(i).trim().slice(0, 300)).filter(Boolean).slice(0, 10);
  const score = Number(raw.score);
  return {
    business,
    type: str(raw.type, 100),
    address: str(raw.address, 300),
    phone: str(raw.phone, 50),
    email,
    website: str(raw.website ?? raw.site ?? raw.finalUrl, 2048),
    issues,
    score: Number.isFinite(score) ? Math.round(score) : 0,
    status: email ? 'new' : 'no_email',
    source: str(raw.source, 200) ?? 'import'
  };
}

export async function importProspects(store: Store, rows: unknown[]): Promise<{ added: number; duplicates: number; invalid: number; withoutEmail: number }> {
  const seenEmail = new Set<string>();
  const seenBiz = new Set<string>();
  const list: NewProspect[] = [];
  let invalid = 0;
  for (const r of rows.slice(0, 5000)) {
    const p = r && typeof r === 'object' ? normalizeProspect(r as Record<string, unknown>) : null;
    if (!p) { invalid++; continue; }
    list.push(p);
  }
  const bizKey = (p: NewProspect) => p.business.trim().toLowerCase() + '|' + (p.website || '').toLowerCase();
  const existing = await store.existingKeys(list.map(p => p.email!).filter(Boolean), list.map(bizKey));
  const blocked = await store.suppressedAmong(list.map(p => p.email!).filter(Boolean));
  const fresh = list.filter(p => {
    const b = bizKey(p);
    if (existing.biz.has(b) || seenBiz.has(b) || (p.email && (existing.emails.has(p.email) || seenEmail.has(p.email)))) return false;
    seenBiz.add(b);
    if (p.email) seenEmail.add(p.email);
    return true;
  }).map(p => (p.email && blocked.has(p.email) ? { ...p, status: 'unsubscribed' as const } : p));
  const added = fresh.length ? await store.insertProspects(fresh) : 0;
  return { added, duplicates: list.length - fresh.length, invalid, withoutEmail: fresh.filter(p => !p.email).length };
}

/* ------------------------------------------------------------------ HTTP */

function cors(env: Env): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN || '*',
    'Access-Control-Allow-Headers': 'content-type, x-admin-password',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin'
  };
}

const json = (body: unknown, status: number, env: Env) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...cors(env) } });

const page = (title: string, inner: string, status = 200) =>
  new Response(
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<meta name="robots" content="noindex"><title>' + escapeHtml(title) + '</title><style>body{font-family:system-ui,sans-serif;max-width:520px;margin:80px auto;padding:0 20px;color:#1a1a1a;line-height:1.6}' +
      'button{font:inherit;padding:12px 22px;border-radius:8px;border:0;background:#1a1a1a;color:#fff;cursor:pointer}</style></head><body>' + inner + '</body></html>',
    { status, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
  );

async function unsubscribe(req: Request, d: Deps, url: URL): Promise<Response> {
  const token = url.searchParams.get('t') || '';
  const p = /^[0-9a-f-]{36}$/i.test(token) ? await d.store.prospectByToken(token) : null;
  if (!p) return page('Link not recognized', '<h1>Link not recognized</h1><p>This unsubscribe link is invalid or has expired. Reply to the email with "unsubscribe" and we\'ll remove you.</p>', 404);
  // A GET only shows a button, so link scanners that open URLs can't unsubscribe people by accident.
  if (req.method === 'GET') {
    return page('Unsubscribe', '<h1>Unsubscribe</h1><p>Stop all emails to <b>' + escapeHtml(p.email || p.business) + '</b>?</p>' +
      '<form method="post"><button type="submit">Unsubscribe</button></form>');
  }
  if (p.email) await d.store.suppress(p.email.toLowerCase(), 'unsubscribed');
  await d.store.cancelPending(p.id);
  await d.store.updateProspect(p.id, { status: 'unsubscribed', next_action_at: null });
  return page('Unsubscribed', '<h1>You\'re unsubscribed</h1><p>You won\'t receive any more emails from us. Sorry for the bother.</p>');
}

async function admin(req: Request, d: Deps): Promise<Response> {
  const { store, env } = d;
  const now = (d.now ?? (() => new Date()))();
  if ((await store.authFailuresSince(new Date(now.getTime() - LOCKOUT_WINDOW_MS).toISOString())) >= LOCKOUT_LIMIT) {
    return json({ error: 'Too many wrong passwords. Try again in 15 minutes.' }, 429, env);
  }
  if (!safeEqual(req.headers.get('x-admin-password') ?? '', env.ADMIN_PASSWORD!)) {
    await store.addAuthFailure();
    return json({ error: 'Wrong password' }, 401, env);
  }

  let body: Record<string, any>;
  try { body = await req.json(); } catch { return json({ error: 'Invalid JSON' }, 400, env); }
  const ok = (data: unknown = { ok: true }) => json(data, 200, env);
  const bad = (error: string) => json({ error }, 400, env);

  switch (body.action) {
    case 'login':
      return ok();

    case 'overview': {
      const s = await store.getSettings();
      return ok({
        settings: s,
        stats: await store.stats(s.timezone),
        templates: await store.listTemplates(),
        gmailConnected: Boolean(env.SMTP_USER && env.SMTP_PASSWORD),
        sender: env.SMTP_USER || null,
        inWindow: inSendWindow(now, s)
      });
    }

    case 'queue': {
      const messages = await store.listMessages(['draft', 'approved', 'failed'], 200);
      const prospects = await Promise.all(messages.map(m => store.getProspect(m.prospect_id)));
      return ok({ messages: messages.map((m, i) => ({ ...m, prospect: prospects[i] })) });
    }

    case 'update_message': {
      const m = await store.getMessage(String(body.id));
      if (!m) return bad('Email not found');
      const patch: Partial<Message> = {};
      if (typeof body.subject === 'string') patch.subject = body.subject.slice(0, 300);
      if (typeof body.body === 'string') patch.body = body.body.slice(0, 10000);
      if (body.status) {
        if (!['draft', 'approved', 'skipped'].includes(body.status)) return bad('Invalid status');
        patch.status = body.status;
        if (body.status !== 'skipped') patch.error = null;
      }
      const editable: MessageStatus[] = ['draft', 'approved', 'failed'];
      const updated = await store.updateMessage(m.id, patch, editable);
      if (!updated) return bad('This email was already sent or removed');
      if (patch.status === 'skipped') {
        await store.updateProspect(m.prospect_id, { status: m.step === 1 ? 'skipped' : 'no_reply', next_action_at: null });
      }
      return ok({ message: updated });
    }

    case 'approve_all':
      return ok({ approved: await store.approveAllDrafts() });

    case 'prospects': {
      const limit = Math.min(Math.max(Number(body.limit) || 50, 1), 200);
      const offset = Math.max(Number(body.offset) || 0, 0);
      return ok(await store.listProspects({ status: body.status || undefined, q: typeof body.q === 'string' ? body.q.slice(0, 100) : undefined, limit, offset }));
    }

    case 'update_prospect': {
      const p = await store.getProspect(String(body.id));
      if (!p) return bad('Business not found');
      const patch: Partial<Prospect> = {};
      if (typeof body.notes === 'string') patch.notes = body.notes.slice(0, 5000);
      if (typeof body.email === 'string') {
        const email = body.email.trim().toLowerCase();
        if (email && !EMAIL_RE.test(email)) return bad('That email address looks wrong');
        patch.email = email || null;
        if (p.status === 'no_email' && email) patch.status = 'new';
        if (!email && p.status === 'new') patch.status = 'no_email';
      }
      if (Array.isArray(body.issues)) patch.issues = body.issues.map((i: unknown) => String(i).trim().slice(0, 300)).filter(Boolean).slice(0, 10);
      if (body.status) {
        if (!MARKABLE.includes(body.status)) return bad('Invalid status');
        patch.status = body.status;
        if (body.status === 'new') {
          if (!(patch.email ?? p.email)) patch.status = 'no_email';
          Object.assign(patch, { step: 0, next_action_at: null, thread_id: null, first_subject: null });
        } else {
          patch.next_action_at = null;
        }
        if (body.status !== 'new') await store.cancelPending(p.id);
        const email = (patch.email ?? p.email)?.toLowerCase();
        if (email && (body.status === 'unsubscribed' || body.status === 'bounced')) await store.suppress(email, body.status);
      }
      await store.updateProspect(p.id, patch);
      return ok();
    }

    case 'import': {
      if (!Array.isArray(body.rows)) return bad('Expected a list of businesses');
      return ok(await importProspects(store, body.rows));
    }

    case 'save_template': {
      const t = body.template || {};
      const step = Number(t.step);
      if (!Number.isInteger(step) || step < 1 || step > 10) return bad('Step must be 1 to 10');
      if (!String(t.name || '').trim()) return bad('Give the template a name');
      if (!String(t.body || '').trim()) return bad('The email body is empty');
      if (step === 1 && !String(t.subject || '').trim()) return bad('The first email needs a subject');
      const unknown = [...String((t.subject || '') + t.body).matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map(m => m[1]).filter(k => !PLACEHOLDERS.includes(k));
      if (unknown.length) return bad('Unknown placeholder: {{' + unknown[0] + '}}');
      return ok({ template: await store.saveTemplate({
        ...(t.id ? { id: String(t.id) } : {}),
        step,
        name: String(t.name).trim().slice(0, 100),
        subject: String(t.subject || '').trim().slice(0, 200) || null,
        body: String(t.body).slice(0, 10000),
        active: t.active !== false
      }) });
    }

    case 'delete_template':
      await store.deleteTemplate(String(body.id));
      return ok();

    case 'preview': {
      const s = await store.getSettings();
      const sample: Prospect = (body.prospect_id && (await store.getProspect(String(body.prospect_id)))) ||
        (await store.newProspects(1))[0] || {
          id: '', business: 'Sample Bakery', type: 'bakery', address: '123 Main St, Napa', phone: null, email: 'owner@example.com',
          website: 'https://samplebakery.com', issues: ['no mobile viewport tag (not built for phones)', 'footer copyright stuck at 2016'],
          score: 5, status: 'new', step: 0, last_sent_at: null, next_action_at: null, thread_id: null, first_subject: null,
          notes: null, source: null, unsubscribe_token: '00000000-0000-0000-0000-000000000000'
        };
      const vars = templateVars(sample, s);
      return ok({
        business: sample.business,
        subject: render(String(body.subject || ''), vars),
        body: render(String(body.body || ''), vars) + footer(s, unsubscribeUrl(env, sample.unsubscribe_token))
      });
    }

    case 'update_settings': {
      const v = body.settings || {};
      const patch: Partial<Settings> = {};
      const int = (x: unknown, lo: number, hi: number) => { const n = Number(x); return Number.isInteger(n) && n >= lo && n <= hi ? n : undefined; };
      if (typeof v.active === 'boolean') patch.active = v.active;
      if (v.mode === 'review' || v.mode === 'auto') patch.mode = v.mode;
      if (v.daily_cap !== undefined) { const n = int(v.daily_cap, 0, 200); if (n === undefined) return bad('Daily limit must be 0 to 200'); patch.daily_cap = n; }
      if (v.followup_days !== undefined) {
        const days = (Array.isArray(v.followup_days) ? v.followup_days : String(v.followup_days).split(/[\s,]+/)).filter((x: unknown) => String(x).trim() !== '').map(Number);
        if (days.length > 9 || days.some((n: number) => !Number.isInteger(n) || n < 1 || n > 60)) return bad('Follow-up days must be whole numbers from 1 to 60');
        patch.followup_days = days;
      }
      if (v.send_start_hour !== undefined) { const n = int(v.send_start_hour, 0, 23); if (n === undefined) return bad('Start hour must be 0 to 23'); patch.send_start_hour = n; }
      if (v.send_end_hour !== undefined) { const n = int(v.send_end_hour, 1, 24); if (n === undefined) return bad('End hour must be 1 to 24'); patch.send_end_hour = n; }
      if (typeof v.weekdays_only === 'boolean') patch.weekdays_only = v.weekdays_only;
      if (typeof v.timezone === 'string') {
        try { new Intl.DateTimeFormat('en-US', { timeZone: v.timezone }); } catch { return bad('Unknown time zone'); }
        patch.timezone = v.timezone;
      }
      if (v.min_gap_minutes !== undefined) { const n = int(v.min_gap_minutes, 0, 600); if (n === undefined) return bad('Spacing must be 0 to 600 minutes'); patch.min_gap_minutes = n; }
      if (v.lead_goal !== undefined) {
        if (v.lead_goal === null || v.lead_goal === '') patch.lead_goal = null;
        else { const n = int(v.lead_goal, 1, 100000); if (n === undefined) return bad('Lead goal must be a positive number'); patch.lead_goal = n; }
      }
      if (typeof v.sender_name === 'string') patch.sender_name = v.sender_name.trim().slice(0, 100);
      if (typeof v.physical_address === 'string') patch.physical_address = v.physical_address.trim().slice(0, 300);
      if (typeof v.site_url === 'string') patch.site_url = v.site_url.trim().slice(0, 300);
      if (v.clear_error) patch.last_error = null;
      const merged = { ...(await store.getSettings()), ...patch };
      if (merged.send_end_hour <= merged.send_start_hour) return bad('Sending hours must end after they start');
      if (patch.active && (!merged.sender_name || !merged.physical_address)) return bad('Add your name and mailing address before turning the bot on');
      if (patch.active) patch.last_error = null;
      return ok({ settings: await store.updateSettings(patch) });
    }

    case 'run_now':
      return ok({ result: await tick(d) });

    default:
      return bad('Unknown action');
  }
}

export async function handle(req: Request, d: Deps): Promise<Response> {
  const { env } = d;
  const url = new URL(req.url);
  const route = url.pathname.replace(/\/+$/, '').split('/').pop();

  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(env) });

  try {
    if (route === 'unsubscribe' && (req.method === 'GET' || req.method === 'POST')) return await unsubscribe(req, d, url);
    if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405, env);
    if (route === 'tick') {
      if (!env.TICK_SECRET || !safeEqual(req.headers.get('x-tick-secret') ?? '', env.TICK_SECRET)) return json({ error: 'Unauthorized' }, 401, env);
      return json(await tick(d), 200, env);
    }
    if (route === 'admin') {
      if (!env.ADMIN_PASSWORD || env.ADMIN_PASSWORD.length < 4) return json({ error: 'Set an ADMIN_PASSWORD of at least 4 characters' }, 500, env);
      return await admin(req, d);
    }
  } catch (error) {
    console.error('outreach error', error);
    if (route === 'unsubscribe') return page('Something went wrong', '<h1>Something went wrong</h1><p>Please try again, or reply to the email with "unsubscribe".</p>', 500);
    return json({ error: 'Server error' }, 500, env);
  }
  return json({ error: 'Not found' }, 404, env);
}
