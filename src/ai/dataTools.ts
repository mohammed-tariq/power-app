import * as Crypto from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';

import { SYNC_TABLES } from '../sync/syncTables';
import { getAiPrefs, type AiPrivacy } from './settings';
import type { AiTool } from './tools';

/**
 * The assistant's reach into everything Sabr keeps: see the tables, read any of them with SQL,
 * and change any row (one card to confirm, undoable). The specific tools come first; these cover
 * whatever they don't (Journey ladders, routines, weight, notes, challenges…). Private areas stay
 * hidden when they're switched off in AI settings.
 */

type Input = Record<string, unknown>;
type Row = Record<string, unknown>;

const AREA: Record<string, keyof AiPrivacy> = {
  expenses: 'money',
  expense_category_targets: 'money',
  subscriptions: 'money',
  purchase_goals: 'money',
  purchase_contributions: 'money',
  debts: 'money',
  debt_payments: 'money',
  assets: 'money',
  spiritual_routines: 'deen',
  spiritual_daily_progress: 'deen',
  fard_prayer_log: 'deen',
  tahajjud_month: 'deen',
  tahajjud_slot: 'deen',
  hadith_bookmarks: 'deen',
  duas: 'deen',
  note_nodes: 'notes',
  note_blocks: 'notes',
  library_items: 'library',
  flashcards: 'library',
  courses: 'library',
  course_modules: 'library',
  explore_items: 'library',
};

/** What each table is for, so the model picks the right one. */
const ABOUT: Record<string, string> = {
  tasks: 'to-dos (due_date, recurrence, completed)',
  goals: 'life goals',
  habits: 'habits; habit_logs = each day done; habit_relapses = slips',
  quit_profiles: 'quitting (smoking): limits; quit_events = each cigarette or urge',
  trackers: 'custom trackers; tracker_logs = values',
  expenses: 'every payment (amount = what counts for the user; notes hold split/refund info)',
  subscriptions: 'recurring bills',
  note_nodes: 'notes and folders; note_blocks = note content',
  fitness_profile: 'height, goal weight; weight_entries = weigh-ins',
  spiritual_routines: 'Deen routines (dhikr, Quran); spiritual_daily_progress = per day',
  fard_prayer_log: 'the five prayers per day (status: on time, late, missed, qadha)',
  routines: 'daily routines; routine_logs = done days',
  daily_reflections: 'evening reflection per day',
  purchase_goals: 'things to save for; purchase_contributions = money put aside',
  debts: 'loans and money owed (kind loan|i_owe|owed_to_me); debt_payments = payments',
  library_items: 'books, videos, articles',
  courses: 'courses; course_modules = their parts',
  journey_areas: 'Journey areas (camp = current level 1-15, camp_started)',
  journey_items: 'Journey ladder rows (area, level, kind line|rhythm|milestone, text, hard, need_json targets, done_at)',
  journey_nights: 'nightly check-ins per area and day (status full|hard|missed)',
  journey_weeks: 'weekly areas per week (Monday): taps, target_taps JSON per target key',
  journey_edits: 'history of ladder edits',
  challenges: 'monthly challenges; challenge_days = per day',
  keep_in_touch: 'people to call/visit; keep_in_touch_logs = each contact',
  health_days: 'one row a day from the Fitbit: steps, kcal, sleep_start/end, sleep_min, rest_hr, hrv, spo2, breath, weight, workouts_json',
  experts: 'saved expert chats',
  coach_meals: 'meals logged for the coach (day, slot breakfast|lunch|dinner|snack, title, kcal, protein, carbs, fat)',
  coach_notes: "the coach's notes: kind today|week, key = day or week Monday, data_json",
  assets: 'what the user owns (cash, gold, savings)',
};

const PK = new Map(SYNC_TABLES.map((t) => [t.name, t.pk]));

function allowed(privacy: AiPrivacy): Set<string> {
  return new Set(SYNC_TABLES.map((t) => t.name).filter((n) => privacy[AREA[n] ?? 'plan']));
}

async function columns(db: SQLiteDatabase, table: string): Promise<string[]> {
  const rows = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(${table})`);
  return rows.map((r) => r.name);
}

const BLOCKED = /\b(insert|update|delete|drop|alter|create|replace|attach|detach|pragma|vacuum|reindex|analyze)\b/i;

function checkSelect(sql: string, tables: Set<string>): string | null {
  const q = sql.trim().replace(/;\s*$/, '');
  if (!/^(select|with)\b/i.test(q)) return 'Only SELECT queries can be run.';
  if (q.includes(';')) return 'One query at a time.';
  if (BLOCKED.test(q)) return 'Only reading is allowed here; use change_data to change things.';
  const used = [...q.matchAll(/\b(?:from|join)\s+([a-z_][a-z0-9_]*)/gi)].map((m) => m[1]!.toLowerCase());
  const ctes = new Set([...q.matchAll(/\b([a-z_][a-z0-9_]*)\s+as\s*\(/gi)].map((m) => m[1]!.toLowerCase()));
  const bad = used.filter((t) => !tables.has(t) && !ctes.has(t));
  return bad.length ? `Not available: ${[...new Set(bad)].join(', ')} (unknown, or private in AI settings).` : null;
}

const short = (v: unknown) => {
  const s = typeof v === 'string' ? v : JSON.stringify(v);
  return s.length > 80 ? s.slice(0, 77) + '…' : s;
};

function keysOf(input: Input): Row[] {
  if (Array.isArray(input.keys)) return (input.keys as unknown[]).filter((k): k is Row => !!k && typeof k === 'object').slice(0, 50);
  return input.key && typeof input.key === 'object' ? [input.key as Row] : [];
}

function where(pk: string[]): string {
  return pk.map((c) => `${c} = ?`).join(' AND ');
}

export const DATA_TOOLS: AiTool[] = [
  {
    kind: 'read',
    area: 'general',
    spec: {
      name: 'describe_data',
      description:
        "Every table Sabr keeps, with its columns, primary key and what it's for. Call before query_data or change_data when you need a table the specific tools don't cover.",
      inputSchema: { type: 'object', properties: { table: { type: 'string', description: 'Optional: just this table' } } },
    },
    run: async (db, input) => {
      const ok = allowed((await getAiPrefs()).privacy);
      const only = typeof input.table === 'string' ? input.table : null;
      const out: Record<string, unknown>[] = [];
      for (const t of SYNC_TABLES) {
        if (!ok.has(t.name) || (only && t.name !== only)) continue;
        out.push({ table: t.name, key: t.pk, about: ABOUT[t.name], columns: (await columns(db, t.name)).join(', ') });
      }
      return out;
    },
  },
  {
    kind: 'read',
    area: 'general',
    spec: {
      name: 'query_data',
      description:
        'Run one read-only SQLite SELECT over the app\'s data (see describe_data). Dates are yyyy-MM-dd text or epoch milliseconds (…_at columns). At most 200 rows come back.',
      inputSchema: { type: 'object', properties: { sql: { type: 'string', description: 'A single SELECT (or WITH … SELECT)' } }, required: ['sql'] },
    },
    run: async (db, input) => {
      const sql = String(input.sql ?? '');
      const err = checkSelect(sql, allowed((await getAiPrefs()).privacy));
      if (err) return { error: err };
      try {
        const rows = await db.getAllAsync<Row>(`SELECT * FROM (${sql.trim().replace(/;\s*$/, '')}) LIMIT 200`);
        const text = JSON.stringify(rows);
        return text.length > 24000 ? { rows: JSON.parse(JSON.stringify(rows.slice(0, Math.max(1, Math.floor((rows.length * 24000) / text.length))))), truncated: true } : { rows };
      } catch (e) {
        return { error: e instanceof Error ? e.message : String(e) };
      }
    },
  },
  {
    kind: 'write',
    area: 'general',
    spec: {
      name: 'change_data',
      description:
        'Add, change or delete rows in any table (see describe_data) when no specific tool fits: Journey ladder rows, week taps, routines, weight, notes, challenges, settings rows… Update/delete name rows by their full primary key (key, or keys for up to 50). Insert gets an id and timestamps filled in when missing. The user confirms one card, and can undo it.',
      inputSchema: {
        type: 'object',
        properties: {
          table: { type: 'string' },
          action: { type: 'string', enum: ['insert', 'update', 'delete'] },
          key: { type: 'object', description: 'Primary key of the row, e.g. {"id": "…"} or {"area": "body", "week": "2026-12-21"}' },
          keys: { type: 'array', items: { type: 'object' }, description: 'Several rows at once (same values applied to each)' },
          values: { type: 'object', description: 'Columns to set (insert/update)' },
          summary: { type: 'string', description: 'One plain line for the card: what this does, e.g. "Move the gym milestone to Level 4"' },
        },
        required: ['table', 'action', 'summary'],
      },
    },
    preview: (input) => {
      const vals = input.values && typeof input.values === 'object' ? Object.entries(input.values as Row) : [];
      const n = keysOf(input).length;
      return {
        title: String(input.summary ?? `${input.action} in ${input.table}`),
        lines: [
          `${String(input.action)} · ${String(input.table)}${n > 1 ? ` · ${n} rows` : ''}`,
          ...vals.slice(0, 6).map(([k, v]) => `${k}: ${short(v)}`),
          ...(vals.length > 6 ? [`+${vals.length - 6} more`] : []),
        ],
      };
    },
    run: async (db, input) => {
      const table = String(input.table ?? '');
      const action = String(input.action ?? '');
      const pk = PK.get(table);
      if (!pk || !allowed((await getAiPrefs()).privacy).has(table)) throw new Error(`Unknown or private table: ${table}`);
      const cols = await columns(db, table);
      const values = Object.fromEntries(Object.entries((input.values as Row) ?? {}).filter(([k]) => cols.includes(k)));
      const now = Date.now();
      const label = String(input.summary ?? `${action} in ${table}`);

      if (action === 'insert') {
        const row: Row = { ...values };
        if (pk.length === 1 && pk[0] === 'id' && !row.id) row.id = Crypto.randomUUID();
        if (cols.includes('created_at') && row.created_at == null) row.created_at = now;
        if (cols.includes('updated_at')) row.updated_at = now;
        const missing = pk.filter((c) => row[c] == null);
        if (missing.length) throw new Error(`Missing key: ${missing.join(', ')}`);
        const names = Object.keys(row);
        await db.runAsync(`INSERT INTO ${table} (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`, names.map((c) => row[c] as never));
        const key = pk.map((c) => row[c]);
        return {
          message: `${label} · done`,
          undo: async () => {
            await db.runAsync(`DELETE FROM ${table} WHERE ${where(pk)}`, key as never[]);
          },
        };
      }

      const keys = keysOf(input);
      if (!keys.length) throw new Error('Name the row by its primary key (key or keys).');
      const before: Row[] = [];
      for (const k of keys) {
        const missing = pk.filter((c) => k[c] == null);
        if (missing.length) throw new Error(`Key needs: ${pk.join(', ')}`);
        const row = await db.getFirstAsync<Row>(`SELECT * FROM ${table} WHERE ${where(pk)}`, pk.map((c) => k[c]) as never[]);
        if (!row) throw new Error(`No row in ${table} with ${JSON.stringify(k)}`);
        before.push(row);
      }

      if (action === 'update') {
        const set: Row = { ...values };
        for (const c of pk) delete set[c];
        if (cols.includes('updated_at')) set.updated_at = now;
        const names = Object.keys(set);
        if (!names.length) throw new Error('Nothing to change: give values.');
        for (const row of before) {
          await db.runAsync(
            `UPDATE ${table} SET ${names.map((c) => `${c} = ?`).join(', ')} WHERE ${where(pk)}`,
            [...names.map((c) => set[c]), ...pk.map((c) => row[c])] as never[],
          );
        }
      } else if (action === 'delete') {
        for (const row of before) await db.runAsync(`DELETE FROM ${table} WHERE ${where(pk)}`, pk.map((c) => row[c]) as never[]);
      } else {
        throw new Error('action must be insert, update or delete');
      }

      return {
        message: `${label} · done`,
        undo: async () => {
          // Put each row back as it was: UPDATE for changed rows (REPLACE would cascade-delete children), INSERT for deleted ones.
          for (const row of before) {
            const names = Object.keys(row).filter((c) => !pk.includes(c));
            const back: Row = { ...row, ...(cols.includes('updated_at') ? { updated_at: Date.now() } : {}) };
            if (action === 'update') {
              await db.runAsync(
                `UPDATE ${table} SET ${names.map((c) => `${c} = ?`).join(', ')} WHERE ${where(pk)}`,
                [...names.map((c) => back[c]), ...pk.map((c) => row[c])] as never[],
              );
            } else {
              const all = Object.keys(back);
              await db.runAsync(`INSERT INTO ${table} (${all.join(', ')}) VALUES (${all.map(() => '?').join(', ')})`, all.map((c) => back[c]) as never[]);
            }
          }
        },
      };
    },
  },
];
