# Mail setup (reading feed + email in Needs you)

Your own Google Apps Script reads your Gmail every 30 minutes and sends new emails to your Supabase project.
Sabr pulls them, the AI summarises each reading post once and picks out the few inbox emails that need you.
About 30 minutes, once. You type every key yourself; nothing here needs a Google Cloud project.

## 1. Supabase: the table

SQL Editor → paste and run `supabase/migrations/0004_mail.sql`.

## 2. Supabase: the ingest function

1. Make a long random secret on your Mac and keep it for step 3:
   `openssl rand -hex 32`
2. Edge Functions → Secrets → add:
   - `MAIL_INGEST_SECRET` = that secret
   - `MAIL_OWNER_ID` = your user id (Authentication → Users → your row → User UID)
3. Deploy `supabase/functions/mail-ingest/index.ts` as a function named `mail-ingest`, with JWT verification off
   (the script has no Supabase login; the secret protects it):
   - CLI: `supabase functions deploy mail-ingest --no-verify-jwt`
   - or Dashboard: Deploy a new function → name `mail-ingest` → paste the file → in its settings turn off "Enforce JWT verification".
4. Its URL is `https://<your-project>.supabase.co/functions/v1/mail-ingest`.

Gotchas from the first setup (27 Dec 2026):
- The Dashboard names a new function `smooth-service`-style unless you type the name first; the name can't change later.
  Any name works: use that function's URL as `INGEST_URL`. (Sabr's own function is live as `smooth-service`.)
- "Deploy updates" opens a confirm pop-up; the code isn't live until you confirm it.
- Check with `curl -X POST <url> -d '{}'`: `not_configured` = a secret is missing, `bad_secret` = the keys differ
  (compare the SHA256 digest on the Secrets page), `UNAUTHORIZED_NO_AUTH_HEADER` = JWT verification is still on.
- Every `openssl rand` run makes a different key. Make one, and paste that same one in both places.

## 3. Google: the script

1. Open https://script.google.com while signed in to your Gmail → New project → name it "Sabr Mail".
2. Replace the editor's contents with `docs/mail/sabr-mail.gs` → Save.
3. Project Settings (gear) → Script properties → add:
   - `INGEST_URL` = the function URL from step 2.4
   - `INGEST_SECRET` = the secret from step 2.1
4. Back in the editor, choose `run` → Run. Google asks for permission: Review permissions → your account →
   "Google hasn't verified this app" → Advanced → Go to Sabr Mail (unsafe) → Allow. (It's your own script.)
5. The log should say `Sent N emails to Sabr.` (the first run looks back 3 days).
6. Choose `installTrigger` → Run, once. From now on it runs every 30 minutes.

### Older reading list (once)

After updating the script: choose `startBackfill` → Run, once. It sends every older "Reading Feed" email in batches every
10 minutes and removes its own timer when it's done (about an hour for ~3,800 emails). Watch it in Executions.
Substack posts go without their text (the app reads the post's public page when it needs it), so Supabase stays small.

## 4. Sabr

No new build is needed: it's all JavaScript. Open Home; after the first sync a "Today's reading" card appears
(Home → card, or the Mail screen) and email items show in Needs you under "From email".
Pull down on the Mail screen to check for new mail right away.

## What it reads and sends

- Reading list (label "Reading Feed"): sender, subject, link to the post, and the plain text (up to 15,000 characters).
- Inbox, except Promotions and Social: sender, subject and the first 300 characters. No full bodies.
- It never sends, labels, archives or deletes mail. Full texts are cleared from Supabase after 21 days.

## Turning it off

script.google.com → Sabr Mail → Triggers (clock icon) → delete the trigger. Optionally drop the `mail_items` table.

## Cost

Summaries and sorting use your fast AI model through the existing `ai` function: roughly $0.10 a month at ~7 reading
emails a day. It counts toward your monthly AI cap like everything else (features `mail_summary`, `mail_triage`).
