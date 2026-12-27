import * as Crypto from 'expo-crypto';
import { addDays, format } from 'date-fns';
import type { SQLiteDatabase } from 'expo-sqlite';

// ── Purchase goals ───────────────────────────────────────────────────────

export type PurchaseGoalStatus = 'saving' | 'bought' | 'dropped';

/** Roughly when: ASAP and "when I can" just queue; "date" has a target; "someday" waits off the plan. */
export type PurchaseTiming = 'asap' | 'date' | 'whenever' | 'someday';

/** The last web price check, kept on the goal. */
export type PriceCheck = { at: number; product: string | null; best: number | null; stores: { store: string; price: number }[] };

export type PurchaseGoalRow = {
  id: string;
  title: string;
  price: number;
  /** yyyy-MM-dd, when you plan to buy */
  target_date: string | null;
  link: string | null;
  notes: string | null;
  status: PurchaseGoalStatus;
  /** Place in the queue (lower first); null for old rows, which sort by created_at. */
  sort_order: number | null;
  timing: PurchaseTiming;
  /** 1 need, 0 want, null not said. */
  need: number | null;
  /** JSON PriceCheck. */
  price_check: string | null;
  /** Price alert: tell the user when a check finds it below this (AED). */
  watch_below: number | null;
  /** Big purchases wait a few days before "buy" is suggested (yyyy-MM-dd). */
  cool_off_until: string | null;
  bought_at: number | null;
  created_at: number;
  updated_at: number;
};

export type PurchaseGoalWithSaved = PurchaseGoalRow & { saved: number };

/** Purchases above this get a cooling-off week before you're nudged to buy. */
export const COOL_OFF_THRESHOLD_AED = 300;
const COOL_OFF_DAYS = 7;

export async function getPurchaseGoals(db: SQLiteDatabase): Promise<PurchaseGoalWithSaved[]> {
  return db.getAllAsync<PurchaseGoalWithSaved>(
    `SELECT g.*, COALESCE((SELECT SUM(amount) FROM purchase_contributions c WHERE c.goal_id = g.id), 0) AS saved
     FROM purchase_goals g
     ORDER BY CASE g.status WHEN 'saving' THEN 0 WHEN 'bought' THEN 1 ELSE 2 END, COALESCE(g.sort_order, g.created_at) ASC, g.created_at ASC`,
  );
}

export async function insertPurchaseGoal(
  db: SQLiteDatabase,
  input: {
    title: string;
    price: number;
    target_date?: string | null;
    link?: string | null;
    notes?: string | null;
    saved?: number;
    timing?: PurchaseTiming;
    need?: boolean | null;
    price_check?: PriceCheck | null;
  },
): Promise<string> {
  const id = Crypto.randomUUID();
  const t = Date.now();
  const coolOff = input.price > COOL_OFF_THRESHOLD_AED ? format(addDays(new Date(), COOL_OFF_DAYS), 'yyyy-MM-dd') : null;
  // New items join the end of the queue.
  const last = await db.getFirstAsync<{ m: number | null }>("SELECT MAX(COALESCE(sort_order, created_at)) AS m FROM purchase_goals WHERE status = 'saving'");
  const order = Math.max(t, (last?.m ?? 0) + 1);
  await db.runAsync(
    `INSERT INTO purchase_goals (id, title, price, target_date, link, notes, status, cool_off_until, sort_order, timing, need, price_check, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 'saving', ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      input.title,
      input.price,
      input.timing === 'date' || !input.timing ? (input.target_date ?? null) : null,
      input.link ?? null,
      input.notes ?? null,
      coolOff,
      order,
      input.timing ?? (input.target_date ? 'date' : 'whenever'),
      input.need == null ? null : input.need ? 1 : 0,
      input.price_check ? JSON.stringify(input.price_check) : null,
      t,
      t,
    ],
  );
  if (input.saved && input.saved > 0) await addContribution(db, id, input.saved, 'Already saved');
  return id;
}

export async function updatePurchaseGoal(
  db: SQLiteDatabase,
  id: string,
  patch: Partial<Pick<PurchaseGoalRow, 'title' | 'price' | 'target_date' | 'link' | 'notes' | 'status' | 'sort_order' | 'timing' | 'need' | 'price_check' | 'watch_below'>>,
): Promise<void> {
  const cur = await db.getFirstAsync<PurchaseGoalRow>('SELECT * FROM purchase_goals WHERE id = ?', [id]);
  if (!cur) return;
  const n = { ...cur, ...patch };
  // A big price set later still gets its cooling-off week.
  const coolOff = !cur.cool_off_until && n.price > COOL_OFF_THRESHOLD_AED ? format(addDays(new Date(), COOL_OFF_DAYS), 'yyyy-MM-dd') : cur.cool_off_until;
  await db.runAsync(
    `UPDATE purchase_goals SET title = ?, price = ?, target_date = ?, link = ?, notes = ?, status = ?, bought_at = ?, sort_order = ?, timing = ?, need = ?,
       price_check = ?, watch_below = ?, cool_off_until = ?, updated_at = ? WHERE id = ?`,
    [
      n.title,
      n.price,
      n.target_date,
      n.link,
      n.notes,
      n.status,
      n.status === 'bought' ? (cur.bought_at ?? Date.now()) : null,
      n.sort_order,
      n.timing ?? 'date',
      n.need,
      n.price_check,
      n.watch_below ?? null,
      coolOff,
      Date.now(),
      id,
    ],
  );
}

/** Saves a new queue order (ids first to last). */
export async function reorderPurchaseGoals(db: SQLiteDatabase, ids: string[]): Promise<void> {
  const t = Date.now();
  for (let k = 0; k < ids.length; k++) await db.runAsync('UPDATE purchase_goals SET sort_order = ?, updated_at = ? WHERE id = ?', [k + 1, t, ids[k]!]);
}

/** Every deposit ever made (one shared pot); bought items take their price back out of it. */
export async function getAllContributions(db: SQLiteDatabase): Promise<ContributionRow[]> {
  return db.getAllAsync<ContributionRow>('SELECT * FROM purchase_contributions ORDER BY at DESC');
}

export async function deletePurchaseGoal(db: SQLiteDatabase, id: string): Promise<void> {
  // Deposits belong to the shared pot: hand them to another goal so they aren't lost with this one.
  const other = await db.getFirstAsync<{ id: string }>('SELECT id FROM purchase_goals WHERE id != ? ORDER BY CASE status WHEN \'saving\' THEN 0 ELSE 1 END LIMIT 1', [id]);
  if (other) {
    await db.runAsync('UPDATE purchase_contributions SET goal_id = ? WHERE goal_id = ?', [other.id, id]);
    // A bought item's price came out of the pot; keep it out once the item itself is gone.
    const cur = await db.getFirstAsync<PurchaseGoalRow>('SELECT * FROM purchase_goals WHERE id = ?', [id]);
    if (cur?.status === 'bought') await addContribution(db, other.id, -cur.price, `Spent on ${cur.title}`);
  }
  await db.runAsync('DELETE FROM purchase_goals WHERE id = ?', [id]);
}

export async function addContribution(db: SQLiteDatabase, goalId: string, amount: number, note: string | null = null): Promise<string> {
  const id = Crypto.randomUUID();
  await db.runAsync('INSERT INTO purchase_contributions (id, goal_id, amount, at, note) VALUES (?, ?, ?, ?, ?)', [
    id,
    goalId,
    amount,
    Date.now(),
    note,
  ]);
  await db.runAsync('UPDATE purchase_goals SET updated_at = ? WHERE id = ?', [Date.now(), goalId]);
  return id;
}

export type ContributionRow = { id: string; goal_id: string; amount: number; at: number; note: string | null };

export async function getContributions(db: SQLiteDatabase, goalId: string): Promise<ContributionRow[]> {
  return db.getAllAsync<ContributionRow>('SELECT * FROM purchase_contributions WHERE goal_id = ? ORDER BY at DESC', [goalId]);
}

// ── Debts & loans ────────────────────────────────────────────────────────

/** i_owe: I owe a person. owed_to_me: a person owes me. loan: bank/finance loan I'm repaying. */
export type DebtKind = 'i_owe' | 'owed_to_me' | 'loan';

export type DebtRow = {
  id: string;
  kind: DebtKind;
  person: string;
  title: string | null;
  principal: number;
  currency: string;
  due_date: string | null;
  interest_rate: number | null;
  monthly_payment: number | null;
  notes: string | null;
  status: 'open' | 'settled';
  created_at: number;
  updated_at: number;
};

export type DebtWithPaid = DebtRow & { paid: number };

export async function getDebts(db: SQLiteDatabase): Promise<DebtWithPaid[]> {
  return db.getAllAsync<DebtWithPaid>(
    `SELECT d.*, COALESCE((SELECT SUM(amount) FROM debt_payments p WHERE p.debt_id = d.id), 0) AS paid
     FROM debts d
     ORDER BY CASE d.status WHEN 'open' THEN 0 ELSE 1 END, COALESCE(d.due_date, '9999') ASC, d.created_at DESC`,
  );
}

export async function insertDebt(
  db: SQLiteDatabase,
  input: {
    kind: DebtKind;
    person: string;
    principal: number;
    title?: string | null;
    due_date?: string | null;
    interest_rate?: number | null;
    monthly_payment?: number | null;
    notes?: string | null;
  },
): Promise<string> {
  const id = Crypto.randomUUID();
  const t = Date.now();
  await db.runAsync(
    `INSERT INTO debts (id, kind, person, title, principal, currency, due_date, interest_rate, monthly_payment, notes, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'AED', ?, ?, ?, ?, 'open', ?, ?)`,
    [
      id,
      input.kind,
      input.person,
      input.title ?? null,
      input.principal,
      input.due_date ?? null,
      input.interest_rate ?? null,
      input.monthly_payment ?? null,
      input.notes ?? null,
      t,
      t,
    ],
  );
  return id;
}

export async function updateDebt(
  db: SQLiteDatabase,
  id: string,
  patch: Partial<Pick<DebtRow, 'person' | 'title' | 'principal' | 'due_date' | 'interest_rate' | 'monthly_payment' | 'notes' | 'status'>>,
): Promise<void> {
  const cur = await db.getFirstAsync<DebtRow>('SELECT * FROM debts WHERE id = ?', [id]);
  if (!cur) return;
  const n = { ...cur, ...patch };
  await db.runAsync(
    `UPDATE debts SET person = ?, title = ?, principal = ?, due_date = ?, interest_rate = ?, monthly_payment = ?, notes = ?, status = ?, updated_at = ? WHERE id = ?`,
    [n.person, n.title, n.principal, n.due_date, n.interest_rate, n.monthly_payment, n.notes, n.status, Date.now(), id],
  );
}

export async function deleteDebt(db: SQLiteDatabase, id: string): Promise<void> {
  await db.runAsync('DELETE FROM debts WHERE id = ?', [id]);
}

/** Records a repayment; settles the debt automatically once fully paid. */
export async function addDebtPayment(db: SQLiteDatabase, debtId: string, amount: number, note: string | null = null): Promise<string> {
  const id = Crypto.randomUUID();
  await db.runAsync('INSERT INTO debt_payments (id, debt_id, amount, at, note) VALUES (?, ?, ?, ?, ?)', [id, debtId, amount, Date.now(), note]);
  const d = await db.getFirstAsync<{ principal: number; paid: number }>(
    'SELECT principal, (SELECT COALESCE(SUM(amount), 0) FROM debt_payments WHERE debt_id = ?) AS paid FROM debts WHERE id = ?',
    [debtId, debtId],
  );
  const settled = d && d.paid >= d.principal - 0.005;
  await db.runAsync('UPDATE debts SET status = ?, updated_at = ? WHERE id = ?', [settled ? 'settled' : 'open', Date.now(), debtId]);
  return id;
}

export type DebtPaymentRow = { id: string; debt_id: string; amount: number; at: number; note: string | null };

export async function getDebtPayments(db: SQLiteDatabase, debtId: string): Promise<DebtPaymentRow[]> {
  return db.getAllAsync<DebtPaymentRow>('SELECT * FROM debt_payments WHERE debt_id = ? ORDER BY at DESC', [debtId]);
}

// ── Net worth: what you own ──────────────────────────────────────────────

export type AssetKind = 'bank' | 'cash' | 'gold' | 'investment' | 'property' | 'other';
export type AssetCurrency = 'AED' | 'INR';

export type AssetRow = {
  id: string;
  name: string;
  kind: AssetKind;
  /** In `currency`; converted to AED with the user's INR rate for totals. */
  amount: number;
  currency: AssetCurrency;
  notes: string | null;
  /** Set when bank alerts keep this balance up to date ("Emirates NBD|AED"). */
  source: string | null;
  /** Time of the alert the balance came from. */
  auto_at: number | null;
  created_at: number;
  updated_at: number;
};

/** Creates or updates the account a bank alert's balance belongs to; older alerts never overwrite newer ones. */
export async function upsertAlertBalance(
  db: SQLiteDatabase,
  e: { source: string; name: string; currency: AssetCurrency; amount: number; at: number },
): Promise<'new' | 'updated' | 'stale'> {
  const cur = await db.getFirstAsync<AssetRow>('SELECT * FROM assets WHERE source = ?', [e.source]);
  const t = Date.now();
  if (!cur) {
    await db.runAsync(
      'INSERT INTO assets (id, name, kind, amount, currency, notes, source, auto_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [Crypto.randomUUID(), e.name, 'bank', e.amount, e.currency, 'Updated from bank alerts', e.source, e.at, t, t],
    );
    return 'new';
  }
  if ((cur.auto_at ?? 0) >= e.at) return 'stale';
  await db.runAsync('UPDATE assets SET amount = ?, auto_at = ?, updated_at = ? WHERE id = ?', [e.amount, e.at, t, cur.id]);
  return 'updated';
}

export async function getAssets(db: SQLiteDatabase): Promise<AssetRow[]> {
  return db.getAllAsync<AssetRow>('SELECT * FROM assets ORDER BY created_at ASC');
}

export async function insertAsset(
  db: SQLiteDatabase,
  input: { name: string; kind: AssetKind; amount: number; currency: AssetCurrency; notes?: string | null },
): Promise<string> {
  const id = Crypto.randomUUID();
  const t = Date.now();
  await db.runAsync(
    'INSERT INTO assets (id, name, kind, amount, currency, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    [id, input.name, input.kind, input.amount, input.currency, input.notes ?? null, t, t],
  );
  return id;
}

export async function updateAsset(
  db: SQLiteDatabase,
  id: string,
  patch: Partial<Pick<AssetRow, 'name' | 'kind' | 'amount' | 'currency' | 'notes'>>,
): Promise<void> {
  const cur = await db.getFirstAsync<AssetRow>('SELECT * FROM assets WHERE id = ?', [id]);
  if (!cur) return;
  const n = { ...cur, ...patch };
  await db.runAsync('UPDATE assets SET name = ?, kind = ?, amount = ?, currency = ?, notes = ?, updated_at = ? WHERE id = ?', [
    n.name,
    n.kind,
    n.amount,
    n.currency,
    n.notes,
    Date.now(),
    id,
  ]);
}

export async function deleteAsset(db: SQLiteDatabase, id: string): Promise<void> {
  await db.runAsync('DELETE FROM assets WHERE id = ?', [id]);
}

export type NetWorth = {
  assets: AssetRow[];
  /** Everything below is in AED. */
  assetsTotal: number;
  owedToMe: number;
  iOwe: number;
  loans: number;
  own: number;
  owe: number;
  net: number;
  /** Set aside for savings goals; already inside the accounts, so not added again. */
  savingsSetAside: number;
};

export async function getNetWorth(db: SQLiteDatabase, inrPerAed: number): Promise<NetWorth> {
  const [assets, ds, goals] = await Promise.all([getAssets(db), getDebts(db), getPurchaseGoals(db)]);
  const toAed = (a: AssetRow) => (a.currency === 'INR' ? a.amount / inrPerAed : a.amount);
  const assetsTotal = assets.reduce((t, a) => t + toAed(a), 0);
  const left = (k: DebtKind) =>
    ds.filter((d) => d.kind === k && d.status === 'open').reduce((t, d) => t + Math.max(0, d.principal - d.paid), 0);
  const owedToMe = left('owed_to_me');
  const iOwe = left('i_owe');
  const loans = left('loan');
  const own = assetsTotal + owedToMe;
  const owe = iOwe + loans;
  const savingsSetAside = goals.filter((g) => g.status === 'saving').reduce((t, g) => t + g.saved, 0);
  return { assets, assetsTotal, owedToMe, iOwe, loans, own, owe, net: own - owe, savingsSetAside };
}
