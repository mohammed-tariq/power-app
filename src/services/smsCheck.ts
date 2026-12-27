import type { SQLiteDatabase } from 'expo-sqlite';

import { showAlert, showToast } from '../components/Dialog';
import { formatMoney } from '../utils/money';
import { refreshFromSms } from './autoLog';

/**
 * Reads the last week of bank SMS, logs what's clear, then says what it found in a popup
 * (Money's pull to refresh and the "Bank SMS" tile on Today).
 */
export async function checkSmsWithPopup(db: SQLiteDatabase, opts: { onChange: () => void; onReview: () => void }): Promise<void> {
  const r = await refreshFromSms(db).catch(() => null);
  if (r === 'denied') return showToast('Allow SMS access to read your bank messages');
  if (!r || r === 'unavailable') return;
  if (r.logged || r.review || r.transfers.length || r.refunds.length || r.accounts) opts.onChange();
  const lines = [
    r.loggedItems.length
      ? `Logged ${r.loggedItems.length}: ${r.loggedItems
          .slice(0, 4)
          .map((p) => `${p.title} ${formatMoney(p.amount)}`)
          .join(', ')}${r.loggedItems.length > 4 ? '…' : ''}`
      : null,
    r.logged > r.loggedItems.length ? `${r.logged - r.loggedItems.length} loan instalment recorded in Debts` : null,
    r.reviewItems.length
      ? `${r.reviewItems.length} need a look: ${r.reviewItems
          .map((p) => `${p.title} ${formatMoney(p.amount)}`)
          .slice(0, 3)
          .join(', ')}`
      : null,
    r.refunds.length ? `Refunded and taken off: ${r.refunds.map((x) => `${x.title} ${formatMoney(x.amount)}`).join(', ')}` : null,
    r.transfers.length
      ? `${r.transfers.length} transfer${r.transfers.length > 1 ? 's' : ''} to explain: ${r.transfers
          .map((t) => `${t.dir === 'out' ? 'to' : 'from'} ${t.person ?? 'someone'} ${formatMoney(t.amount)}`)
          .slice(0, 3)
          .join(', ')}`
      : null,
    r.accounts ? `${r.accounts} bank balance${r.accounts > 1 ? 's' : ''} updated` : null,
  ].filter(Boolean);
  if (!lines.length) return showToast('No new payments in your messages');
  showAlert('From your messages', lines.join('\n\n'), [...(r.reviewItems.length || r.transfers.length ? [{ text: 'Review', onPress: opts.onReview }] : []), { text: 'OK' }]);
}
