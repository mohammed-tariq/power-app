import { useCallback, useSyncExternalStore } from 'react';

import { formatMoney } from '../utils/money';
import {
  getMoneyDisplay,
  setMoneyDisplay,
  subscribeMoneyDisplay,
  type DisplayCurrency,
} from '../utils/moneyDisplay';

export type { DisplayCurrency };

/** Subscribes a screen to the AED/INR display choice so it re-renders when it changes. */
export function useMoneyDisplay() {
  const { currency, inrPerAed } = useSyncExternalStore(subscribeMoneyDisplay, getMoneyDisplay);
  const setDisplayCurrency = useCallback((c: DisplayCurrency) => setMoneyDisplay({ currency: c }), []);
  const setInrPerAed = useCallback((n: number) => setMoneyDisplay({ inrPerAed: n }), []);
  return {
    displayCurrency: currency,
    setDisplayCurrency,
    inrPerAed,
    setInrPerAed,
    formatAmountAed: formatMoney,
    loaded: true,
  };
}
