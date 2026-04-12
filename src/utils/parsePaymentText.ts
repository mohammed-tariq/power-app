/**
 * Try to extract an amount from payment notification text (AED / common patterns).
 */
export function parseAmountFromPaymentText(combined: string): number | null {
  const t = combined.replace(/\u00a0/g, ' ').trim();
  if (!t) return null;

  const patterns: RegExp[] = [
    /(?:AED|د\.إ|DH)\s*([\d]{1,3}(?:,\d{3})*(?:\.\d{1,2})?|[\d]+(?:\.\d{1,2})?)/i,
    /([\d]{1,3}(?:,\d{3})*(?:\.\d{1,2})?|[\d]+(?:\.\d{1,2})?)\s*(?:AED|د\.إ)/i,
    /\b(?:USD|EUR)\s*([\d]+(?:\.\d{1,2})?)/i,
    /\b([\d]+(?:\.\d{1,2})?)\s*(?:USD|EUR)\b/i,
    /(?:paid|sent|charged|debited|spent)[^\d]{0,24}([\d]{1,3}(?:,\d{3})*(?:\.\d{1,2})?|[\d]+(?:\.\d{1,2})?)/i,
  ];

  for (const re of patterns) {
    const m = t.match(re);
    if (m?.[1]) {
      const raw = m[1].replace(/,/g, '');
      const n = parseFloat(raw);
      if (!Number.isNaN(n) && n > 0 && n < 1_000_000_000) return n;
    }
  }

  const loose = t.match(/\b(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)\b/);
  if (loose?.[1]) {
    const n = parseFloat(loose[1].replace(/,/g, ''));
    if (!Number.isNaN(n) && n > 0 && n < 1_000_000_000) return n;
  }
  return null;
}
