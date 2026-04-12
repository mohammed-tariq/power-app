import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useState } from 'react';

const KEY_CURRENCY = '@power_money_display_currency';
const KEY_INR_PER_AED = '@power_money_inr_per_aed';

export type DisplayCurrency = 'AED' | 'INR';

const DEFAULT_INR_PER_AED = 22.5;

export function useMoneyDisplay() {
  const [displayCurrency, setDisplayCurrencyState] = useState<DisplayCurrency>('AED');
  const [inrPerAed, setInrPerAedState] = useState(DEFAULT_INR_PER_AED);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    void (async () => {
      const [c, r] = await Promise.all([
        AsyncStorage.getItem(KEY_CURRENCY),
        AsyncStorage.getItem(KEY_INR_PER_AED),
      ]);
      if (c === 'INR' || c === 'AED') setDisplayCurrencyState(c);
      if (r != null) {
        const n = parseFloat(r);
        if (!Number.isNaN(n) && n > 0) setInrPerAedState(n);
      }
      setLoaded(true);
    })();
  }, []);

  const setDisplayCurrency = useCallback(async (c: DisplayCurrency) => {
    setDisplayCurrencyState(c);
    await AsyncStorage.setItem(KEY_CURRENCY, c);
  }, []);

  const setInrPerAed = useCallback(async (n: number) => {
    setInrPerAedState(n);
    await AsyncStorage.setItem(KEY_INR_PER_AED, String(n));
  }, []);

  const formatAmountAed = useCallback(
    (amountAed: number) => {
      if (displayCurrency === 'AED') {
        try {
          return new Intl.NumberFormat('en-AE', { style: 'currency', currency: 'AED' }).format(amountAed);
        } catch {
          return `AED ${amountAed.toFixed(2)}`;
        }
      }
      const inr = amountAed * inrPerAed;
      try {
        return new Intl.NumberFormat('en-IN', {
          style: 'currency',
          currency: 'INR',
          minimumFractionDigits: 0,
          maximumFractionDigits: 2,
        }).format(inr);
      } catch {
        return `₹${inr.toFixed(2)}`;
      }
    },
    [displayCurrency, inrPerAed],
  );

  return {
    displayCurrency,
    setDisplayCurrency,
    inrPerAed,
    setInrPerAed,
    formatAmountAed,
    loaded,
  };
}
