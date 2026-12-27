import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { addMonths, differenceInCalendarMonths, format, parseISO, startOfMonth } from 'date-fns';

import { aiErrorMessage } from '../../ai/client';
import { getAiPrefs } from '../../ai/settings';
import { showToast } from '../../components/Dialog';
import { Button, Chip, Muted } from '../../components/ui';
import { DateField, Field, Sheet } from '../../components/ui/kit';
import { useDatabase } from '../../context/DatabaseContext';
import {
  addContribution,
  getAllContributions,
  getPurchaseGoals,
  type ContributionRow,
  type PriceCheck,
  type PurchaseGoalWithSaved,
  type PurchaseTiming,
} from '../../db/moneyRepos';
import {
  adviceKey,
  adviseSavings,
  checkPrice,
  getCachedAdvice,
  getFixedCosts,
  getIncome,
  getMonthlySaving,
  quickCheck,
  setFixedCosts,
  setIncome,
  setMonthlySaving,
  type FixedCost,
  type Income,
  type ItemAdvice,
  type ItemVerdict,
  type QuickCheck,
  type SavingsAdvice,
} from '../../services/savingsAdvisor';
import { ng } from '../../theme/nightGarden';
import { formatMoney, parseAmount } from '../../utils/money';
import { readyText, savingsPlan, type QueueItem, type SavingsPlan } from '../../utils/savings';

// ── Data ───────────────────────────────────────────────────────────────────

/** Everything Saving for needs: the list, the shared pot, the plan, and the AI's advice (refreshed when stale). */
export function useSavings() {
  const { db, ready, revision } = useDatabase();
  const [goals, setGoals] = useState<PurchaseGoalWithSaved[] | null>(null);
  const [deposits, setDeposits] = useState<ContributionRow[]>([]);
  const [monthly, setMonthly] = useState(0);
  const [income, setIncomeState] = useState<Income | null>(null);
  const [fixed, setFixed] = useState<FixedCost[]>([]);
  const [advice, setAdvice] = useState<SavingsAdvice | null>(null);
  const [thinking, setThinking] = useState(false);
  const asked = useRef<string | null>(null);

  const load = useCallback(async () => {
    if (!db) return;
    const [g, d, m, inc, adv, fx] = await Promise.all([
      getPurchaseGoals(db),
      getAllContributions(db),
      getMonthlySaving(),
      getIncome(),
      getCachedAdvice(),
      getFixedCosts(),
    ]);
    setFixed(fx);
    setGoals(g);
    setDeposits(d);
    setMonthly(m);
    setIncomeState(inc);
    setAdvice(adv);
  }, [db]);

  useEffect(() => {
    if (ready) void load();
  }, [ready, revision, load]);

  const plan = useMemo(() => (goals ? savingsPlan(goals, deposits, monthly) : null), [goals, deposits, monthly]);
  const key = plan ? adviceKey(plan, income, fixed) : null;
  const stale = !!plan && plan.queue.length > 0 && advice?.key !== key;

  const ask = useCallback(
    async (quiet = false) => {
      if (!db || !plan || !plan.queue.length) return;
      if ((await getAiPrefs()).demo) return;
      setThinking(true);
      try {
        setAdvice(await adviseSavings(db, plan, income));
      } catch (e) {
        if (!quiet) showToast(aiErrorMessage(e));
      } finally {
        setThinking(false);
      }
    },
    [db, plan, income],
  );

  // New or changed list: ask once per change, quietly.
  useEffect(() => {
    if (stale && key && asked.current !== key && !thinking) {
      asked.current = key;
      void ask(true);
    }
  }, [stale, key, thinking, ask]);

  const adviceFor = (id: string): ItemAdvice | null => advice?.items.find((x) => x.id === id) ?? null;

  return { goals, plan, monthly, income, fixed, advice, stale, thinking, ask, adviceFor, reload: load };
}

// ── What the AI says, in short ─────────────────────────────────────────────

export const VERDICT: Record<ItemVerdict, { label: string; warm: boolean }> = {
  now: { label: 'Buy now', warm: false },
  wait: { label: 'Wait', warm: false },
  stretch: { label: 'Stretch', warm: true },
  not_yet: { label: 'Not yet', warm: true },
};

const monthLabel = (ym: string) => {
  const d = parseISO(`${ym}-01`);
  return format(d, d.getFullYear() === new Date().getFullYear() ? 'MMM' : 'MMM yyyy');
};

/** The pill on a row: the AI's month when there is one, else the plan's own date. */
export function whenFor(q: QueueItem, a: ItemAdvice | null): { text: string; warm: boolean } {
  if (a) {
    if (a.verdict === 'now') return { text: 'Buy now', warm: false };
    if (a.verdict === 'not_yet') return { text: a.buy ? `Not before ${monthLabel(a.buy)}` : 'Not yet', warm: true };
    const m = a.buy ? monthLabel(a.buy) : readyText(q.ready);
    return { text: a.verdict === 'stretch' ? `${m} · stretch` : m, warm: a.verdict === 'stretch' };
  }
  if (q.ready === 'now') return { text: q.cooling ? 'Cooling off' : 'Ready', warm: false };
  return { text: q.ready ? readyText(q.ready) : 'Set monthly', warm: q.late };
}

/** "Buy in March" style headline for the item screen. */
export function buyHeadline(q: QueueItem, a: ItemAdvice | null): string {
  if (a?.verdict === 'now') return 'Buy now';
  if (a?.verdict === 'not_yet' && !a.buy) return 'Not yet';
  const ym = a?.buy ?? (q.ready && q.ready !== 'now' ? q.ready.slice(0, 7) : null);
  if (!ym) return q.ready === 'now' ? 'Ready to buy' : 'Set a monthly amount';
  const d = parseISO(`${ym}-01`);
  return `Buy in ${format(d, d.getFullYear() === new Date().getFullYear() ? 'MMMM' : 'MMMM yyyy')}`;
}

export function Pill({ text, warm }: { text: string; warm?: boolean }) {
  return (
    <View className="rounded-full px-2.5 py-[3px]" style={{ backgroundColor: warm ? ng.amberLine : ng.emeraldSoft }}>
      <Text className="font-inter-semibold text-[11.5px]" style={{ color: warm ? ng.amber : ng.emerald }} numberOfLines={1}>
        {text}
      </Text>
    </View>
  );
}

/** One dot per item along the months, amber when the AI calls it a stretch or the plan misses its date. */
export function Timeline({ items }: { items: { key: string; month: string | null; warm: boolean }[] }) {
  const now = startOfMonth(new Date());
  const offs = items.map((i) => (i.month ? Math.max(0, differenceInCalendarMonths(parseISO(`${i.month.slice(0, 7)}-01`), now)) : null));
  const span = Math.max(1, ...offs.map((o) => o ?? 0));
  const seen = new Set<number>();
  return (
    <View className="mt-2 h-7">
      <View className="absolute left-1 right-1 top-[5px] h-[2px] rounded-full bg-ng-line" />
      {items.map((it, k) => {
        const o = offs[k];
        if (o == null) return null;
        const pct = (o / span) * 100;
        const label = !seen.has(o);
        seen.add(o);
        return (
          <React.Fragment key={it.key}>
            <View
              className="absolute top-0 h-3 w-3 rounded-full border-2 border-ng-card"
              style={{ left: `${pct}%`, marginLeft: -6 + (pct === 0 ? 6 : pct === 100 ? -6 : 0), backgroundColor: it.warm ? ng.amber : ng.emerald }}
            />
            {label ? (
              <Text
                className="absolute top-[14px] font-inter text-[10.5px] text-ng-muted"
                style={{ left: `${pct}%`, marginLeft: pct === 0 ? 0 : pct === 100 ? -30 : -12 }}
              >
                {o === 0 ? 'Now' : format(addMonths(now, o), o > 11 ? 'MMM yy' : 'MMM')}
              </Text>
            ) : null}
          </React.Fragment>
        );
      })}
    </View>
  );
}

// ── Sheets ─────────────────────────────────────────────────────────────────

/** How much to put aside each month, with the dates moving as you type and the AI's view. */
export function MonthlySheet({
  visible,
  onClose,
  goals,
  plan,
  advice,
}: {
  visible: boolean;
  onClose: () => void;
  goals: PurchaseGoalWithSaved[];
  plan: SavingsPlan;
  advice: SavingsAdvice | null;
}) {
  const { bump } = useDatabase();
  const [text, setText] = useState('');
  useEffect(() => {
    if (visible) setText(plan.monthly ? String(plan.monthly) : advice?.monthly ? String(advice.monthly) : '');
  }, [visible, plan.monthly, advice?.monthly]);
  const amount = parseAmount(text);
  const preview = useMemo(() => savingsPlan(goals, [{ id: 'pot', goal_id: '', amount: plan.pot, at: 0, note: null }], amount), [goals, plan.pot, amount]);
  const picks = [...new Set([1000, 1500, 2000, advice?.monthly ?? 0, plan.onTimeMonthly].filter((n) => n > 0))].sort((a, b) => a - b);
  return (
    <Sheet visible={visible} onClose={onClose}>
      <Text className="font-display text-xl text-ng-ink">Each month</Text>
      <Field label="Put aside (AED)" value={text} onChangeText={setText} keyboardType="decimal-pad" placeholder="1,500" />
      <View className="flex-row flex-wrap gap-2">
        {picks.map((n) => (
          <Chip
            key={n}
            label={n === advice?.monthly ? `${formatMoney(n, false)} · AI pick` : n === preview.onTimeMonthly && n === plan.onTimeMonthly ? `${formatMoney(n, false)} · on time` : formatMoney(n, false)}
            selected={amount === n}
            onPress={() => setText(String(n))}
          />
        ))}
      </View>
      {advice?.summary ? (
        <View className="gap-1 rounded-2xl border border-ng-emerald-line bg-ng-card px-3.5 py-3">
          <Text className="font-inter-semibold text-[12px] text-ng-emerald">✦ AI</Text>
          <Text className="font-inter text-[13.5px] leading-5 text-ng-ink">{advice.summary}</Text>
        </View>
      ) : null}
      {preview.queue.length ? (
        <View className="gap-1.5">
          {preview.queue.map((q) => (
            <View key={q.goal.id} className="flex-row justify-between">
              <Text className="font-inter text-[13.5px] text-ng-ink" numberOfLines={1}>
                {q.goal.title}
              </Text>
              <Text className="font-inter text-[13px]" style={{ color: q.late ? ng.amber : ng.muted }}>
                {readyText(q.ready)}
                {q.late && q.goal.target_date ? ` · wanted ${format(parseISO(q.goal.target_date), 'MMM')}` : ''}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
      <Button
        label="Save"
        onPress={async () => {
          await setMonthlySaving(amount);
          bump();
          onClose();
        }}
      />
    </Sheet>
  );
}

/** What comes in, and what leaves every month before any spending (rent, family support). */
export function IncomeSheet({ visible, onClose, onSaved }: { visible: boolean; onClose: () => void; onSaved: () => void }) {
  const [salary, setSalary] = useState('');
  const [other, setOther] = useState('');
  const [fixed, setFixed] = useState<{ label: string; amount: string; currency: 'AED' | 'INR' }[]>([]);
  useEffect(() => {
    if (!visible) return;
    void getIncome().then((i) => {
      setSalary(i?.salary ? String(i.salary) : '');
      setOther(i?.other ? String(i.other) : '');
    });
    void getFixedCosts().then((f) => setFixed(f.map((x) => ({ label: x.label, amount: String(x.amount), currency: x.currency }))));
  }, [visible]);
  const edit = (k: number, patch: Partial<(typeof fixed)[number]>) => setFixed(fixed.map((x, j) => (j === k ? { ...x, ...patch } : x)));
  return (
    <Sheet visible={visible} onClose={onClose}>
      <Text className="font-display text-xl text-ng-ink">Your month</Text>
      <Field label="Take-home pay a month (AED)" value={salary} onChangeText={setSalary} keyboardType="decimal-pad" placeholder="10,000" />
      <Field label="Other income a month (optional)" value={other} onChangeText={setOther} keyboardType="decimal-pad" placeholder="0" />
      <Text className="pt-1 font-inter text-[13px] text-ng-muted">Fixed each month (not counted as spending)</Text>
      {fixed.map((f, k) => (
        <View key={k} className="flex-row items-end gap-2">
          <View className="flex-1">
            <Field label="What" value={f.label} onChangeText={(t) => edit(k, { label: t })} placeholder="Rent" />
          </View>
          <View className="w-24">
            <Field label="Amount" value={f.amount} onChangeText={(t) => edit(k, { amount: t })} keyboardType="decimal-pad" placeholder="0" />
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Currency" onPress={() => edit(k, { currency: f.currency === 'AED' ? 'INR' : 'AED' })} className="h-12 justify-center rounded-2xl border border-ng-line px-2.5">
            <Text className="font-inter-semibold text-[12.5px] text-ng-ink">{f.currency}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${f.label}`} onPress={() => setFixed(fixed.filter((_, j) => j !== k))} className="h-12 justify-center px-1">
            <Text className="font-inter text-[18px] text-ng-faint">×</Text>
          </Pressable>
        </View>
      ))}
      <Pressable accessibilityRole="button" onPress={() => setFixed([...fixed, { label: '', amount: '', currency: 'AED' }])} hitSlop={6}>
        <Text className="font-inter-semibold text-[13px] text-ng-emerald">+ Add a fixed cost</Text>
      </Pressable>
      <Button
        label="Save"
        disabled={parseAmount(salary) <= 0}
        onPress={async () => {
          await setIncome({ salary: parseAmount(salary), other: parseAmount(other) });
          await setFixedCosts(fixed.filter((f) => f.label.trim() && parseAmount(f.amount) > 0).map((f) => ({ label: f.label.trim(), amount: parseAmount(f.amount), currency: f.currency })));
          onSaved();
          onClose();
        }}
      />
    </Sheet>
  );
}

/** Money into the shared pot (filed under the first item; the plan spreads it top down). */
export function DepositSheet({ visible, onClose, plan }: { visible: boolean; onClose: () => void; plan: SavingsPlan }) {
  const { db, bump } = useDatabase();
  const [text, setText] = useState('');
  useEffect(() => {
    if (visible) setText('');
  }, [visible]);
  const target = plan.queue[0]?.goal ?? plan.someday[0];
  const add = async (n: number) => {
    if (!db || !target || n <= 0) return;
    await addContribution(db, target.id, n);
    bump();
    onClose();
    showToast(`${formatMoney(n)} saved`);
  };
  return (
    <Sheet visible={visible} onClose={onClose}>
      <Text className="font-display text-xl text-ng-ink">Add to savings</Text>
      <View className="flex-row flex-wrap gap-2">
        {[...new Set([250, 500, 1000, plan.monthly].filter((n) => n > 0))].map((n) => (
          <Chip key={n} label={formatMoney(n, false)} onPress={() => void add(n)} />
        ))}
      </View>
      <Field label="Other amount (AED)" value={text} onChangeText={setText} keyboardType="decimal-pad" placeholder="0" />
      <Button label="Add" disabled={parseAmount(text) <= 0} onPress={() => void add(parseAmount(text))} />
    </Sheet>
  );
}

// ── Add or edit an item ────────────────────────────────────────────────────

export type GoalDraft = {
  title: string;
  price: number;
  timing: PurchaseTiming;
  target_date: string | null;
  need: boolean | null;
  notes: string | null;
  price_check: PriceCheck | null;
};

const TIMING: { key: PurchaseTiming; label: string }[] = [
  { key: 'asap', label: 'Soon' },
  { key: 'date', label: 'By a date' },
  { key: 'someday', label: 'Someday' },
];

/** Name, price (or find it), when, need or want, and a quick AI check before it goes on the list. */
export function GoalSheet({
  visible,
  onClose,
  onSave,
  initial,
  plan,
}: {
  visible: boolean;
  onClose: () => void;
  onSave: (d: GoalDraft) => void | Promise<void>;
  initial?: GoalDraft | null;
  plan: SavingsPlan | null;
}) {
  const { db } = useDatabase();
  const [title, setTitle] = useState('');
  const [price, setPrice] = useState('');
  const [timing, setTiming] = useState<PurchaseTiming>('asap');
  const [date, setDate] = useState<string | null>(null);
  const [need, setNeed] = useState<boolean | null>(null);
  const [why, setWhy] = useState('');
  const [found, setFound] = useState<PriceCheck | null>(null);
  const [finding, setFinding] = useState(false);
  const [check, setCheck] = useState<QuickCheck | 'busy' | null>(null);

  useEffect(() => {
    if (!visible) return;
    setTitle(initial?.title ?? '');
    setPrice(initial?.price ? String(initial.price) : '');
    setTiming(initial?.timing === 'whenever' ? 'asap' : (initial?.timing ?? 'asap'));
    setDate(initial?.target_date ?? format(addMonths(new Date(), 6), 'yyyy-MM-dd'));
    setNeed(initial?.need ?? null);
    setWhy(initial?.notes ?? '');
    setFound(initial?.price_check ?? null);
    setCheck(null);
  }, [visible, initial]);

  const amount = parseAmount(price);

  const find = async () => {
    if (!title.trim()) return showToast('Type what you want to buy first');
    setFinding(true);
    try {
      const c = await checkPrice(title.trim());
      setFound(c);
      if (c.best) setPrice(String(c.best));
      else showToast('No UAE price found. Type it in.');
    } catch (e) {
      showToast(aiErrorMessage(e));
    } finally {
      setFinding(false);
    }
  };

  // A quick AI view once there's a name and a price (new items only).
  useEffect(() => {
    if (!visible || initial || !db || !plan || !title.trim() || amount <= 0 || timing === 'someday') return;
    const t = setTimeout(() => {
      setCheck('busy');
      void getIncome()
        .then((inc) => quickCheck(db, plan, inc, { title: title.trim(), price: amount, need, wantedBy: timing === 'date' ? date : null }))
        .then(setCheck)
        .catch(() => setCheck(null));
    }, 1200);
    return () => clearTimeout(t);
  }, [visible, initial, db, plan, title, amount, need, timing, date]);

  const ok = title.trim() && (amount > 0 || timing === 'someday');
  return (
    <Sheet visible={visible} onClose={onClose}>
      <Text className="font-display text-xl text-ng-ink">{initial ? 'Edit' : 'Add'}</Text>
      <Field label="What do you want to buy?" value={title} onChangeText={setTitle} placeholder="MacBook Air" autoFocus={!initial} />
      <View className="flex-row items-end gap-2">
        <View className="flex-1">
          <Field label="Price (AED)" value={price} onChangeText={setPrice} keyboardType="decimal-pad" placeholder={timing === 'someday' ? 'Later' : '4,999'} />
        </View>
        <Pressable accessibilityRole="button" onPress={() => void find()} className="h-12 justify-center rounded-2xl border border-ng-emerald-line px-3.5 active:opacity-70">
          {finding ? <ActivityIndicator color={ng.emerald} size="small" /> : <Text className="font-inter-semibold text-[13px] text-ng-emerald">Find price</Text>}
        </Pressable>
      </View>
      {found?.stores.length ? (
        <Muted className="-mt-1 text-xs">
          {found.product ?? title} · lowest at {found.stores[0]!.store}
        </Muted>
      ) : null}
      <View className="flex-row flex-wrap gap-2">
        {TIMING.map((t) => (
          <Chip key={t.key} label={t.label} selected={timing === t.key} onPress={() => setTiming(t.key)} />
        ))}
      </View>
      {timing === 'date' ? <DateField label="Want it by" value={date} onChange={setDate} minimumDate={new Date()} /> : null}
      <View className="flex-row gap-2">
        <Chip label="Need" selected={need === true} onPress={() => setNeed(need === true ? null : true)} />
        <Chip label="Want" selected={need === false} onPress={() => setNeed(need === false ? null : false)} />
      </View>
      <Field label="Why (optional)" value={why} onChangeText={setWhy} placeholder="Battery dies by 3pm" />
      {check ? (
        <View
          className="flex-row items-center gap-2 rounded-2xl border bg-ng-card px-3.5 py-3"
          style={{ borderColor: check !== 'busy' && VERDICT[check.verdict].warm ? ng.amberLine : ng.emeraldLine }}
        >
          <Text className="font-inter-semibold text-[12px]" style={{ color: check !== 'busy' && VERDICT[check.verdict].warm ? ng.amber : ng.emerald }}>
            ✦
          </Text>
          {check === 'busy' ? (
            <Muted className="flex-1 text-[13px]">Checking with your money…</Muted>
          ) : (
            <>
              <Text className="flex-1 font-inter text-[13.5px] text-ng-ink">{check.line}</Text>
              <Pill text={VERDICT[check.verdict].label} warm={VERDICT[check.verdict].warm} />
            </>
          )}
        </View>
      ) : null}
      <Button
        label={initial ? 'Save' : 'Add'}
        disabled={!ok}
        variant={ok ? 'primary' : 'subtle'}
        onPress={() =>
          void onSave({
            title: title.trim(),
            price: amount,
            timing: timing === 'someday' || amount <= 0 ? 'someday' : timing,
            target_date: timing === 'date' ? date : null,
            need,
            notes: why.trim() || null,
            price_check: found,
          })
        }
      />
    </Sheet>
  );
}
