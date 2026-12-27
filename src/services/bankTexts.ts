/**
 * Reads bank SMS and app alerts: balances (for Net worth), credits (salary → income) and debits
 * (for spotting subscriptions). Pure functions, so they can be tested without a phone.
 */

export type MoneyText = { at: number; src: string; text: string };
export type Ccy = 'AED' | 'INR' | 'USD';

export type BalanceEvent = { kind: 'balance'; at: number; bank: string; last4: string | null; currency: Ccy; amount: number };
export type CreditEvent = {
  kind: 'credit';
  at: number;
  bank: string;
  currency: Ccy;
  amount: number;
  salary: boolean;
  /** Who sent it, when the text says. */
  from: string | null;
};
/** `flag`: not everyday spending (own transfers, card bill payments, cash) — imported only if the user ticks it. */
export type DebitEvent = {
  kind: 'debit';
  at: number;
  bank: string;
  currency: Ccy;
  amount: number;
  merchant: string | null;
  flag: 'transfer' | 'card_payment' | 'atm' | 'loan' | null;
  /** "Credit Card ending 5735" → { type: 'credit', last4: '5735' }; null when the text doesn't say. */
  card?: { type: 'credit' | 'debit'; last4: string } | null;
  /** Read from the SMS inbox, or from an app's notification (which may repeat an SMS). */
  via?: 'sms' | 'app';
};
/** A shop giving money back for an earlier payment. */
export type RefundEvent = { kind: 'refund'; at: number; bank: string; currency: Ccy; amount: number; merchant: string | null; last4: string | null };
export type MoneyEvent = BalanceEvent | CreditEvent | DebitEvent | RefundEvent;

/** Sender or app name → bank. Order matters: longer names first. */
const BANKS: [RegExp, string][] = [
  [/emirates\s*islamic|emiratesislamic|\beibank\b|\bEI\s*SMS\b/i, 'Emirates Islamic'],
  [/emirates\s*nbd|emiratesnbd|\benbd\b/i, 'Emirates NBD'],
  [/\badcb\b/i, 'ADCB'],
  [/\badib\b/i, 'ADIB'],
  [/mashreq/i, 'Mashreq'],
  [/\bfab\b|first\s*abu\s*dhabi|bankfab/i, 'FAB'],
  [/\bdib\b|dubai\s*islamic/i, 'DIB'],
  [/rakbank|\brak\b/i, 'RAKBANK'],
  [/\bcbd\b|commercial\s*bank\s*of\s*dubai/i, 'CBD'],
  [/\bwio\b/i, 'Wio'],
  [/\bliv\b/i, 'Liv'],
  [/\bhsbc\b/i, 'HSBC'],
  [/citi/i, 'Citi'],
  [/hdfc/i, 'HDFC'],
  [/icici/i, 'ICICI'],
  [/\bsbi\b|sbiinb|sbipsg/i, 'SBI'],
  [/axis/i, 'Axis'],
  [/kotak/i, 'Kotak'],
  [/federal/i, 'Federal Bank'],
  [/\bidfc\b/i, 'IDFC First'],
  [/\byes\s*bank|yesbnk/i, 'Yes Bank'],
];

const OTP = /\b(otp|one[- ]time|verification code|passcode|do not share|login attempt)\b/i;
// Numbers start with a digit, so ", AED 12" isn't read as the number ",".
const MONEY = /(AED|INR|USD|Rs\.?|₹|Dhs?\.?)\s*(\d[\d,]*(?:\.\d{1,2})?)|(\d[\d,]*(?:\.\d{1,2})?)\s*(AED|INR|USD|Dhs?)\b/gi;
const BAL = /\b(?:avl\.?|avail(?:able)?\.?|current|closing|ledger|clear(?:ed)?)?\s*bal(?:ance)?\b[^\d\n]{0,25}?((?:AED|INR|USD|Rs\.?|₹|Dhs?\.?)\s*)?(\d[\d,]*(?:\.\d{1,2})?)\s*(AED|INR|USD)?/i;
/** "Available Bal in HDFC Bank A/c XX1234 as on …:19-DEC-26 is INR 89,077.30" — the amount comes after "is". */
const BAL_LATE = /\b(?:avl\.?|avail(?:able)?)\s*bal(?:ance)?\b.{0,80}?\bis\s+((?:AED|INR|USD|Rs\.?|₹)\s*)(\d[\d,]*(?:\.\d{1,2})?)()/i;
const CARD_NO = /\b(credit|debit|covered)\s+card\s+(?:ending|no\.?|number)?\s*(?:with|in)?\s*:?\s*[xX*]*(\d{4})\b/i;
const LAST4 = /(?:a\/c|acct|account|ac|card)\b[^\d\n]{0,18}?(?:x+|\*+|ending(?: with| in)?|no\.?)?\s*[xX*]*(\d{3,4})\b/i;
const CREDIT = /\b(credited|received|transferred to your account|deposited|has been added|credit of)\b/i;
/** "Refund Processed", "Purchase Reversed", "… has been refunded to your card account", "… has been reversed". */
const REFUND = /\brefund processed\b|\bpurchase reversed\b|\bhas been (?:refunded|reversed)\b/i;
const REFUND_SHOP = /\b(?:from|at)\s*:?\s+([A-Za-z0-9][A-Za-z0-9&'._*\- ]{1,40}?)(?=\s+(?:date|on your|has been)\b|\s*[,;:]|\s*$)/i;
const DEBIT = /\b(debited|spent|purchase|paid|payment of|withdrawn|charged|transaction of|txn of|used for|sent)\b/i;
/** Reminders, offers and failures mention money but aren't transactions. */
const NOT_TXN =
  /\b(due date|amt due|amount due|will be (deducted|debited)|scheduled for debit|to avoid|offer|cashback|apply|eligib|loan up to|failed|declined|insufficient|credit score|approved|unpaid|suspension|payment status|maintain (sufficient|balance)|low on balance|txn limit|will be discontinued)\b/i;
/** UPI "Sent … To NAME": a business name, or a person (then it's a transfer). */
const BUSINESS =
  /\b(ltd|limited|pvt|com|bank|finance|insurance|store|mart|market|services|solutions|technolog\w*|tech|india|google|netflix|amazon|flipkart|swiggy|zomato|jio|airtel|workspace|apple|spotify|youtube|recharge|electricity|bill|pay|restaurant|cafe|hotel|pharmacy|hospital|clinic)\b/i;
const CARD_PAYMENT = /\b(credit card|card)\s+(bill\s+)?payment\b|payment (received )?towards (your )?(credit )?card|receipt of your payment|\bcc payment\b|card dues/i;
const LOAN = /\b(loan install?ment|installment|instalment|instl_recovery|\bemi\b|home loan|housing loa|tabby|tamara|postpay|cashew)/i;
const ATM = /\batm\b|cash withdrawal|cash wdl/i;
const TRANSFER = /\b(transfer|trf|neft|imps|rtgs|remittance|sent to|own account)\b/i;
const SALARY = /\b(salary|sal\b|payroll|wps|wages)\b/i;
const MERCHANT =
  /\b(?:at|to|@|towards|info|merchant)\s*:?\s+([A-Za-z0-9][A-Za-z0-9&'._*\- ]{1,40}?)(?=\s+(?:on|using|via|with|for|from|ref|avl|available|card|is|was|has|dated|thru|through|by)\b|\s+\d{1,2}[/-]\d{1,2}|[.,;:]|\s*$)/i;

/** Who sent money: "transfer from NAME.", "from NAME on 02-12-26", "-TPT-3250-NAME.", "For IMPS -NAME- 6313…". */
const SENDER = [
  /\bfrom\s+(?:VPA\s+)?([A-Za-z0-9*][A-Za-z0-9 .*@&'_-]{1,40}?)(?=\s+on\s+\d|\s*\(|\.\s*(?:UPI|$)|\.?\s*$)/i,
  /-TPT-\d+-([A-Za-z][A-Za-z ]{1,40}?)(?=[.,]|$)/i,
  /\b(?:IMPS|NEFT|RTGS)\s*-\s*([A-Za-z][A-Za-z ]{1,40}?)\s*-/i,
];

export function bankOf(src: string, text: string): string | null {
  for (const [re, name] of BANKS) if (re.test(src)) return name;
  for (const [re, name] of BANKS) if (re.test(text)) return name;
  return null;
}

const toCcy = (s: string | undefined): Ccy | null => {
  if (!s) return null;
  const u = s.toUpperCase();
  if (u.startsWith('AED') || u.startsWith('DH')) return 'AED';
  if (u.startsWith('INR') || u.startsWith('RS') || s.includes('₹')) return 'INR';
  if (u.startsWith('USD')) return 'USD';
  return null;
};

const num = (s: string) => parseFloat(s.replace(/,/g, ''));

/** Every amount in the text with its position, e.g. "AED 1,250.00" → {at, currency, amount}. */
function amounts(text: string): { index: number; currency: Ccy; amount: number }[] {
  const out: { index: number; currency: Ccy; amount: number }[] = [];
  for (const m of text.matchAll(MONEY)) {
    const currency = toCcy(m[1] ?? m[4]);
    const amount = num(m[2] ?? m[3] ?? '');
    if (currency && amount > 0) out.push({ index: m.index ?? 0, currency, amount });
  }
  return out;
}

function tidyMerchant(m: string): string | null {
  const t = m
    .replace(/\s{2,}/g, ' ')
    .replace(/\b(llc|l\.l\.c|fze|fz|fzco|ltd|pvt|dubai|abu dhabi|uae|ae|in)\b\.?/gi, '')
    .replace(/[*_]+/g, ' ')
    .trim();
  return t.length >= 2 && !/^\d+$/.test(t) && !/^(your|the|a|an|card|account|a\/c)$/i.test(t) ? t : null;
}

/** What one bank message says: a balance, and a credit or a debit (a single text can carry both). */
export function parseMoneyText(t: MoneyText): MoneyEvent[] {
  const text = t.text.replace(/\s+/g, ' ').trim();
  if (!text || OTP.test(text)) return [];
  const bank = bankOf(t.src, text);
  const looksBanky = !!bank || /\b(a\/c|acct|account|card)\b/i.test(text);
  if (!looksBanky) return [];
  const name = bank ?? 'Bank';
  const out: MoneyEvent[] = [];
  const all = amounts(text);

  if (NOT_TXN.test(text)) return [];
  let b = text.match(BAL);
  if (!b || !(b[1] || b[3])) b = text.match(BAL_LATE) ?? b;
  let balIndex = -1;
  // A balance needs its currency next to it ("Avl bal: Rs 45,320"); "limit" is a card's credit line, not money held.
  if (b && (b[1] || b[3]) && !/\blimit\b/i.test(text.slice(Math.max(0, (b.index ?? 0) - 15), (b.index ?? 0) + b[0].length))) {
    const amount = num(b[2]!);
    const currency = toCcy(b[1]) ?? toCcy(b[3]) ?? all[0]?.currency ?? 'AED';
    if (amount >= 0 && Number.isFinite(amount)) {
      balIndex = (b.index ?? 0) + b[0].lastIndexOf(b[2]!);
      out.push({ kind: 'balance', at: t.at, bank: name, last4: text.match(LAST4)?.[1] ?? null, currency, amount });
    }
  }

  // The transaction amount is the first amount that isn't the balance.
  const tx = all.find((a) => balIndex < 0 || (Math.abs(a.index - balIndex) > 6 && !(a.index > balIndex - 12 && a.index < balIndex)));
  if (tx && REFUND.test(text)) {
    // Only a bank's word counts ("your deposit has been refunded" from a phone company isn't a card refund).
    if (bank) {
      const shop = text.match(REFUND_SHOP);
      const last4 = text.match(/\bcard\s+ending(?:\s+with)?\s*:?\s*(\d{4})\b/i)?.[1] ?? null;
      out.push({ kind: 'refund', at: t.at, bank, currency: tx.currency, amount: tx.amount, merchant: shop ? tidyMerchant(shop[1]!) : null, last4 });
    }
  } else if (tx && !/\bcredit refund of\b/i.test(text)) {
    // (A "credit refund … will be processed" notice is followed by the refund itself.)
    const isCredit = CREDIT.test(text) && !(DEBIT.test(text) && text.search(DEBIT) < text.search(CREDIT));
    if (isCredit) {
      const from = SENDER.map((re) => text.match(re)?.[1]?.trim()).find(Boolean) ?? null;
      out.push({ kind: 'credit', at: t.at, bank: name, currency: tx.currency, amount: tx.amount, salary: SALARY.test(text), from });
    } else if (DEBIT.test(text)) {
      // "…debited for Rs 2,000; JIO credited" (Indian UPI) names the payee after the semicolon.
      const m = text.match(MERCHANT) ?? text.match(/;\s*([A-Za-z0-9][A-Za-z0-9 .&'-]{1,30}?)\s+credited\b/i);
      const merchant = m ? tidyMerchant(m[1]!) : null;
      const toPerson = /\bsent\b/i.test(text) && !!merchant && !BUSINESS.test(merchant);
      const flag = CARD_PAYMENT.test(text)
        ? 'card_payment'
        : LOAN.test(text)
          ? 'loan'
          : ATM.test(text)
            ? 'atm'
            : TRANSFER.test(text) || toPerson
              ? 'transfer'
              : null;
      // Emirates Islamic writes "Credit Card Purchase … Card Ending: 6025".
      const c = text.match(CARD_NO) ?? (/credit card purchase/i.test(text) ? text.match(/()card ending:?\s*(\d{4})/i)?.map((x, k) => (k === 1 ? 'credit' : x)) : null) ?? null;
      const card = c ? { type: (/credit/i.test(c[1]!) ? 'credit' : 'debit') as 'credit' | 'debit', last4: c[2]! } : null;
      out.push({ kind: 'debit', at: t.at, bank: name, currency: tx.currency, amount: tx.amount, merchant, flag, card, via: t.src.includes('|') ? 'app' : 'sms' });
    }
  }
  return out;
}

export const parseMoneyTexts = (texts: MoneyText[]) => texts.flatMap(parseMoneyText);
