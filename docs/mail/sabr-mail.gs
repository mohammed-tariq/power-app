/**
 * Sabr Mail: sends new emails from your own Gmail to your Sabr Supabase project.
 *
 * Runs in YOUR Google account (script.google.com), every 30 minutes on a timer.
 * It only reads mail. It never sends, labels, archives or deletes anything.
 *
 *   Reading list: label "Reading Feed"  -> sender, subject, link, and the plain text (trimmed)
 *   Inbox:        not Promotions/Social -> sender, subject and the first ~300 characters only
 *
 * Setup (once): see docs/mail/SETUP.md. In short:
 *   Project Settings -> Script properties:
 *     INGEST_URL     https://<project>.supabase.co/functions/v1/mail-ingest
 *     INGEST_SECRET  the same value as MAIL_INGEST_SECRET in Supabase
 *   Run `run` once by hand (approve the permissions), then run `installTrigger` once.
 *
 * Older reading list (once): run `startBackfill`. It sends every older "Reading Feed" email in batches,
 * every 10 minutes, and removes its own timer when it's done (a few runs for a few thousand emails).
 * Substack posts are sent without their text (the app reads it from the post's public page when needed),
 * so this stays small.
 */

var READING_QUERY = 'label:"Reading Feed"';
var INBOX_QUERY = 'in:inbox -category:promotions -category:social';
var FIRST_RUN_DAYS = 3;   // how far back the very first run looks
var OVERLAP_SEC = 3600;   // each run re-reads the last hour; the server ignores duplicates
var MAX_THREADS = 100;    // per query per run
var BODY_CHARS = 15000;
var SNIPPET_CHARS = 300;
var CHUNK = 25;           // items per request
var BACKFILL_THREADS = 50;          // per search page
var BACKFILL_MS = 4.5 * 60 * 1000;  // stop well inside Apps Script's 6-minute limit
var BACKFILL_BODY_CHARS = 8000;

function run() {
  var props = PropertiesService.getScriptProperties();
  var url = props.getProperty('INGEST_URL');
  var secret = props.getProperty('INGEST_SECRET');
  if (!url || !secret) throw new Error('Set INGEST_URL and INGEST_SECRET in Script properties first.');

  var startedAt = Date.now();
  var last = Number(props.getProperty('LAST_RUN') || 0);
  var since = last ? Math.floor(last / 1000) - OVERLAP_SEC : Math.floor(startedAt / 1000) - FIRST_RUN_DAYS * 86400;
  var me = (Session.getEffectiveUser().getEmail() || '').toLowerCase();

  var items = []
    .concat(collect_(READING_QUERY + ' after:' + since, 'read', since, me))
    .concat(collect_(INBOX_QUERY + ' after:' + since, 'inbox', since, me));

  // On failure this throws, leaving LAST_RUN alone so the next run tries this window again.
  send_(url, secret, items);
  props.setProperty('LAST_RUN', String(startedAt));
  console.log('Sent ' + items.length + ' emails to Sabr.');
}

/**
 * Sends items in chunks; throws if Sabr refuses one. With skipBad (the backfill), a refused chunk is sent one
 * email at a time and only the emails Sabr can't store are skipped, so one odd email can't stall the rest.
 * Returns how many were skipped.
 */
function send_(url, secret, items, skipBad) {
  var skipped = 0;
  for (var i = 0; i < items.length; i += CHUNK) {
    var chunk = items.slice(i, i + CHUNK);
    var res = post_(url, secret, chunk);
    if (res.getResponseCode() === 200) continue;
    if (!skipBad) throw new Error('Sabr ingest failed (' + res.getResponseCode() + '): ' + res.getContentText().slice(0, 300));
    for (var k = 0; k < chunk.length; k++) {
      var one = post_(url, secret, [chunk[k]]);
      if (one.getResponseCode() === 200) continue;
      if (one.getResponseCode() !== 500) throw new Error('Sabr ingest failed (' + one.getResponseCode() + '): ' + one.getContentText().slice(0, 300));
      skipped++;
      console.warn('Skipped an email Sabr could not store: ' + chunk[k].subject.slice(0, 80));
    }
  }
  return skipped;
}

function post_(url, secret, items) {
  return UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    headers: { 'x-ingest-secret': secret },
    payload: JSON.stringify({ items: items }),
    muteHttpExceptions: true,
  });
}

/** Once: send the whole older reading list, in batches, on its own 10-minute timer. */
function startBackfill() {
  var props = PropertiesService.getScriptProperties();
  var last = Number(props.getProperty('LAST_RUN') || Date.now());
  // Everything before the first normal run (that run sent the 3 days before it).
  props.setProperty('BACKFILL_BEFORE', String(Math.floor(last / 1000) - FIRST_RUN_DAYS * 86400 + 3600));
  props.setProperty('BACKFILL_START', '0');
  props.deleteProperty('BACKFILL_DONE');
  stopBackfill_();
  ScriptApp.newTrigger('backfill').timeBased().everyMinutes(10).create();
  backfill();
}

/** One batch run of the older reading list. Picks up where the last run stopped. */
function backfill() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  try {
    var props = PropertiesService.getScriptProperties();
    if (props.getProperty('BACKFILL_DONE')) return stopBackfill_();
    var url = props.getProperty('INGEST_URL');
    var secret = props.getProperty('INGEST_SECRET');
    var before = props.getProperty('BACKFILL_BEFORE');
    var start = Number(props.getProperty('BACKFILL_START') || 0);
    var me = (Session.getEffectiveUser().getEmail() || '').toLowerCase();
    var t0 = Date.now();
    var sent = 0;
    var skipped = 0;
    while (Date.now() - t0 < BACKFILL_MS) {
      var threads = GmailApp.search(READING_QUERY + ' before:' + before, start, BACKFILL_THREADS);
      if (!threads.length) {
        props.setProperty('BACKFILL_DONE', '1');
        stopBackfill_();
        break;
      }
      var items = [];
      for (var t = 0; t < threads.length; t++) {
        var messages = threads[t].getMessages();
        for (var m = 0; m < messages.length; m++) {
          var item = item_(messages[m], threads[t], 'read', me, true);
          if (item) items.push(item);
        }
      }
      var bad = send_(url, secret, items, true);
      skipped += bad;
      sent += items.length - bad;
      start += threads.length;
      props.setProperty('BACKFILL_START', String(start));
    }
    console.log('Backfill: sent ' + sent + ' this run (' + skipped + ' skipped), ' + start + ' threads so far' + (props.getProperty('BACKFILL_DONE') ? ', done.' : '.'));
  } finally {
    lock.releaseLock();
  }
}

function stopBackfill_() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'backfill') ScriptApp.deleteTrigger(t);
  });
}

/** One-time: run `run` every 30 minutes. */
function installTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'run') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('run').timeBased().everyMinutes(30).create();
}

function collect_(query, kind, since, me) {
  var out = [];
  var threads = GmailApp.search(query, 0, MAX_THREADS);
  for (var t = 0; t < threads.length; t++) {
    var messages = threads[t].getMessages();
    for (var m = 0; m < messages.length; m++) {
      if (messages[m].getDate().getTime() / 1000 < since) continue;
      var item = item_(messages[m], threads[t], kind, me, false);
      if (item) out.push(item);
    }
  }
  return out;
}

/** One email as Sabr stores it, or null to skip (your own replies, trash). */
function item_(msg, thread, kind, me, backfill) {
  var from = parseFrom_(msg.getFrom());
  if (from.addr && from.addr.toLowerCase() === me) return null;
  if (msg.isInTrash()) return null;
  var raw = msg.getPlainBody() || '';
  var plain = clean_(raw);
  var substack = /@substack\.com$/i.test(from.addr || '');
  var body = null;
  if (kind === 'read') body = backfill ? (substack ? null : plain.slice(0, BACKFILL_BODY_CHARS)) : plain.slice(0, BODY_CHARS);
  return {
    msgId: msg.getId(),
    threadId: thread.getId(),
    kind: kind,
    fromName: safe_(from.name),
    fromAddr: safe_(from.addr),
    subject: safe_(msg.getSubject() || ''),
    sentAt: msg.getDate().toISOString(),
    snippet: safe_(plain.slice(0, SNIPPET_CHARS)),
    body: body == null ? null : safe_(body),
    postUrl: kind === 'read' ? postUrl_(raw) : null,
  };
}

/** Characters the database refuses: the null character, and half an emoji (left when text is cut mid-emoji). */
function safe_(s) {
  return String(s == null ? '' : s)
    .replace(/\u0000/g, '')
    .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '');
}

function parseFrom_(raw) {
  var m = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(raw || '');
  if (m) return { name: m[1].trim() || m[2].trim(), addr: m[2].trim() };
  return { name: (raw || '').trim(), addr: (raw || '').trim() };
}

/** Substack and most newsletters say where the post lives on the web near the top. */
function postUrl_(plain) {
  var m = /View this post on the web at (https:\/\/\S+)/i.exec(plain) || /READ ONLINE[\s\S]{0,120}?\(\s*(https:\/\/\S+)\s*\)/i.exec(plain);
  return m ? m[1].replace(/[)\].,]+$/, '') : null;
}

/** Drops tracking links and invisible padding so the text is short and readable. */
function clean_(s) {
  return s
    .replace(/[͏​-‏⁠﻿­]/g, '')
    .replace(/\(\s*https?:\/\/[^)\s]+\s*\)/g, '')
    .replace(/https?:\/\/\S{60,}/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}
