import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';

/**
 * The app's single SQLite connection, shared by screens, sync and the home-screen widgets.
 *
 * Android can tear down the native side of expo-sqlite (a widget update in the background, the
 * React host restarting) while JavaScript keeps its handle. Calls on that dead handle reject with
 * a NullPointerException ("NativeDatabase.prepareAsync has been rejected"). Every call therefore
 * goes through a proxy that reopens the database and retries once when the handle has died.
 */

const NAME = 'power.db';

let current: SQLiteDatabase | null = null;
let opening: Promise<SQLiteDatabase> | null = null;

function open(): Promise<SQLiteDatabase> {
  opening ??= openDatabaseAsync(NAME)
    .then((db) => {
      current = db;
      return db;
    })
    .finally(() => {
      opening = null;
    });
  return opening;
}

/** Only a dropped native handle is retried; real SQL errors (constraints, syntax) pass through. */
const isDeadHandle = (e: unknown) => /NullPointerException|AccessClosedResource/i.test(String((e as Error)?.message ?? e));

const proxy = new Proxy({} as SQLiteDatabase, {
  get(_target, prop) {
    const db = current as unknown as Record<PropertyKey, unknown>;
    const value = db?.[prop];
    if (typeof value !== 'function') return value;
    return (...args: unknown[]) => {
      const result = (value as (...a: unknown[]) => unknown).apply(db, args);
      if (!(result instanceof Promise)) return result;
      return result.catch(async (e: unknown) => {
        if (!isDeadHandle(e)) throw e;
        current = null;
        const fresh = (await open()) as unknown as Record<PropertyKey, (...a: unknown[]) => unknown>;
        return fresh[prop]!(...args);
      });
    };
  },
});

/** Opens the shared connection once and returns the self-healing handle. */
export async function getDatabase(): Promise<SQLiteDatabase> {
  if (!current) await open();
  return proxy;
}
