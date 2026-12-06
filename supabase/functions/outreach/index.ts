import { SMTPClient } from 'https://deno.land/x/denomailer@1.6.0/mod.ts';
import { handle, type OutgoingMail } from './handler.ts';
import { supabaseStore } from './store.ts';

const env = Deno.env.toObject();
const store = supabaseStore(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY);

// Sends through Gmail over SMTP (port 465; Supabase blocks 25 and 587). SMTP_PASSWORD must be a
// Google App Password, not the normal account password.
async function send(mail: OutgoingMail): Promise<void> {
  const client = new SMTPClient({
    connection: {
      hostname: env.SMTP_HOST || 'smtp.gmail.com',
      port: Number(env.SMTP_PORT || 465),
      tls: true,
      auth: { username: env.SMTP_USER, password: env.SMTP_PASSWORD }
    }
  });
  try {
    // denomailer misspells the In-Reply-To header, so the threading headers are set directly.
    const headers: Record<string, string> = {
      'Message-ID': mail.messageId,
      'List-Unsubscribe': '<' + mail.unsubscribeUrl + '>',
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click'
    };
    if (mail.inReplyTo) {
      headers['In-Reply-To'] = mail.inReplyTo;
      headers['References'] = mail.inReplyTo;
    }
    await client.send({
      from: `${mail.fromName.replace(/[<>"\r\n]/g, '')} <${env.SMTP_USER}>`,
      to: mail.to,
      subject: mail.subject.replace(/[\r\n]+/g, ' '),
      content: mail.text,
      headers
    });
  } finally {
    await client.close();
  }
}

Deno.serve(req => handle(req, { store, send, env }));
