import AsyncStorage from '@react-native-async-storage/async-storage';
import type { SQLiteDatabase } from 'expo-sqlite';

import { supabase } from '../services/supabase';
import { SYNC_TABLES, enqueueAllRows, pkSeparator, tableColumns } from './syncTables';
import { KEY_CURRENCY, KEY_INR_PER_AED, loadMoneyDisplay } from '../utils/moneyDisplay';

/**
 * Two-way sync between the phone's SQLite and Supabase `sync_rows`.
 * push: drain sync_outbox (latest change per row wins). pull: rows changed on the server since
 * our cursor, applied without re-queuing. First sign-in on a device merges both sides.
 * App settings in AsyncStorage ride along as tbl = 'kv'.
 */

const PAGE = 500;
const KV_SNAPSHOT_KEY = '@power_app_sync_kv_snapshot';
/**
 * Bump when a build adds synced tables or columns. An older build skips rows it doesn't know
 * while its cursor moves past them, so the first sync on a newer build pulls everything once more.
 */
const SYNC_SCHEMA = 9;
const SYNC_SCHEMA_KEY = '@power_app_sync_schema';

/** Settings worth carrying to a new phone (daily counters like dhikr are left out). */
const KV_KEYS = [
  '@power_app_coach_profile',
  '@power_app_display_name',
  '@power_app_prayer_coords',
  '@power_app_prayer_offsets',
  '@power_app_khatm_juz',
  '@power_app_bedtime',
  '@power_app_dhikr_list',
  '@power_app_zakat_inputs',
  '@power_app_hadith_progress',
  '@power_app_streak_shield',
  '@power_app_week_focus',
  '@power_app_quit_celebrated',
  '@power_app_journey_start',
  '@power_money_display_currency',
  '@power_money_inr_per_aed',
  '@power_app_ai_prefs',
  '@power_app_ai_prompts',
  '@power_app_about_me',
  '@power_app_reminders',
  '@power_app_savings_monthly',
  '@power_app_income',
  '@power_app_shared_cards',
  '@power_app_subs_ignored',
  '@power_app_fixed_costs',
  '@power_app_networth_history',
  '@power_app_quick_tiles',
  '@power_app_qadha',
  '@power_app_own_transfers',
  '@power_app_store_categories',
  '@power_app_payments_deleted',
  '@power_app_refunds_done',
];

type CloudRow = {
  tbl: string;
  pk: string;
  data: Record<string, unknown> | null;
  deleted: boolean;
  client_changed_at: number | null;
  updated_at?: string;
};

type SyncState = { last_pull: string | null; user_id: string | null; bootstrapped: number };

export type SyncResult = { pushed: number; pulled: number };

const tableOrder = new Map(SYNC_TABLES.map((t, i) => [t.name, i]));

async function getState(db: SQLiteDatabase): Promise<SyncState> {
  return (await db.getFirstAsync<SyncState>('SELECT last_pull, user_id, bootstrapped FROM sync_state WHERE id = 1')) ?? {
    last_pull: null,
    user_id: null,
    bootstrapped: 0,
  };
}

export async function pendingChanges(db: SQLiteDatabase): Promise<number> {
  return (await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM sync_outbox'))?.n ?? 0;
}

async function push(db: SQLiteDatabase, userId: string): Promise<number> {
  if (!supabase) return 0;
  let total = 0;
  for (;;) {
    const batch = await db.getAllAsync<{ seq: number; tbl: string; pk: string; data: string | null; deleted: number; changed_at: number }>(
      'SELECT * FROM sync_outbox ORDER BY seq LIMIT ?',
      [PAGE],
    );
    if (!batch.length) return total;
    const latest = new Map<string, CloudRow & { user_id: string }>();
    for (const r of batch) {
      latest.set(`${r.tbl}\u0000${r.pk}`, {
        user_id: userId,
        tbl: r.tbl,
        pk: r.pk,
        data: r.data ? (JSON.parse(r.data) as Record<string, unknown>) : null,
        deleted: r.deleted === 1,
        client_changed_at: r.changed_at,
      });
    }
    const { error } = await supabase.from('sync_rows').upsert([...latest.values()], { onConflict: 'user_id,tbl,pk' });
    if (error) throw new Error(error.message);
    await db.runAsync('DELETE FROM sync_outbox WHERE seq <= ?', [batch[batch.length - 1]!.seq]);
    total += latest.size;
  }
}

async function applyRows(db: SQLiteDatabase, rows: CloudRow[]): Promise<number> {
  const sorted = [...rows].sort((a, b) => (tableOrder.get(a.tbl) ?? 99) - (tableOrder.get(b.tbl) ?? 99));
  const pending = new Set(
    (await db.getAllAsync<{ tbl: string; pk: string }>('SELECT DISTINCT tbl, pk FROM sync_outbox')).map((r) => `${r.tbl}\u0000${r.pk}`),
  );
  const columns = new Map<string, string[]>();
  let applied = 0;

  // Rows can arrive child-before-parent across pages; foreign keys are re-enabled afterwards.
  await db.execAsync('PRAGMA foreign_keys = OFF;');
  try {
    await db.withTransactionAsync(async () => {
      await db.runAsync('UPDATE sync_state SET applying = 1 WHERE id = 1');
      for (const r of sorted) {
        const spec = SYNC_TABLES.find((t) => t.name === r.tbl);
        // A local change not yet pushed is newer than what the server had: keep it.
        if (!spec || pending.has(`${r.tbl}\u0000${r.pk}`)) continue;
        if (!columns.has(r.tbl)) columns.set(r.tbl, await tableColumns(db, r.tbl));
        const local = columns.get(r.tbl)!;
        const keyVals = r.pk.split(pkSeparator);
        try {
          if (r.deleted || !r.data) {
            await db.runAsync(`DELETE FROM ${r.tbl} WHERE ${spec.pk.map((c) => `${c} = ?`).join(' AND ')}`, keyVals);
          } else {
            const cols = local.filter((c) => c in r.data!);
            const vals = cols.map((c) => r.data![c] as string | number | null);
            const updates = cols.filter((c) => !spec.pk.includes(c)).map((c) => `${c} = excluded.${c}`);
            await db.runAsync(
              `INSERT INTO ${r.tbl} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})
               ON CONFLICT(${spec.pk.join(', ')}) ${updates.length ? `DO UPDATE SET ${updates.join(', ')}` : 'DO NOTHING'}`,
              vals,
            );
          }
          applied += 1;
        } catch (e) {
          // e.g. a UNIQUE clash between two devices' rows for the same day: skip that row.
          console.warn(`[sync] skipped ${r.tbl}:${r.pk}`, e);
        }
      }
      await db.runAsync('UPDATE sync_state SET applying = 0 WHERE id = 1');
    });
  } finally {
    await db.runAsync('UPDATE sync_state SET applying = 0 WHERE id = 1');
    await db.execAsync('PRAGMA foreign_keys = ON;');
  }
  return applied;
}

async function readKvSnapshot(): Promise<Record<string, string | null>> {
  try {
    return JSON.parse((await AsyncStorage.getItem(KV_SNAPSHOT_KEY)) ?? '{}') as Record<string, string | null>;
  } catch {
    return {};
  }
}

async function pushKv(userId: string): Promise<number> {
  if (!supabase) return 0;
  const snap = await readKvSnapshot();
  const now = Date.now();
  const changed: (CloudRow & { user_id: string })[] = [];
  for (const k of KV_KEYS) {
    const v = await AsyncStorage.getItem(k);
    if (v != null && v !== snap[k]) {
      changed.push({ user_id: userId, tbl: 'kv', pk: k, data: { v }, deleted: false, client_changed_at: now });
      snap[k] = v;
    }
  }
  if (!changed.length) return 0;
  const { error } = await supabase.from('sync_rows').upsert(changed, { onConflict: 'user_id,tbl,pk' });
  if (error) throw new Error(error.message);
  await AsyncStorage.setItem(KV_SNAPSHOT_KEY, JSON.stringify(snap));
  return changed.length;
}

async function applyKv(rows: CloudRow[]): Promise<void> {
  if (!rows.length) return;
  const snap = await readKvSnapshot();
  for (const r of rows) {
    // A setting cleared by "Start fresh" on another phone.
    if (r.deleted) {
      await AsyncStorage.removeItem(r.pk);
      delete snap[r.pk];
      continue;
    }
    const v = typeof r.data?.v === 'string' ? r.data.v : null;
    if (v == null) continue;
    await AsyncStorage.setItem(r.pk, v);
    snap[r.pk] = v;
  }
  await AsyncStorage.setItem(KV_SNAPSHOT_KEY, JSON.stringify(snap));
  if (rows.some((r) => r.pk === KEY_CURRENCY || r.pk === KEY_INR_PER_AED)) await loadMoneyDisplay();
}

async function pull(db: SQLiteDatabase, since: string | null): Promise<{ pulled: number; cursor: string | null }> {
  if (!supabase) return { pulled: 0, cursor: since };
  let cursor = since;
  let pulled = 0;
  for (;;) {
    let q = supabase
      .from('sync_rows')
      .select('tbl, pk, data, deleted, client_changed_at, updated_at')
      .order('updated_at', { ascending: true })
      .limit(PAGE);
    if (cursor) q = q.gt('updated_at', cursor);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as CloudRow[];
    if (!rows.length) break;
    pulled += await applyRows(db, rows.filter((r) => r.tbl !== 'kv'));
    await applyKv(rows.filter((r) => r.tbl === 'kv'));
    cursor = rows[rows.length - 1]!.updated_at ?? cursor;
    await db.runAsync('UPDATE sync_state SET last_pull = ? WHERE id = 1', [cursor]);
    if (rows.length < PAGE) break;
  }
  return { pulled, cursor };
}

/** One full sync pass. Throws on network/auth errors; the caller reports them. */
export async function syncNow(db: SQLiteDatabase): Promise<SyncResult> {
  if (!supabase) return { pushed: 0, pulled: 0 };
  const { data } = await supabase.auth.getSession();
  const userId = data.session?.user.id;
  if (!userId) return { pushed: 0, pulled: 0 };

  let state = await getState(db);
  if (state.user_id !== userId) {
    // New account on this device: start from scratch and merge.
    await db.runAsync('UPDATE sync_state SET user_id = ?, last_pull = NULL, bootstrapped = 0 WHERE id = 1', [userId]);
    await AsyncStorage.removeItem(KV_SNAPSHOT_KEY);
    state = await getState(db);
  }

  if (!state.bootstrapped) {
    // Restore whatever the cloud has, then upload everything on this phone (union of both).
    const { pulled } = await pull(db, null);
    await db.runAsync('DELETE FROM sync_outbox');
    await enqueueAllRows(db);
    const pushed = (await push(db, userId)) + (await pushKv(userId));
    await db.runAsync('UPDATE sync_state SET bootstrapped = 1 WHERE id = 1');
    await AsyncStorage.setItem(SYNC_SCHEMA_KEY, String(SYNC_SCHEMA));
    return { pushed, pulled };
  }

  // Local changes go up first, so re-pulling everything can't overwrite them.
  const pushed = (await push(db, userId)) + (await pushKv(userId));
  const schemaBehind = Number((await AsyncStorage.getItem(SYNC_SCHEMA_KEY)) ?? 0) < SYNC_SCHEMA;
  const { pulled } = await pull(db, schemaBehind ? null : state.last_pull);
  if (schemaBehind) await AsyncStorage.setItem(SYNC_SCHEMA_KEY, String(SYNC_SCHEMA));
  return { pushed, pulled };
}
