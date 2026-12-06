import { assert, assertEquals, assertMatch } from 'jsr:@std/assert@1';
import {
  cleanIssues, handle, importProspects, inSendWindow, tick,
  type Deps, type Message, type MessageStatus, type OutgoingMail, type Prospect, type Settings, type Store, type Template
} from './handler.ts';

const PASSWORD = 'correct horse battery';
// Tuesday 10:00 in Los Angeles
const TUESDAY_10AM = new Date('2026-12-08T18:00:00Z');

function memoryStore(init: { prospects?: Partial<Prospect>[]; templates?: Template[]; settings?: Partial<Settings> } = {}) {
  let n = 0;
  const id = () => 'id-' + ++n;
  const settings: Settings = {
    active: true, mode: 'review', daily_cap: 20, followup_days: [4, 7], send_start_hour: 8, send_end_hour: 17,
    weekdays_only: true, timezone: 'America/Los_Angeles', min_gap_minutes: 12, lead_goal: null,
    sender_name: 'Jack', physical_address: '1 Main St, Napa, CA', site_url: 'https://webworks.example', last_error: null,
    ...init.settings
  };
  const templates: Template[] = init.templates ?? [
    { id: 't1', step: 1, name: 'Intro', subject: 'About {{business}}', body: 'Hi {{business}},\n{{issues}}\n{{sender_name}}', active: true },
    { id: 't2', step: 2, name: 'Bump', subject: null, body: 'Following up on {{website}}', active: true },
    { id: 't3', step: 3, name: 'Last', subject: null, body: 'Last note', active: true }
  ];
  const prospects: Prospect[] = (init.prospects ?? []).map(p => ({
    id: id(), business: 'Biz', type: null, address: null, phone: null, email: null, website: null, issues: [], score: 0,
    status: p.email ? 'new' : 'no_email', step: 0, last_sent_at: null, next_action_at: null, thread_id: null,
    first_subject: null, notes: null, source: null, unsubscribe_token: crypto.randomUUID(), ...p
  } as Prospect));
  const messages: Message[] = [];
  const suppressed = new Map<string, string>();
  let failures = 0;
  const live: MessageStatus[] = ['draft', 'approved', 'sending', 'sent'];

  const store: Store = {
    getSettings: async () => ({ ...settings }),
    updateSettings: async patch => Object.assign(settings, patch),
    listTemplates: async () => templates,
    saveTemplate: async t => { const x = { id: id(), ...t } as Template; templates.push(x); return x; },
    deleteTemplate: async () => {},
    getProspect: async pid => prospects.find(p => p.id === pid) ?? null,
    prospectByToken: async t => prospects.find(p => p.unsubscribe_token === t) ?? null,
    updateProspect: async (pid, patch) => { Object.assign(prospects.find(p => p.id === pid)!, patch); },
    listProspects: async () => ({ rows: prospects, total: prospects.length }),
    countProspects: async status => prospects.filter(p => p.status === status).length,
    newProspects: async limit => prospects.filter(p => p.status === 'new' && p.email).sort((a, b) => b.score - a.score).slice(0, limit),
    dueProspects: async iso => prospects.filter(p => p.status === 'contacted' && p.next_action_at && p.next_action_at <= iso),
    existingKeys: async () => ({
      emails: new Set(prospects.map(p => p.email!).filter(Boolean)),
      biz: new Set(prospects.map(p => p.business.toLowerCase() + '|' + (p.website || '').toLowerCase()))
    }),
    insertProspects: async rows => { rows.forEach(r => prospects.push({ ...(r as Prospect), id: id(), step: 0, unsubscribe_token: crypto.randomUUID() })); return rows.length; },
    suppressedAmong: async keys => new Set(keys.filter(k => suppressed.has(k))),
    suppress: async (key, reason) => { suppressed.set(key, reason); },
    insertMessage: async m => {
      if (messages.some(x => x.prospect_id === m.prospect_id && x.step === m.step && live.includes(x.status))) return null;
      const msg = { ...m, id: id(), error: null, sent_at: null, message_id: null } as Message;
      messages.push(msg);
      return msg;
    },
    getMessage: async mid => messages.find(m => m.id === mid) ?? null,
    updateMessage: async (mid, patch, onlyIf) => {
      const m = messages.find(x => x.id === mid);
      if (!m || (onlyIf && !onlyIf.includes(m.status))) return null;
      return Object.assign(m, patch);
    },
    listMessages: async statuses => messages.filter(m => statuses.includes(m.status)),
    countMessages: async statuses => messages.filter(m => statuses.includes(m.status)).length,
    nextApproved: async () => messages.find(m => m.status === 'approved') ?? null,
    cancelPending: async pid => { messages.filter(m => m.prospect_id === pid && ['draft', 'approved', 'failed'].includes(m.status)).forEach(m => (m.status = 'cancelled')); },
    approveAllDrafts: async () => { const d = messages.filter(m => m.status === 'draft'); d.forEach(m => (m.status = 'approved')); return d.length; },
    sentToday: async () => messages.filter(m => m.status === 'sent').length,
    lastSentAt: async () => messages.filter(m => m.sent_at).map(m => m.sent_at!).sort().pop() ?? null,
    stats: async () => ({}),
    authFailuresSince: async () => failures,
    addAuthFailure: async () => { failures++; }
  };
  return { store, settings, prospects, messages, suppressed };
}

function deps(mem: ReturnType<typeof memoryStore>, at = TUESDAY_10AM) {
  const sent: OutgoingMail[] = [];
  const clock = { now: at };
  const d: Deps = {
    store: mem.store,
    send: async m => { sent.push(m); },
    env: { ADMIN_PASSWORD: PASSWORD, TICK_SECRET: 'tick-secret', SMTP_USER: 'me@gmail.com', SMTP_PASSWORD: 'app-pass', SUPABASE_URL: 'https://x.supabase.co' },
    now: () => clock.now
  };
  return { d, sent, clock };
}

const adminCall = (d: Deps, body: unknown, password = PASSWORD) =>
  handle(new Request('https://x.supabase.co/functions/v1/outreach/admin', {
    method: 'POST', headers: { 'x-admin-password': password, 'content-type': 'application/json' }, body: JSON.stringify(body)
  }), d);

Deno.test('review mode drafts emails but sends nothing until approved', async () => {
  const mem = memoryStore({ prospects: [{ business: 'Napa Bakery', email: 'owner@napabakery.com', website: 'http://napabakery.com', issues: ['no mobile viewport tag (not built for phones)'], score: 5 }] });
  const { d, sent } = deps(mem);

  const first = await tick(d);
  assertEquals(first.drafted, 1);
  assertEquals(sent.length, 0);
  assertEquals(mem.messages[0].status, 'draft');
  assertEquals(mem.messages[0].subject, 'About Napa Bakery');
  assertMatch(mem.messages[0].body, /- No mobile viewport tag/);
  assertEquals(mem.prospects[0].status, 'queued');

  mem.messages[0].status = 'approved';
  const second = await tick(d);
  assertEquals(second.sent, 1);
  assertEquals(sent[0].to, 'owner@napabakery.com');
  assertMatch(sent[0].text, /1 Main St, Napa, CA/);
  assertMatch(sent[0].text, /outreach\/unsubscribe\?t=/);
  assertEquals(mem.prospects[0].status, 'contacted');
  assertEquals(mem.prospects[0].step, 1);
});

Deno.test('follow-ups thread under the first email, then the sequence closes', async () => {
  const mem = memoryStore({ prospects: [{ business: 'Napa Bakery', email: 'owner@napabakery.com', website: 'napabakery.com' }], settings: { mode: 'auto', min_gap_minutes: 0 } });
  const { d, sent, clock } = deps(mem);

  await tick(d);
  assertEquals(sent.length, 1);
  const firstId = sent[0].messageId;

  clock.now = new Date(TUESDAY_10AM.getTime() + 3 * 864e5); // Friday: not due yet
  await tick(d);
  assertEquals(sent.length, 1);

  clock.now = new Date(TUESDAY_10AM.getTime() + 6 * 864e5); // next Monday: 4-day follow-up is due
  await tick(d);
  assertEquals(sent.length, 2);
  assertEquals(sent[1].subject, 'Re: About Napa Bakery');
  assertEquals(sent[1].inReplyTo, firstId);

  clock.now = new Date(clock.now.getTime() + 7 * 864e5);
  await tick(d);
  assertEquals(sent.length, 3);

  clock.now = new Date(clock.now.getTime() + 7 * 864e5);
  const last = await tick(d);
  assertEquals(last.closed, 1);
  assertEquals(mem.prospects[0].status, 'no_reply');
  assertEquals(sent.length, 3);
});

Deno.test('respects daily cap, spacing, sending hours, and the off switch', async () => {
  const mem = memoryStore({
    prospects: [1, 2, 3].map(i => ({ business: 'Biz ' + i, email: `b${i}@example.com` })),
    settings: { mode: 'auto', daily_cap: 2, min_gap_minutes: 30 }
  });
  const { d, sent, clock } = deps(mem);

  await tick(d);
  assertEquals(sent.length, 1);
  clock.now = new Date(TUESDAY_10AM.getTime() + 10 * 60e3);
  assertEquals((await tick(d)).notes, ['Spacing out sends']);
  clock.now = new Date(TUESDAY_10AM.getTime() + 40 * 60e3);
  await tick(d);
  assertEquals(sent.length, 2);
  clock.now = new Date(TUESDAY_10AM.getTime() + 90 * 60e3);
  assertEquals((await tick(d)).notes, ['Daily limit reached']);

  assert(!inSendWindow(new Date('2026-12-12T18:00:00Z'), mem.settings)); // Saturday
  assert(!inSendWindow(new Date('2026-12-08T03:00:00Z'), mem.settings)); // 7pm Monday

  mem.settings.active = false;
  assertEquals((await tick(d)).notes, ['Bot is off']);
});

Deno.test('marking a reply stops pending emails; unsubscribe needs a POST and blocks re-imports', async () => {
  const mem = memoryStore({ prospects: [
    { business: 'A', email: 'a@example.com' },
    { business: 'B', email: 'b@example.com' }
  ] });
  const { d, sent } = deps(mem);
  await tick(d);
  assertEquals(mem.messages.length, 2);

  const res = await adminCall(d, { action: 'update_prospect', id: mem.prospects[0].id, status: 'interested' });
  assertEquals(res.status, 200);
  assertEquals(mem.messages[0].status, 'cancelled');

  const url = 'https://x.supabase.co/functions/v1/outreach/unsubscribe?t=' + mem.prospects[1].unsubscribe_token;
  assertEquals((await handle(new Request(url), d)).status, 200);
  assertEquals(mem.prospects[1].status, 'queued');
  await handle(new Request(url, { method: 'POST', body: 'List-Unsubscribe=One-Click' }), d);
  assertEquals(mem.prospects[1].status, 'unsubscribed');
  assertEquals(mem.messages[1].status, 'cancelled');

  await adminCall(d, { action: 'approve_all' });
  await tick(d);
  assertEquals(sent.length, 0);

  const again = await importProspects(mem.store, [{ name: 'B Again', email: 'B@example.com', site: 'https://b2.example' }]);
  assertEquals(again.duplicates, 1);

  // An address on the do-not-contact list stays blocked even if it comes back under a new record.
  mem.suppressed.set('c@example.com', 'bounced');
  await importProspects(mem.store, [{ name: 'C', email: 'c@example.com' }]);
  assertEquals(mem.prospects[2].status, 'unsubscribed');
});

Deno.test('a send failure turns the bot off instead of retrying forever', async () => {
  const mem = memoryStore({ prospects: [{ business: 'A', email: 'a@example.com' }], settings: { mode: 'auto' } });
  const { d } = deps(mem);
  d.send = () => Promise.reject(new Error('535 Username and Password not accepted'));
  await tick(d);
  assertEquals(mem.messages[0].status, 'failed');
  assertEquals(mem.settings.active, false);
  assertMatch(mem.settings.last_error!, /535/);
});

Deno.test('reaching the lead goal turns the bot off', async () => {
  const mem = memoryStore({ prospects: [{ business: 'A', email: 'a@example.com', status: 'interested' }, { business: 'B', email: 'b@example.com' }], settings: { lead_goal: 1, mode: 'auto' } });
  const { d, sent } = deps(mem);
  await tick(d);
  assertEquals(mem.settings.active, false);
  assertEquals(sent.length, 0);
});

Deno.test('admin API requires the password and locks out guessing', async () => {
  const mem = memoryStore();
  const { d } = deps(mem);
  assertEquals((await adminCall(d, { action: 'login' }, 'wrong')).status, 401);
  for (let i = 0; i < 9; i++) await adminCall(d, { action: 'login' }, 'wrong');
  assertEquals((await adminCall(d, { action: 'login' })).status, 429);

  const tickRes = await handle(new Request('https://x.supabase.co/functions/v1/outreach/tick', { method: 'POST', headers: { 'x-tick-secret': 'nope' } }), d);
  assertEquals(tickRes.status, 401);
});

Deno.test('rejects templates with unknown placeholders and never sends unfilled ones', async () => {
  const mem = memoryStore({ prospects: [{ business: 'A', email: 'a@example.com' }], settings: { mode: 'auto' } });
  const { d, sent } = deps(mem);
  const res = await adminCall(d, { action: 'save_template', template: { step: 1, name: 'x', subject: 'Hi {{owner_name}}', body: 'b' } });
  assertEquals(res.status, 400);

  mem.messages.push({ id: 'm1', prospect_id: mem.prospects[0].id, template_id: null, step: 1, subject: 'Hi {{owner}}', body: 'x', status: 'approved', error: null, sent_at: null, message_id: null });
  await tick(d);
  assertEquals(sent.length, 0);
  assertEquals(mem.messages[0].status, 'failed');
});

Deno.test('imports find-leads output and cleans audit wording', async () => {
  const mem = memoryStore();
  const result = await importProspects(mem.store, [
    { name: 'Shop', site: 'http://shop.example', email: '', score: 6, found: ['note: redirects elsewhere', 'website refuses connections (appears to be down). Confirm the business is still operating and has no newer site before contacting.'] },
    { name: 'Shop', site: 'http://shop.example' },
    { business: 'Cafe', email: 'not-an-email', what_is_wrong: 'slow; no HTTPS' },
    { nope: true }
  ]);
  assertEquals(result, { added: 2, duplicates: 1, invalid: 1, withoutEmail: 2 });
  assertEquals(mem.prospects[0].status, 'no_email');
  assertEquals(cleanIssues(mem.prospects[0].issues), ['Website refuses connections (appears to be down)']);
  assertEquals(mem.prospects[1].issues, ['slow', 'no HTTPS']);
});
