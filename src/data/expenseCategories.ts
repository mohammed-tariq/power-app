import { Ionicons } from '@expo/vector-icons';

export type ExpenseCategoryId =
  | 'food'
  | 'groceries'
  | 'transport'
  | 'shopping'
  | 'weekend_fun'
  | 'health'
  | 'entertainment'
  | 'internet_bills'
  | 'other';

export type ExpenseCategoryDef = {
  id: ExpenseCategoryId;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
};

/** Quick-tap categories (stored as `category` string in DB). */
export const EXPENSE_CATEGORIES: ExpenseCategoryDef[] = [
  { id: 'food', label: 'Food', icon: 'restaurant-outline' },
  { id: 'groceries', label: 'Groceries', icon: 'cart-outline' },
  { id: 'transport', label: 'Transport', icon: 'car-outline' },
  { id: 'shopping', label: 'Shopping', icon: 'bag-outline' },
  { id: 'weekend_fun', label: 'Weekend fun', icon: 'wine-outline' },
  { id: 'health', label: 'Health', icon: 'medical-outline' },
  { id: 'entertainment', label: 'Entertainment', icon: 'film-outline' },
  { id: 'internet_bills', label: 'Internet & bills', icon: 'wifi-outline' },
  { id: 'other', label: 'Other', icon: 'ellipsis-horizontal-circle-outline' },
];

export const DEFAULT_EXPENSE_CATEGORY: ExpenseCategoryId = 'other';

const LEGACY_LABELS: Record<string, string> = {
  cafe: 'Food',
  bills: 'Internet & bills',
};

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
  return 'other';
}
