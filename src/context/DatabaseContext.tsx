import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';
import { runMigrations } from '../db/migrate';

type ConnectionCtx = {
  db: SQLiteDatabase | null;
  ready: boolean;
  error: Error | null;
};

type MutationCtx = {
  /** Bump consumers to refetch after mutations. */
  revision: number;
  bump: () => void;
};

const DatabaseConnectionContext = createContext<ConnectionCtx | undefined>(undefined);
const DatabaseMutationContext = createContext<MutationCtx | undefined>(undefined);

/**
 * Stable DB handle + readiness — does **not** re-render when `bump()` runs.
 * Use this in screens that also use React Navigation hooks to avoid context errors.
 */
export function useDatabaseConnection(): ConnectionCtx {
  const v = useContext(DatabaseConnectionContext);
  if (!v) throw new Error('useDatabaseConnection must be used inside DatabaseProvider');
  return v;
}

/** Re-renders when `revision` / `bump()` changes. */
export function useDatabaseMutation(): MutationCtx {
  const v = useContext(DatabaseMutationContext);
  if (!v) throw new Error('useDatabaseMutation must be used inside DatabaseProvider');
  return v;
}

/** Subscribes to both connection + revision (re-renders on bump). Prefer split hooks when possible. */
export function useDatabase(): ConnectionCtx & MutationCtx {
  const conn = useDatabaseConnection();
  const mut = useDatabaseMutation();
  return useMemo(() => ({ ...conn, ...mut }), [conn, mut]);
}

export function DatabaseProvider({ children }: { children: React.ReactNode }) {
  const [db, setDb] = useState<SQLiteDatabase | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [revision, setRevision] = useState(0);

  const bump = useCallback(() => setRevision((r) => r + 1), []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const database = await openDatabaseAsync('power.db');
        await runMigrations(database);
        if (!cancelled) {
          setDb(database);
          setReady(true);
        }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e : new Error(String(e)));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const connectionValue = useMemo(
    () => ({ db, ready, error }),
    [db, ready, error],
  );

  const mutationValue = useMemo(
    () => ({ revision, bump }),
    [revision, bump],
  );

  return (
    <DatabaseConnectionContext.Provider value={connectionValue}>
      <DatabaseMutationContext.Provider value={mutationValue}>{children}</DatabaseMutationContext.Provider>
    </DatabaseConnectionContext.Provider>
  );
}
