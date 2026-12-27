// Sabr Mail ingest (Supabase Edge Function, Deno).
//
// The user's own Google Apps Script (scripts/sabr-mail.gs) POSTs new emails here every 30 minutes:
// reading-list posts (with trimmed plain text) and inbox headers (sender, subject, snippet).
// This function checks a shared secret and stores them in public.mail_items for the owner.
// The app pulls them, summarises / triages them once through the `ai` function, and keeps the result.
//
// Secrets (Dashboard -> Edge Functions -> Secrets):
//   MAIL_INGEST_SECRET  long random string, also pasted into the Apps Script's properties
//   MAIL_OWNER_ID       your Supabase user id (Authentication -> Users)
// Deploy with JWT verification OFF (the script has no Supabase session):
//   supabase functions deploy mail-ingest --no-verify-jwt
//   (Dashboard: the function's settings -> turn off "Enforce JWT verification")

import { createClient } from 'npm:@supabase/supabase-js@2.119.0';

type Item = {
  msgId: string;
  threadId: string;
  kind: 'read' | 'inbox';
  fromName?: string | null;
  fromAddr?: string | null;
  subject?: string | null;
  sentAt: string;
  snippet?: string | null;
  body?: string | null;
  postUrl?: string | null;
};

const MAX_ITEMS = 200;
const MAX_BODY = 20_000;
const ID = /^[0-9a-f]{6,32}$/i;

/** Compares without leaking where the strings differ. */
function sameSecret(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

const clip = (s: unknown, n: number): string | null => (typeof s === 'string' && s.trim() ? s.slice(0, n) : null);

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

Deno.serve(async (request: Request) => {
  if (request.method !== 'POST') return json(405, { error: 'method_not_allowed' });
  const secret = Deno.env.get('MAIL_INGEST_SECRET');
  const owner = Deno.env.get('MAIL_OWNER_ID');
  if (!secret || !owner) return json(500, { error: 'not_configured' });
  if (!sameSecret(request.headers.get('x-ingest-secret') ?? '', secret)) return json(401, { error: 'bad_secret' });

  let payload: { items?: Item[] };
  try {
    payload = await request.json();
  } catch {
    return json(400, { error: 'bad_json' });
  }
  const items = Array.isArray(payload.items) ? payload.items.slice(0, MAX_ITEMS) : [];

  const rows = items
    .filter((i) => i && ID.test(i.msgId) && ID.test(i.threadId) && (i.kind === 'read' || i.kind === 'inbox') && !isNaN(Date.parse(i.sentAt)))
    .map((i) => ({
      user_id: owner,
      msg_id: i.msgId,
      thread_id: i.threadId,
      kind: i.kind,
      from_name: clip(i.fromName, 200),
      from_addr: clip(i.fromAddr, 320),
      subject: clip(i.subject, 500),
      sent_at: new Date(i.sentAt).toISOString(),
      snippet: clip(i.snippet, 400),
      body: i.kind === 'read' ? clip(i.body, MAX_BODY) : null,
      post_url: i.kind === 'read' && typeof i.postUrl === 'string' && /^https:\/\//.test(i.postUrl) ? i.postUrl.slice(0, 1000) : null,
    }));

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  if (rows.length) {
    // Already stored: keep the first copy (the script overlaps its windows on purpose).
    const { error } = await admin.from('mail_items').upsert(rows, { onConflict: 'user_id,msg_id', ignoreDuplicates: true });
    if (error) return json(500, { error: 'store_failed', message: error.message });
  }

  // Housekeeping: full texts are only needed until the app has summarised them.
  const cutoff = new Date(Date.now() - 21 * 86_400_000).toISOString();
  await admin.from('mail_items').update({ body: null }).eq('user_id', owner).lt('created_at', cutoff).not('body', 'is', null);

  return json(200, { stored: rows.length, skipped: items.length - rows.length });
});
