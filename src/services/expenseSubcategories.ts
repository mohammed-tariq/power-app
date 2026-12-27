import AsyncStorage from '@react-native-async-storage/async-storage';
import type { SQLiteDatabase } from 'expo-sqlite';

import { STORE_CATEGORY_FIXES, fixedCategory, guessSubcategory } from '../data/expenseSubcategories';
import type { ExpenseRow } from '../db/types';
import { setStoreCategory } from './expenseImport';

/** Bump to run the backfill again after the rules change. */
const BACKFILL_KEY = '@power_app_subcategory_backfill';
const BACKFILL_VERSION = '1';

/**
 * Once per rules version: moves stores logged in the wrong category (Big Buy Market → Eating out…), remembers
 * that for future payments, and fills in subcategories for past payments that have none.
 * Subcategories already set (by hand or an earlier run) are kept.
 */
export async function backfillExpenseSubcategories(db: SQLiteDatabase): Promise<number> {
  try {
    if ((await AsyncStorage.getItem(BACKFILL_KEY)) === BACKFILL_VERSION) return 0;
    for (const f of STORE_CATEGORY_FIXES) await setStoreCategory(f.store, f.category);
    const rows = await db.getAllAsync<ExpenseRow>('SELECT * FROM expenses');
    let changed = 0;
    await db.withTransactionAsync(async () => {
      for (const e of rows) {
        const category = fixedCategory(e.title, e.category);
        const subcategory =
          e.subcategory && category === e.category
            ? e.subcategory
            : guessSubcategory({ category, title: e.title, amount: e.amount, at: e.spent_at ?? e.date });
        if (category === e.category && (subcategory ?? null) === (e.subcategory ?? null)) continue;
        await db.runAsync('UPDATE expenses SET category = ?, subcategory = ? WHERE id = ?', [category, subcategory, e.id]);
        changed += 1;
      }
    });
    await AsyncStorage.setItem(BACKFILL_KEY, BACKFILL_VERSION);
    return changed;
  } catch (e) {
    console.warn('[subcategory backfill]', e);
    return 0;
  }
}
