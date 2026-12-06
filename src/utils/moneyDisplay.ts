import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Which currency money screens show. Amounts are always stored in AED; INR is a display
 * conversion at the user's own rate. Module-level so formatMoney() stays a plain function.
 */

export const KEY_CURRENCY = '@power_money_display_currency';
export const KEY_INR_PER_AED = '@power_money_inr_per_aed';

export type DisplayCurrency = 'AED' | 'INR';
export type MoneyDisplay = { currency: DisplayCurrency; inrPerAed: number };

export const DEFAULT_INR_PER_AED = 22.5;

let state: MoneyDisplay = { currency: 'AED', inrPerAed: DEFAULT_INR_PER_AED };
const listeners = new Set<() => void>();

const emit = () => listeners.forEach((l) => l());

export const getMoneyDisplay = () => state;

export function subscribeMoneyDisplay(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** Reads the saved choice (on launch, and after a sync brings one from another phone). */
export async function loadMoneyDisplay(): Promise<void> {
  const [c, r] = await Promise.all([AsyncStorage.getItem(KEY_CURRENCY), AsyncStorage.getItem(KEY_INR_PER_AED)]);
  const rate = r != null ? parseFloat(r) : NaN;
  const next: MoneyDisplay = {
    currency: c === 'INR' ? 'INR' : 'AED',
    inrPerAed: Number.isFinite(rate) && rate > 0 ? rate : DEFAULT_INR_PER_AED,
  };
  if (next.currency !== state.currency || next.inrPerAed !== state.inrPerAed) {
    state = next;
    emit();
  }
}

export async function setMoneyDisplay(patch: Partial<MoneyDisplay>): Promise<void> {
  state = { ...state, ...patch };
  emit();
  await AsyncStorage.multiSet([
    [KEY_CURRENCY, state.currency],
    [KEY_INR_PER_AED, String(state.inrPerAed)],
  ]);
}
