import * as Crypto from 'expo-crypto';
import { addDays, format } from 'date-fns';
import type { SQLiteDatabase } from 'expo-sqlite';

const today = () => format(new Date(), 'yyyy-MM-dd');

// ── Library (books, articles, PDFs, notes, videos) ───────────────────────

export type LibraryKind = 'book' | 'article' | 'pdf' | 'note' | 'video';
export type LibraryStatus = 'to_read' | 'reading' | 'done';

export type LibraryItemRow = {
  id: string;
  kind: LibraryKind;
  title: string;
  author: string | null;
  source_url: string | null;
  /** Pasted or extracted text (null for book-by-title and PDFs read straight from file). */
  content: string | null;
  /** Local PDF copy (not synced; only its analysis is). */
  file_uri: string | null;
  analysis_json: string | null;
  status: LibraryStatus;
  created_at: number;
  updated_at: number;
};

/** What the AI returns for a source (see prompts.ts → libraryAnalysis). */
export type LibraryAnalysis = {
  summary: string;
  keyIdeas: { title: string; idea: string; action?: string }[];
  quotes?: string[];
  flashcards?: { front: string; back: string }[];
};

export async function getLibraryItems(db: SQLiteDatabase): Promise<LibraryItemRow[]> {
  return db.getAllAsync<LibraryItemRow>('SELECT * FROM library_items ORDER BY updated_at DESC');
}

export async function getLibraryItem(db: SQLiteDatabase, id: string): Promise<LibraryItemRow | null> {
  return db.getFirstAsync<LibraryItemRow>('SELECT * FROM library_items WHERE id = ?', [id]);
}

export async function insertLibraryItem(
  db: SQLiteDatabase,
  input: { kind: LibraryKind; title: string; author?: string | null; source_url?: string | null; content?: string | null; file_uri?: string | null },
): Promise<string> {
  const id = Crypto.randomUUID();
  const t = Date.now();
  await db.runAsync(
    `INSERT INTO library_items (id, kind, title, author, source_url, content, file_uri, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'to_read', ?, ?)`,
    [id, input.kind, input.title, input.author ?? null, input.source_url ?? null, input.content ?? null, input.file_uri ?? null, t, t],
  );
  return id;
}

export async function updateLibraryItem(
  db: SQLiteDatabase,
  id: string,
  patch: Partial<Pick<LibraryItemRow, 'title' | 'author' | 'status' | 'analysis_json' | 'content'>>,
): Promise<void> {
  const cur = await getLibraryItem(db, id);
  if (!cur) return;
  const n = { ...cur, ...patch };
  await db.runAsync(
    'UPDATE library_items SET title = ?, author = ?, status = ?, analysis_json = ?, content = ?, updated_at = ? WHERE id = ?',
    [n.title, n.author, n.status, n.analysis_json, n.content, Date.now(), id],
  );
}

export async function deleteLibraryItem(db: SQLiteDatabase, id: string): Promise<void> {
  await db.runAsync('DELETE FROM library_items WHERE id = ?', [id]);
}

export function parseAnalysis(row: Pick<LibraryItemRow, 'analysis_json'>): LibraryAnalysis | null {
  if (!row.analysis_json) return null;
  try {
    return JSON.parse(row.analysis_json) as LibraryAnalysis;
  } catch {
    return null;
  }
}

// ── Flashcards (simple spaced repetition) ────────────────────────────────

export type FlashcardRow = {
  id: string;
  item_id: string;
  front: string;
  back: string;
  due_day: string;
  interval_days: number;
  created_at: number;
};

export async function addFlashcards(db: SQLiteDatabase, itemId: string, cards: { front: string; back: string }[]): Promise<number> {
  const t = Date.now();
  for (const c of cards) {
    await db.runAsync(
      'INSERT INTO flashcards (id, item_id, front, back, due_day, interval_days, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)',
      [Crypto.randomUUID(), itemId, c.front, c.back, today(), t],
    );
  }
  return cards.length;
}

export async function getDueFlashcards(db: SQLiteDatabase, itemId?: string): Promise<FlashcardRow[]> {
  return itemId
    ? db.getAllAsync<FlashcardRow>('SELECT * FROM flashcards WHERE item_id = ? AND due_day <= ? ORDER BY due_day', [itemId, today()])
    : db.getAllAsync<FlashcardRow>('SELECT * FROM flashcards WHERE due_day <= ? ORDER BY due_day', [today()]);
}

export async function countFlashcards(db: SQLiteDatabase, itemId: string): Promise<number> {
  return (await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM flashcards WHERE item_id = ?', [itemId]))?.n ?? 0;
}

/** Knew it: interval doubles (max 60 days). Forgot: back to tomorrow. */
export async function reviewFlashcard(db: SQLiteDatabase, card: FlashcardRow, knew: boolean): Promise<void> {
  const interval = knew ? Math.min(60, Math.max(1, card.interval_days * 2)) : 1;
  await db.runAsync('UPDATE flashcards SET interval_days = ?, due_day = ? WHERE id = ?', [
    interval,
    format(addDays(new Date(), interval), 'yyyy-MM-dd'),
    card.id,
  ]);
}

// ── Courses ──────────────────────────────────────────────────────────────

export type ModuleStatus = 'todo' | 'doing' | 'done';

export type CourseStatus = 'ongoing' | 'upcoming' | 'completed';

export type CourseRow = {
  id: string;
  title: string;
  source_text: string | null;
  file_uri: string | null;
  plan_json: string | null;
  status: CourseStatus;
  /** yyyy-MM-dd */
  start_day: string | null;
  end_day: string | null;
  created_at: number;
  updated_at: number;
};

export type CourseModuleRow = {
  id: string;
  course_id: string;
  idx: number;
  title: string;
  summary: string | null;
  status: ModuleStatus;
  checklist_json: string | null;
  notes: string | null;
  minutes: number;
  /** yyyy-MM-dd, when the module is scheduled (e.g. a plan's week). */
  start_day: string | null;
  end_day: string | null;
  updated_at: number;
};

export type ChecklistItem = { text: string; done: boolean };

/** `items`/`ticked`: checklist totals across all modules, for a finer progress figure than modules done. */
export type CourseWithProgress = CourseRow & { modules: number; done: number; minutes: number; items: number; ticked: number };

export async function getCourses(db: SQLiteDatabase): Promise<CourseWithProgress[]> {
  return db.getAllAsync<CourseWithProgress>(
    `SELECT c.*,
       (SELECT COUNT(*) FROM course_modules m WHERE m.course_id = c.id) AS modules,
       (SELECT COUNT(*) FROM course_modules m WHERE m.course_id = c.id AND m.status = 'done') AS done,
       (SELECT COALESCE(SUM(minutes), 0) FROM course_modules m WHERE m.course_id = c.id) AS minutes,
       (SELECT COALESCE(SUM(json_array_length(COALESCE(m.checklist_json, '[]'))), 0) FROM course_modules m WHERE m.course_id = c.id) AS items,
       (SELECT COUNT(*) FROM course_modules m, json_each(COALESCE(m.checklist_json, '[]')) j
          WHERE m.course_id = c.id AND json_extract(j.value, '$.done') = 1) AS ticked
     FROM courses c ORDER BY c.updated_at DESC`,
  );
}

export async function setCourseStatus(db: SQLiteDatabase, id: string, status: CourseStatus): Promise<void> {
  await db.runAsync('UPDATE courses SET status = ?, updated_at = ? WHERE id = ?', [status, Date.now(), id]);
}

/** Course progress: ticked checklist items when there are any, otherwise modules done. */
export const courseProgress = (c: Pick<CourseWithProgress, 'items' | 'ticked' | 'modules' | 'done'>) =>
  c.items ? c.ticked / c.items : c.modules ? c.done / c.modules : 0;

export async function getCourse(db: SQLiteDatabase, id: string): Promise<CourseRow | null> {
  return db.getFirstAsync<CourseRow>('SELECT * FROM courses WHERE id = ?', [id]);
}

export async function getModules(db: SQLiteDatabase, courseId: string): Promise<CourseModuleRow[]> {
  return db.getAllAsync<CourseModuleRow>('SELECT * FROM course_modules WHERE course_id = ? ORDER BY idx', [courseId]);
}

/** Creates a course with its modules (from an AI plan or typed by hand). */
export async function insertCourse(
  db: SQLiteDatabase,
  input: {
    title: string;
    source_text?: string | null;
    file_uri?: string | null;
    plan_json?: string | null;
    status?: CourseStatus;
    start_day?: string | null;
    end_day?: string | null;
  },
  modules: { title: string; summary?: string | null; checklist?: string[]; start_day?: string | null; end_day?: string | null }[],
): Promise<string> {
  const id = Crypto.randomUUID();
  const t = Date.now();
  await db.runAsync(
    'INSERT INTO courses (id, title, source_text, file_uri, plan_json, status, start_day, end_day, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [id, input.title, input.source_text ?? null, input.file_uri ?? null, input.plan_json ?? null, input.status ?? 'ongoing', input.start_day ?? null, input.end_day ?? null, t, t],
  );
  let idx = 0;
  for (const m of modules) {
    const checklist: ChecklistItem[] = (m.checklist ?? []).map((text) => ({ text, done: false }));
    await db.runAsync(
      `INSERT INTO course_modules (id, course_id, idx, title, summary, status, checklist_json, minutes, start_day, end_day, updated_at)
       VALUES (?, ?, ?, ?, ?, 'todo', ?, 0, ?, ?, ?)`,
      [Crypto.randomUUID(), id, idx, m.title, m.summary ?? null, JSON.stringify(checklist), m.start_day ?? null, m.end_day ?? null, t],
    );
    idx += 1;
  }
  return id;
}

export async function updateModule(
  db: SQLiteDatabase,
  id: string,
  patch: Partial<Pick<CourseModuleRow, 'status' | 'checklist_json' | 'notes' | 'minutes'>>,
): Promise<void> {
  const cur = await db.getFirstAsync<CourseModuleRow>('SELECT * FROM course_modules WHERE id = ?', [id]);
  if (!cur) return;
  const n = { ...cur, ...patch };
  const t = Date.now();
  await db.runAsync('UPDATE course_modules SET status = ?, checklist_json = ?, notes = ?, minutes = ?, updated_at = ? WHERE id = ?', [
    n.status,
    n.checklist_json,
    n.notes,
    n.minutes,
    t,
    id,
  ]);
  await db.runAsync('UPDATE courses SET updated_at = ? WHERE id = ?', [t, cur.course_id]);
}

export async function deleteCourse(db: SQLiteDatabase, id: string): Promise<void> {
  await db.runAsync('DELETE FROM courses WHERE id = ?', [id]);
}

export function parseChecklist(m: Pick<CourseModuleRow, 'checklist_json'>): ChecklistItem[] {
  try {
    return m.checklist_json ? (JSON.parse(m.checklist_json) as ChecklistItem[]) : [];
  } catch {
    return [];
  }
}

// ── Explore inbox ────────────────────────────────────────────────────────

export type ExploreStatus = 'inbox' | 'exploring' | 'done' | 'archived';

export type ExploreItemRow = {
  id: string;
  text: string;
  status: ExploreStatus;
  notes: string | null;
  summary_json: string | null;
  created_at: number;
  updated_at: number;
};

export type ExploreSummary = { summary: string; nextSteps: string[]; suggestedTask?: string };

export async function getExploreItems(db: SQLiteDatabase): Promise<ExploreItemRow[]> {
  return db.getAllAsync<ExploreItemRow>(
    `SELECT * FROM explore_items WHERE status != 'archived'
     ORDER BY CASE status WHEN 'exploring' THEN 0 WHEN 'inbox' THEN 1 ELSE 2 END, updated_at DESC`,
  );
}

export async function insertExploreItem(db: SQLiteDatabase, text: string): Promise<string> {
  const id = Crypto.randomUUID();
  const t = Date.now();
  await db.runAsync("INSERT INTO explore_items (id, text, status, created_at, updated_at) VALUES (?, ?, 'inbox', ?, ?)", [id, text, t, t]);
  return id;
}

export async function updateExploreItem(
  db: SQLiteDatabase,
  id: string,
  patch: Partial<Pick<ExploreItemRow, 'text' | 'status' | 'notes' | 'summary_json'>>,
): Promise<void> {
  const cur = await db.getFirstAsync<ExploreItemRow>('SELECT * FROM explore_items WHERE id = ?', [id]);
  if (!cur) return;
  const n = { ...cur, ...patch };
  await db.runAsync('UPDATE explore_items SET text = ?, status = ?, notes = ?, summary_json = ?, updated_at = ? WHERE id = ?', [
    n.text,
    n.status,
    n.notes,
    n.summary_json,
    Date.now(),
    id,
  ]);
}

export async function deleteExploreItem(db: SQLiteDatabase, id: string): Promise<void> {
  await db.runAsync('DELETE FROM explore_items WHERE id = ?', [id]);
}
