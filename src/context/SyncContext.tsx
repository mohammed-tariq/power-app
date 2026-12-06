import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import type { Session } from '@supabase/supabase-js';

import { supabase } from '../services/supabase';
import { pendingChanges, syncNow } from '../sync/syncEngine';
import { useDatabase } from './DatabaseContext';

/**
 * Keeps the phone and Supabase in step: a sync runs shortly after every local change
 * (DB `revision` bumps), when the app opens or returns to the foreground, and on sign-in.
 */

export type SyncStatus = 'off' | 'signedOut' | 'idle' | 'syncing' | 'error';

type Ctx = {
  status: SyncStatus;
  session: Session | null;
  lastSyncedAt: number | null;
  error: string | null;
  pending: number;
  syncNow: () => Promise<void>;
};

const SyncContext = createContext<Ctx | undefined>(undefined);

export function useSync(): Ctx {
  const v = useContext(SyncContext);
  if (!v) throw new Error('useSync must be used inside SyncProvider');
  return v;
}

/** Wait after a change before pushing, so a burst of edits goes up in one request. */
const DEBOUNCE_MS = 1500;

export function SyncProvider({ children }: { children: React.ReactNode }) {
  const { db, ready, revision, bump } = useDatabase();
  const [session, setSession] = useState<Session | null>(null);
  const [status, setStatus] = useState<SyncStatus>(supabase ? 'signedOut' : 'off');
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(0);
  const running = useRef(false);
  const again = useRef(false);

  useEffect(() => {
    if (!supabase) return;
    void supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  const run = useCallback(async () => {
    if (!db || !ready || !supabase || !session) return;
    if (running.current) {
      again.current = true;
      return;
    }
    running.current = true;
    setStatus('syncing');
    try {
      do {
        again.current = false;
        const { pulled } = await syncNow(db);
        if (pulled > 0) bump();
      } while (again.current);
      setError(null);
      setLastSyncedAt(Date.now());
      setStatus('idle');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setStatus('error');
    } finally {
      running.current = false;
      setPending(await pendingChanges(db));
    }
  }, [db, ready, session, bump]);

  // Signed in / out.
  useEffect(() => {
    if (!supabase) return;
    if (!session) {
      setStatus('signedOut');
      return;
    }
    void run();
  }, [session, run]);

  // After local changes.
  useEffect(() => {
    if (!session || !db) return;
    const id = setTimeout(() => void run(), DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [revision, session, db, run]);

  // Back to the foreground (picks up changes from other devices).
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void run();
    });
    return () => sub.remove();
  }, [run]);

  const value = useMemo(
    () => ({ status, session, lastSyncedAt, error, pending, syncNow: run }),
    [status, session, lastSyncedAt, error, pending, run],
  );
  return <SyncContext.Provider value={value}>{children}</SyncContext.Provider>;
}
