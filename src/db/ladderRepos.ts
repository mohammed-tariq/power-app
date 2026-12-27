import * as Crypto from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';

import type { AreaKey, ItemKind, JourneyItemRow } from '../journey/types';

/**
 * Editing a Journey ladder. Every change keeps the item as it was before and after, so any change
 * can be undone. Nights and weeks already logged aren't touched: edits only change what counts next.
 */

export type LadderEditAction = 'edit' | 'add' | 'remove';

export type LadderEditRow = {
  id: string;
  area: AreaKey;
  item_id: string;
  action: LadderEditAction;
  summary: string;
  before_json: string | null;
  after_json: string | null;
  at: number;
  undone_at: number | null;
  updated_at: number;
};

/** The fields an edit may change. */
export type ItemPatch = Partial<Pick<JourneyItemRow, 'area' | 'level' | 'text' | 'hard' | 'need_json' | 'wait_json' | 'skipped_at'>>;

const COLS = ['id', 'area', 'level', 'kind', 'text', 'hard', 'part', 'replaces', 'need_json', 'wait_json', 'done_at', 'skipped_at', 'sort_order', 'updated_at'] as const;

async function record(db: SQLiteDatabase, e: Omit<LadderEditRow, 'id' | 'at' | 'undone_at' | 'updated_at'>): Promise<void> {
  const t = Date.now();
  await db.runAsync(
    `INSERT INTO journey_edits (id, area, item_id, action, summary, before_json, after_json, at, undone_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
    [Crypto.randomUUID(), e.area, e.item_id, e.action, e.summary, e.before_json, e.after_json, t, t],
  );
}

async function writeItem(db: SQLiteDatabase, row: JourneyItemRow): Promise<void> {
  await db.runAsync(
    `INSERT OR REPLACE INTO journey_items (${COLS.join(', ')}) VALUES (${COLS.map(() => '?').join(', ')})`,
    COLS.map((c) => row[c]),
  );
}

export async function getLadderEdits(db: SQLiteDatabase, limit = 100): Promise<LadderEditRow[]> {
  return db.getAllAsync<LadderEditRow>('SELECT * FROM journey_edits ORDER BY at DESC LIMIT ?', [limit]);
}

/** Changes an item and records the change. Does nothing when nothing changed. */
export async function editLadderItem(db: SQLiteDatabase, before: JourneyItemRow, patch: ItemPatch, summary: string): Promise<void> {
  const after: JourneyItemRow = { ...before, ...patch, updated_at: Date.now() };
  if ((Object.keys(patch) as (keyof ItemPatch)[]).every((k) => patch[k] === before[k])) return;
  await writeItem(db, after);
  await record(db, { area: before.area, item_id: before.id, action: 'edit', summary, before_json: JSON.stringify(before), after_json: JSON.stringify(after) });
}

/** A new task (or rhythm) at the end of a camp. */
export async function addLadderItem(db: SQLiteDatabase, area: AreaKey, level: number, kind: ItemKind, text: string): Promise<JourneyItemRow> {
  const last = await db.getFirstAsync<{ n: number | null }>('SELECT MAX(sort_order) AS n FROM journey_items WHERE area = ?', [area]);
  const row: JourneyItemRow = {
    id: Crypto.randomUUID(),
    area,
    level,
    kind,
    text,
    hard: null,
    part: kind === 'milestone' ? 'Milestone' : null,
    replaces: null,
    need_json: null,
    wait_json: null,
    done_at: null,
    skipped_at: null,
    sort_order: (last?.n ?? 0) + 1,
    updated_at: Date.now(),
  };
  await writeItem(db, row);
  await record(db, { area, item_id: row.id, action: 'add', summary: `Added to Level ${level}: ${text}`, before_json: null, after_json: JSON.stringify(row) });
  return row;
}

/** A whole new row (a line with its counts, or a task), recorded so Undo can take it out again. */
export async function addLadderRow(db: SQLiteDatabase, row: JourneyItemRow, summary: string): Promise<void> {
  await writeItem(db, row);
  await record(db, { area: row.area, item_id: row.id, action: 'add', summary, before_json: null, after_json: JSON.stringify(row) });
}

export async function removeLadderItem(db: SQLiteDatabase, item: JourneyItemRow): Promise<void> {
  // A plain delete, so sync carries it.
  await db.runAsync('DELETE FROM journey_items WHERE id = ?', [item.id]);
  await record(db, { area: item.area, item_id: item.id, action: 'remove', summary: `Removed from Level ${item.level}: ${item.text}`, before_json: JSON.stringify(item), after_json: null });
}

/** Only the newest change to an item can be undone, so an undo never wipes out a later change. */
export function canUndo(edit: LadderEditRow, all: LadderEditRow[]): boolean {
  if (edit.undone_at) return false;
  return !all.some((e) => e.item_id === edit.item_id && !e.undone_at && e.at > edit.at);
}

/** Puts the item back exactly as it was before the change. */
export async function undoLadderEdit(db: SQLiteDatabase, edit: LadderEditRow): Promise<void> {
  if (edit.action === 'add') {
    await db.runAsync('DELETE FROM journey_items WHERE id = ?', [edit.item_id]);
  } else if (edit.before_json) {
    const before = JSON.parse(edit.before_json) as JourneyItemRow;
    // Keep a task's tick as it is now; undo is about the ladder, not what you've done.
    const now = await db.getFirstAsync<{ done_at: number | null }>('SELECT done_at FROM journey_items WHERE id = ?', [edit.item_id]);
    await writeItem(db, { ...before, skipped_at: before.skipped_at ?? null, done_at: now ? now.done_at : before.done_at, updated_at: Date.now() });
  }
  const t = Date.now();
  await db.runAsync('UPDATE journey_edits SET undone_at = ?, updated_at = ? WHERE id = ?', [t, t, edit.id]);
}

/**
 * Moves every area up to the next level together. What's still open either comes along (carried to the
 * new level) or is left behind; both are recorded in Ladder history, so each one can be brought back.
 */
export async function moveToNextLevel(db: SQLiteDatabase, level: number, open: JourneyItemRow[], carry: boolean, today: string): Promise<void> {
  const next = level + 1;
  for (const item of open) {
    if (carry) await editLadderItem(db, item, { level: Math.max(item.level, next) }, `Carried to Level ${next}: ${item.text}`);
    else await editLadderItem(db, item, { skipped_at: Date.now() }, `Left behind at Level ${level}: ${item.text}`);
  }
  // Plain update, so sync carries it; every area starts the new level today.
  await db.runAsync('UPDATE journey_areas SET camp = ?, camp_started = ?, updated_at = ?', [next, today, Date.now()]);
}
