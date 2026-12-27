import { useCallback, useEffect, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';

import { useDatabase } from '../../context/DatabaseContext';
import { getNeeds, type NeedItem } from '../../services/needsYou';

/** Everything waiting on the user, refreshed on focus and after any change. */
export function useNeeds() {
  const { db, ready, revision } = useDatabase();
  const [items, setItems] = useState<NeedItem[] | null>(null);
  const load = useCallback(async () => {
    if (ready && db) setItems(await getNeeds(db));
  }, [ready, db]);
  useEffect(() => {
    void load();
  }, [load, revision]);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );
  return { items, reload: load };
}
