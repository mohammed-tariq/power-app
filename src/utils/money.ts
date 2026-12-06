import { getMoneyDisplay } from './moneyDisplay';

/** "AED 1,588" — whole dirhams unless there are fils. Avoids Intl for Hermes consistency. */
export function formatAed(n: number, withCurrency = true): string {
  const rounded = Math.round(n * 100) / 100;
  const [int, dec] = Math.abs(rounded).toFixed(rounded % 1 === 0 ? 0 : 2).split('.');
  const grouped = int!.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const sign = rounded < 0 ? '-' : '';
  const body = `${grouped}${dec ? `.${dec}` : ''}`;
  return withCurrency ? `${sign}AED ${body}` : `${sign}${body}`;
}

/** Lenient amount parse for text inputs ("1,250.5", "AED 40"). */
export function parseAmount(s: string): number {
  const n = parseFloat(s.replace(/,/g, '').replace(/[^\d.]/g, ''));
  return Number.isFinite(n) ? n : 0;
}

/**
 * Display amount in the currency picked on the Money screen (AED, or INR at the user's rate).
 * Stored values stay in AED; use formatAed where the AED figure itself matters (inputs, AI).
 */
export function formatMoney(aed: number, withCurrency = true): string {
  const { currency, inrPerAed } = getMoneyDisplay();
  if (currency === 'AED') return formatAed(aed, withCurrency);
  const inr = Math.round(aed * inrPerAed);
  const neg = inr < 0;
  // Indian grouping: 12,34,567
  const digits = String(Math.abs(inr));
  const last3 = digits.slice(-3);
  const rest = digits.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  const body = `${rest ? `${rest},` : ''}${last3}`;
  return `${neg ? '-' : ''}${withCurrency ? '₹' : ''}${body}`;
}
