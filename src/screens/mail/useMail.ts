import { useCallback, useEffect, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';

import { useDatabase } from '../../context/DatabaseContext';
import { getMailNeeds, refreshMail, type MailRow } from '../../services/mail';
import { getReadingFeed } from '../../services/readFeed';

/** The reading feed and the email Needs you items; pulls and sorts new mail on focus (at most every 5 min). */
export function useMail() {
  const { db, ready, revision, bump } = useDatabase();
  const [deck, setDeck] = useState<MailRow[] | null>(null);
  const [needs, setNeeds] = useState<MailRow[]>([]);
  const [connected, setConnected] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!ready || !db) return;
    setDeck(await getReadingFeed(db));
    setNeeds(await getMailNeeds(db));
    const any = await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM mail_items');
    setConnected(!!any?.n);
  }, [ready, db]);

  const refresh = useCallback(
    async (force = false) => {
      if (!ready || !db) return;
      if (force) setRefreshing(true);
      try {
        const changed = await refreshMail(db, { force });
        await load();
        // Needs you's count (top-right on every tab) reads the same rows.
        if (changed) bump();
      } catch (e) {
        console.warn('[mail] refresh', e);
      } finally {
        setRefreshing(false);
      }
    },
    [ready, db, load, bump],
  );

  useEffect(() => {
    void load();
  }, [load, revision]);

  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh]),
  );

  const left = deck?.filter((r) => r.state === 'new') ?? [];
  return {
    deck,
    needs,
    connected,
    refreshing,
    refresh: () => refresh(true),
    left: left.length,
    leftMins: left.reduce((s, r) => s + (r.read_mins ?? 1), 0),
  };
}
