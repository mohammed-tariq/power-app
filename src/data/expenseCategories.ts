import { Ionicons } from '@expo/vector-icons';

export type ExpenseCategoryId =
  | 'groceries'
  | 'food'
  | 'transport'
  | 'internet_bills'
  | 'subscriptions'
  | 'shopping'
  | 'entertainment'
  | 'health'
  | 'charity'
  | 'other';

export type ExpenseCategoryDef = {
  id: ExpenseCategoryId;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
};

/**
 * Quick-tap categories (stored as `category` string in DB). Planned from Nov–Dec 2026 spending: ids stay stable,
 * labels say what's in them ("food" is eating out; "internet_bills" is the phone and internet bill).
 */
export const EXPENSE_CATEGORIES: ExpenseCategoryDef[] = [
  { id: 'groceries', label: 'Groceries', icon: 'cart-outline' },
  { id: 'food', label: 'Eating out', icon: 'restaurant-outline' },
  { id: 'transport', label: 'Transport', icon: 'car-outline' },
  { id: 'internet_bills', label: 'Phone & internet', icon: 'wifi-outline' },
  { id: 'subscriptions', label: 'Subscriptions', icon: 'repeat-outline' },
  { id: 'shopping', label: 'Shopping', icon: 'bag-outline' },
  { id: 'entertainment', label: 'Fun', icon: 'film-outline' },
  { id: 'health', label: 'Care & health', icon: 'medical-outline' },
  { id: 'charity', label: 'Sadaqah', icon: 'heart-outline' },
  { id: 'other', label: 'Other', icon: 'ellipsis-horizontal-circle-outline' },
];

export const DEFAULT_EXPENSE_CATEGORY: ExpenseCategoryId = 'other';

const LEGACY_LABELS: Record<string, string> = {
  cafe: 'Eating out',
  bills: 'Phone & internet',
  weekend_fun: 'Fun',
};

/** Retired ids and where their spending now counts. */
const LEGACY_IDS: Record<string, ExpenseCategoryId> = { weekend_fun: 'entertainment', cafe: 'food', bills: 'internet_bills' };

export function labelForCategoryId(id: string | null | undefined): string {
  if (!id) return 'Other';
  const f = EXPENSE_CATEGORIES.find((c) => c.id === id);
  if (f) return f.label;
  return LEGACY_LABELS[id] ?? id.replace(/_/g, ' ');
}

/** Map legacy / unknown ids into a known bucket for totals and budgets. */
export function normalizeExpenseCategoryId(id: string | null | undefined): ExpenseCategoryId {
  const c = id ?? 'other';
  if (EXPENSE_CATEGORIES.some((x) => x.id === c)) return c as ExpenseCategoryId;
  return LEGACY_IDS[c] ?? 'other';
}
