import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import type { Message, MessageStatus, NewMessage, NewProspect, Prospect, ProspectStatus, Settings, Store, Template } from './handler.ts';

const SETTINGS_COLUMNS =
  'active, mode, daily_cap, followup_days, send_start_hour, send_end_hour, weekdays_only, timezone, min_gap_minutes, lead_goal, sender_name, physical_address, site_url, last_error';

function check<T>(res: { data: T; error: { message: string; code?: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data;
}

// Escapes characters that PostgREST's or() / ilike filters treat specially.
const filterValue = (s: string) => s.replace(/[,()*%\\]/g, ' ').trim();

export function supabaseStore(url: string, serviceKey: string): Store {
  const db: SupabaseClient = createClient(url, serviceKey, { auth: { persistSession: false } });
  const now = () => new Date().toISOString();

  return {
    async getSettings() {
      return check(await db.from('outreach_settings').select(SETTINGS_COLUMNS).eq('id', 1).single()) as Settings;
    },
    async updateSettings(patch) {
      return check(await db.from('outreach_settings').update({ ...patch, updated_at: now() }).eq('id', 1).select(SETTINGS_COLUMNS).single()) as Settings;
    },
    async listTemplates() {
      return check(await db.from('outreach_templates').select('id, step, name, subject, body, active').order('step').order('created_at')) as Template[];
    },
    async saveTemplate(t) {
      const row = { ...t, updated_at: now() };
      const q = t.id ? db.from('outreach_templates').update(row).eq('id', t.id) : db.from('outreach_templates').insert(row);
      return check(await q.select('id, step, name, subject, body, active').single()) as Template;
    },
    async deleteTemplate(id) {
      check(await db.from('outreach_templates').delete().eq('id', id));
    },
    async getProspect(id) {
      return check(await db.from('outreach_prospects').select('*').eq('id', id).maybeSingle()) as Prospect | null;
    },
    async prospectByToken(token) {
      return check(await db.from('outreach_prospects').select('*').eq('unsubscribe_token', token).maybeSingle()) as Prospect | null;
    },
    async updateProspect(id, patch) {
      check(await db.from('outreach_prospects').update({ ...patch, updated_at: now() }).eq('id', id));
    },
    async listProspects({ status, q, limit, offset }) {
      let query = db.from('outreach_prospects').select('*', { count: 'exact' });
      if (status) query = query.eq('status', status);
      const term = q ? filterValue(q) : '';
      if (term) query = query.or(`business.ilike.*${term}*,email.ilike.*${term}*,website.ilike.*${term}*`);
      const res = await query.order('score', { ascending: false }).order('created_at').range(offset, offset + limit - 1);
      return { rows: check(res) as Prospect[], total: res.count ?? 0 };
    },
    async countProspects(status: ProspectStatus) {
      const res = await db.from('outreach_prospects').select('id', { count: 'exact', head: true }).eq('status', status);
      check(res);
      return res.count ?? 0;
    },
    async newProspects(limit) {
      return check(await db.from('outreach_prospects').select('*').eq('status', 'new').not('email', 'is', null)
        .order('score', { ascending: false }).order('created_at').limit(limit)) as Prospect[];
    },
    async dueProspects(nowIso) {
      return check(await db.from('outreach_prospects').select('*').eq('status', 'contacted').lte('next_action_at', nowIso).limit(200)) as Prospect[];
    },
    async existingKeys(emailKeys, bizKeys) {
      const emails = new Set<string>();
      const biz = new Set<string>();
      for (let i = 0; i < emailKeys.length; i += 200) {
        (check(await db.from('outreach_prospects').select('email_key').in('email_key', emailKeys.slice(i, i + 200))) as { email_key: string }[])
          .forEach(r => emails.add(r.email_key));
      }
      for (let i = 0; i < bizKeys.length; i += 200) {
        (check(await db.from('outreach_prospects').select('biz_key').in('biz_key', bizKeys.slice(i, i + 200))) as { biz_key: string }[])
          .forEach(r => biz.add(r.biz_key));
      }
      return { emails, biz };
    },
    async insertProspects(rows: NewProspect[]) {
      let added = 0;
      for (let i = 0; i < rows.length; i += 500) {
        added += (check(await db.from('outreach_prospects').insert(rows.slice(i, i + 500)).select('id')) as unknown[]).length;
      }
      return added;
    },
    async suppressedAmong(emailKeys) {
      const out = new Set<string>();
      const keys = emailKeys.filter(Boolean);
      for (let i = 0; i < keys.length; i += 200) {
        (check(await db.from('outreach_suppressions').select('email_key').in('email_key', keys.slice(i, i + 200))) as { email_key: string }[])
          .forEach(r => out.add(r.email_key));
      }
      return out;
    },
    async suppress(emailKey, reason) {
      check(await db.from('outreach_suppressions').upsert({ email_key: emailKey, reason }, { onConflict: 'email_key', ignoreDuplicates: true }));
      // Every business sharing this address stops too.
      check(await db.from('outreach_prospects').update({ status: 'unsubscribed', next_action_at: null, updated_at: now() })
        .eq('email_key', emailKey).in('status', ['new', 'queued', 'contacted']));
    },
    async insertMessage(m: NewMessage) {
      const res = await db.from('outreach_messages').insert(m).select('*').single();
      if (res.error?.code === '23505') return null;
      return check(res) as Message;
    },
    async getMessage(id) {
      return check(await db.from('outreach_messages').select('*').eq('id', id).maybeSingle()) as Message | null;
    },
    async updateMessage(id, patch, onlyIf?: MessageStatus[]) {
      let q = db.from('outreach_messages').update(patch).eq('id', id);
      if (onlyIf) q = q.in('status', onlyIf);
      return check(await q.select('*').maybeSingle()) as Message | null;
    },
    async listMessages(statuses, limit) {
      return check(await db.from('outreach_messages').select('*').in('status', statuses).order('created_at').limit(limit)) as Message[];
    },
    async countMessages(statuses) {
      const res = await db.from('outreach_messages').select('id', { count: 'exact', head: true }).in('status', statuses);
      check(res);
      return res.count ?? 0;
    },
    async nextApproved() {
      return check(await db.from('outreach_messages').select('*').eq('status', 'approved').order('step', { ascending: false }).order('created_at').limit(1).maybeSingle()) as Message | null;
    },
    async cancelPending(prospectId) {
      check(await db.from('outreach_messages').update({ status: 'cancelled' }).eq('prospect_id', prospectId).in('status', ['draft', 'approved', 'failed']));
    },
    async approveAllDrafts() {
      return (check(await db.from('outreach_messages').update({ status: 'approved' }).eq('status', 'draft').select('id')) as unknown[]).length;
    },
    async sentToday(tz) {
      return check(await db.rpc('outreach_sent_today', { p_tz: tz })) as number;
    },
    async lastSentAt() {
      const row = check(await db.from('outreach_messages').select('sent_at').eq('status', 'sent').order('sent_at', { ascending: false }).limit(1).maybeSingle()) as { sent_at: string } | null;
      return row?.sent_at ?? null;
    },
    async stats(tz) {
      return check(await db.rpc('outreach_stats', { p_tz: tz }));
    },
    async authFailuresSince(iso) {
      const res = await db.from('outreach_auth_failures').select('id', { count: 'exact', head: true }).gte('at', iso);
      check(res);
      return res.count ?? 0;
    },
    async addAuthFailure() {
      check(await db.from('outreach_auth_failures').insert({}));
    }
  };
}
