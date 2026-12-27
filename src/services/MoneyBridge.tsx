import { useEffect } from 'react';
import { AppState } from 'react-native';

import { useDatabase } from '../context/DatabaseContext';
import { autoLog } from './autoLog';
import { recordNetWorth } from './netWorthHistory';

/** On open and each return to the app: read new bank alerts and log payments (the background task covers the rest). */
export function MoneyBridge() {
  const { db, ready, bump } = useDatabase();
  useEffect(() => {
    if (!ready || !db) return;
    const run = () =>
      void autoLog(db)
        .then(async (r) => {
          await recordNetWorth(db);
          if (r.logged || r.review || r.transfers.length || r.refunds.length) bump();
        })
        .catch((e) => console.warn('[auto log]', e));
    run();
    const sub = AppState.addEventListener('change', (s) => s === 'active' && run());
    return () => sub.remove();
  }, [ready, db, bump]);
  return null;
}
