import { normalizeExpenseCategoryId, type ExpenseCategoryId } from './expenseCategories';

/**
 * Subcategories inside a category (stored as `expenses.subcategory`). Worked out from Nov–Dec 2026 payments:
 * weekdays are Mon–Fri office days, times are the phone's local time (Dubai).
 * Only categories with a clear pattern have them; the rest keep `subcategory` null.
 */
export type ExpenseSubcategoryDef = { id: string; label: string };

export const EXPENSE_SUBCATEGORIES: Partial<Record<ExpenseCategoryId, ExpenseSubcategoryDef[]>> = {
  food: [
    { id: 'breakfast', label: 'Breakfast' },
    { id: 'lunch', label: 'Lunch' },
    { id: 'snacks', label: 'Tea & snacks' },
    { id: 'dinner', label: 'Dinner' },
    { id: 'weekend_meals', label: 'Weekend meals' },
  ],
  transport: [
    { id: 'office_commute', label: 'Office commute' },
    { id: 'metro', label: 'Metro & Nol' },
    { id: 'rides', label: 'Other rides' },
  ],
  entertainment: [
    { id: 'sports', label: 'Sports' },
    { id: 'gaming_lounge', label: 'Gaming lounge' },
    { id: 'games', label: 'Games & in-app' },
    { id: 'cinema', label: 'Cinema' },
  ],
};

export function subcategoriesFor(category: string | null | undefined): ExpenseSubcategoryDef[] {
  return EXPENSE_SUBCATEGORIES[normalizeExpenseCategoryId(category)] ?? [];
}

export function labelForSubcategory(id: string | null | undefined): string | null {
  if (!id) return null;
  for (const list of Object.values(EXPENSE_SUBCATEGORIES)) {
    const hit = list?.find((s) => s.id === id);
    if (hit) return hit.label;
  }
  return id.replace(/_/g, ' ');
}

/** A subcategory id that belongs to this category, or null. */
export function validSubcategory(category: string | null | undefined, sub: string | null | undefined): string | null {
  if (!sub) return null;
  return subcategoriesFor(category).some((s) => s.id === sub) ? sub : null;
}

/** Stores whose payments belong in another category than the bank or AI guessed. */
export const STORE_CATEGORY_FIXES: { store: string; match: RegExp; category: ExpenseCategoryId }[] = [
  // The shop at the office: breakfast, lunch or snacks.
  { store: 'big buy', match: /big\s*buy/i, category: 'food' },
  { store: 'google one', match: /google\s*one/i, category: 'subscriptions' },
  // PS5 lounge, not a gym.
  { store: 'cyber gym', match: /cyber\s*gym/i, category: 'entertainment' },
];

export function fixedCategory(title: string, category: string | null): string | null {
  return STORE_CATEGORY_FIXES.find((f) => f.match.test(title))?.category ?? category;
}

const OFFICE_SHOP = /big\s*buy/i;
const TAXI = /taxi|cab\b|careem|uber|hala|bolt/i;
const METRO = /\brta\b|road and transport|metro|\bnol\b|tram|bus\b/i;
const GAMING_LOUNGE = /cyber\s*gym|rails|billiard|esports|gaming lounge|ps5|playstation lounge/i;
const GAMES = /efootball|google play|nintendo|\bswitch\b|playstation|\bpsn\b|steam|xbox|epic games|roblox|pubg/i;
const SPORTS = /techmash|badminton|padel|\bsports?\b|\bfootball\b|tennis|squash|cricket|swim/i;
const CINEMA = /\bvox\b|cinema|\breel\b|novo|imax|roxy|movie/i;

/**
 * The subcategory for a payment from its category, title, amount (your share) and time, or null.
 * First matching rule wins.
 */
export function guessSubcategory(e: { category: string | null | undefined; title: string; amount: number; at: number }): string | null {
  const cat = normalizeExpenseCategoryId(e.category);
  const d = new Date(e.at);
  const min = d.getHours() * 60 + d.getMinutes();
  const dow = d.getDay(); // 0 Sun … 6 Sat
  const workday = dow >= 1 && dow <= 5;
  const title = e.title ?? '';

  if (cat === 'food') {
    if (workday && min >= 5 * 60 && min < 12 * 60) return 'breakfast';
    if (workday && min >= 12 * 60 && min < 19 * 60) return 'lunch';
    if (OFFICE_SHOP.test(title) || e.amount < 10) return 'snacks';
    if (min >= 19 * 60 || min < 5 * 60) return 'dinner';
    return 'weekend_meals';
  }
  if (cat === 'transport') {
    if (METRO.test(title) && !TAXI.test(title)) return 'metro';
    if (TAXI.test(title) && workday && min >= 9 * 60 + 30 && min <= 10 * 60 + 45) return 'office_commute';
    return 'rides';
  }
  if (cat === 'entertainment') {
    if (GAMING_LOUNGE.test(title)) return 'gaming_lounge';
    if (GAMES.test(title)) return 'games';
    if (SPORTS.test(title)) return 'sports';
    if (CINEMA.test(title)) return 'cinema';
    return null;
  }
  return null;
}
