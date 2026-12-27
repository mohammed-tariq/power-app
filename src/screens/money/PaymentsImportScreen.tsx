import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { format, startOfMonth, subMonths } from 'date-fns';

import { showToast } from '../../components/Dialog';
import { Button, Card, Chip, Muted, Screen } from '../../components/ui';
import { Sheet, StackHeader } from '../../components/ui/kit';
import { useDatabase } from '../../context/DatabaseContext';
import { EXPENSE_CATEGORIES, labelForCategoryId } from '../../data/expenseCategories';
import { getAutoLogSince, startAutoLog } from '../../services/autoLog';
import { categorize, findNewPayments, getSharedCards, importPayments, setSharedCard, skipPayments, type NewPayment, type SharedCard } from '../../services/expenseImport';
import { getBankDebits, getLastScan, scanSms } from '../../services/moneyAuto';
import { TransfersCard } from './TransfersCard';
import { ng } from '../../theme/nightGarden';
import { formatMoney } from '../../utils/money';
import { useMoneyDisplay } from '../../hooks/useMoneyDisplay';

const RANGES = [
  { key: 'month', label: 'This month', since: () => startOfMonth(new Date()).getTime() },
  { key: 'last', label: 'Since last month', since: () => startOfMonth(subMonths(new Date(), 1)).getTime() },
  { key: 'six', label: '6 months', since: () => subMonths(new Date(), 6).getTime() },
] as const;

const FLAG: Record<string, string> = { transfer: 'Transfer', card_payment: 'Card bill, not spending', atm: 'Cash', loan: 'Loan payment, not spending' };

/** Payments from bank SMS that aren't in Money yet: tick what to add; nothing is logged twice. */
export function PaymentsImportScreen() {
  useMoneyDisplay();
  const navigation = useNavigation();
  const { db, ready, bump } = useDatabase();
  const [range, setRange] = useState<(typeof RANGES)[number]['key']>('last');
  const [items, setItems] = useState<NewPayment[] | null>(null);
  const [logged, setLogged] = useState(0);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<'scan' | 'load' | 'add' | null>(null);
  const [scanned, setScanned] = useState<number | null>(null);
  const [editing, setEditing] = useState<NewPayment | null>(null);

  const load = useCallback(async () => {
    if (!db) return;
    setBusy('load');
    try {
      const since = RANGES.find((r) => r.key === range)!.since();
      const { fresh, alreadyLogged } = await findNewPayments(db, since);
      // Recent transfers are asked about in their own card, not ticked here.
      const from = await getAutoLogSince();
      const labelled = await categorize(fresh.filter((p) => !(p.flag === 'transfer' && from && p.at >= from)));
      setItems(labelled);
      setLogged(alreadyLogged);
      setPicked(new Set(labelled.filter((p) => p.suggested).map((p) => p.key)));
    } finally {
      setBusy(null);
    }
  }, [db, range]);

  useEffect(() => {
    void getLastScan().then((s) => setScanned(s?.at ?? null));
  }, []);
  useEffect(() => {
    if (ready) void load();
  }, [ready, load]);

  const scan = async () => {
    if (!db) return;
    setBusy('scan');
    try {
      const r = await scanSms(db);
      if (r === 'denied') return showToast('Allow SMS access to read your bank messages');
      if (r === 'unavailable') return showToast('SMS reading needs the Android app');
      setScanned(r.at);
      showToast(`Read ${r.texts} messages · ${r.accounts} accounts updated${r.salary ? ` · salary ${formatMoney(r.salary)}` : ''}`);
      bump();
      await load();
    } finally {
      setBusy(null);
    }
  };

  const chosen = useMemo(() => (items ?? []).filter((p) => picked.has(p.key)), [items, picked]);
  const total = chosen.reduce((t, p) => t + p.amount, 0);

  const add = async () => {
    if (!db || !items) return;
    setBusy('add');
    try {
      await importPayments(db, chosen);
      // Unticked ones won't come back; from now on new payments log themselves.
      await skipPayments(items.filter((p) => !picked.has(p.key)).map((p) => p.key));
      if (!(await getAutoLogSince())) await startAutoLog(Date.now());
      bump();
      showToast(chosen.length ? `Added ${chosen.length} payments` : 'Done');
      // Opened from a notification there's nothing to go back to: show what's left instead.
      if (navigation.canGoBack()) navigation.goBack();
      else await load();
    } finally {
      setBusy(null);
    }
  };

  const toggle = (k: string) => {
    const next = new Set(picked);
    if (next.has(k)) next.delete(k);
    else next.add(k);
    setPicked(next);
  };

  // Newest first, grouped by day.
  const days = useMemo(() => {
    const m = new Map<string, NewPayment[]>();
    for (const p of items ?? []) {
      const d = format(p.at, 'EEE d MMM');
      m.set(d, [...(m.get(d) ?? []), p]);
    }
    return [...m.entries()];
  }, [items]);

  return (
    <Screen withNav={false}>
      <StackHeader title="From your bank SMS" subtitle={scanned ? `Last read ${format(scanned, 'd MMM, HH:mm')}` : 'Payments you haven’t logged'} />

      <TransfersCard />

      <Card style={{ gap: 10 }}>
        <Text className="font-inter text-[14px] leading-5 text-ng-ink">
          {scanned
            ? 'Sabr matched these against what you already logged (same amount within 2 days), so nothing is added twice.'
            : 'Read your bank SMS once to find payments you didn’t log, your balances and your salary.'}
        </Text>
        <Button label={busy === 'scan' ? 'Reading messages…' : scanned ? 'Read messages again' : 'Read my bank SMS'} variant={scanned ? 'subtle' : 'primary'} onPress={() => void scan()} disabled={!!busy} />
      </Card>

      <View className="flex-row flex-wrap gap-2">
        {RANGES.map((r) => (
          <Chip key={r.key} label={r.label} selected={range === r.key} onPress={() => setRange(r.key)} />
        ))}
      </View>

      <CardsCard onChange={() => void load()} />

      {busy === 'load' ? <ActivityIndicator color={ng.emerald} /> : null}
      {items && busy !== 'load' ? (
        <Muted className="text-[13px]">
          {logged} already in Money · {items.length} not logged
        </Muted>
      ) : null}
      {items?.length ? (
        <Muted className="text-xs">
          Tick only what you really spent, then tap the button. Leave card bills, loan payments and money moved between your own accounts unticked: what you bought with the card is already counted.
        </Muted>
      ) : null}

      {days.map(([day, list]) => (
        <View key={day}>
          <Muted className="pb-1 text-xs uppercase tracking-[1px]">{day}</Muted>
          {list.map((p) => {
            const on = picked.has(p.key);
            const tag = p.flag ? FLAG[p.flag] : p.original.currency !== 'AED' ? p.original.currency : !p.merchant ? 'No shop name' : null;
            return (
              <View key={p.key} className="flex-row items-center gap-3 border-b border-ng-line py-2.5">
                <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: on }} onPress={() => toggle(p.key)} hitSlop={8}>
                  <View className="h-[22px] w-[22px] items-center justify-center rounded-md border" style={{ borderColor: on ? ng.emerald : ng.lineStrong, backgroundColor: on ? ng.emerald : 'transparent' }}>
                    {on ? <Ionicons name="checkmark" size={15} color={ng.bg} /> : null}
                  </View>
                </Pressable>
                <Pressable accessibilityRole="button" accessibilityHint="Change name or category" onPress={() => setEditing(p)} className="flex-1 gap-0.5 active:opacity-70">
                  <Text className="font-inter-medium text-[14.5px]" style={{ color: on ? ng.ink : ng.muted }} numberOfLines={1}>
                    {p.title}
                  </Text>
                  <Text className="font-inter text-[12px] text-ng-muted" numberOfLines={1}>
                    {labelForCategoryId(p.category)} · {p.bank}
                    {p.fullAmount != null ? ` · your half of ${formatMoney(p.fullAmount, false)}` : ''}
                    {tag ? <Text style={{ color: ng.amber }}>{` · ${tag}`}</Text> : null}
                  </Text>
                </Pressable>
                <Text className="font-inter-medium text-[14px]" style={{ color: on ? ng.ink : ng.muted }}>
                  {formatMoney(p.amount)}
                </Text>
              </View>
            );
          })}
        </View>
      ))}

      {items ? (
        <View className="gap-2 pt-2">
          <Button label={busy === 'add' ? 'Adding…' : chosen.length ? `Add ${chosen.length} · ${formatMoney(total)}` : items.length ? `None of these were spending · skip ${items.length}` : 'Done'} onPress={() => void add()} disabled={!!busy} />
          <Muted className="text-center text-xs">Unticked ones won't be suggested again. After this, new payments log themselves.</Muted>
        </View>
      ) : null}

      <Sheet visible={!!editing} onClose={() => setEditing(null)}>
        {editing ? (
          <>
            <Text className="font-display text-xl text-ng-ink">{editing.title}</Text>
            <Muted>
              {formatMoney(editing.amount)} · {format(editing.at, 'd MMM, HH:mm')} · {editing.bank}
            </Muted>
            <View className="flex-row flex-wrap gap-2">
              {EXPENSE_CATEGORIES.map((c) => (
                <Chip
                  key={c.id}
                  label={c.label}
                  selected={editing.category === c.id}
                  onPress={() => {
                    setItems((items ?? []).map((x) => (x.key === editing.key ? { ...x, category: c.id } : x)));
                    setPicked(new Set([...picked, editing.key]));
                    setEditing(null);
                  }}
                />
              ))}
            </View>
          </>
        ) : null}
      </Sheet>
    </Screen>
  );
}

type CardInfo = { last4: string; type: 'credit' | 'debit'; bank: string; count: number };

/** The cards seen in bank texts; a shared one (e.g. with a roommate) counts only your half. */
function CardsCard({ onChange }: { onChange: () => void }) {
  const { bump } = useDatabase();
  const [cards, setCards] = useState<CardInfo[]>([]);
  const [shared, setShared] = useState<SharedCard[]>([]);

  const load = useCallback(async () => {
    const m = new Map<string, CardInfo>();
    for (const d of await getBankDebits()) {
      if (!d.card) continue;
      const c = m.get(d.card.last4) ?? { last4: d.card.last4, type: d.card.type, bank: d.bank, count: 0 };
      m.set(d.card.last4, { ...c, count: c.count + 1 });
    }
    setCards([...m.values()].sort((a, b) => b.count - a.count));
    setShared(await getSharedCards());
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (!cards.length) return null;
  return (
    <Card style={{ gap: 4 }}>
      <Muted className="pb-1 text-xs">Your cards · tap one you share to count only your half</Muted>
      {cards.map((c) => {
        const on = shared.some((x) => x.last4 === c.last4);
        return (
          <Pressable
            key={c.last4}
            accessibilityRole="switch"
            accessibilityState={{ checked: on }}
            onPress={async () => {
              await setSharedCard(c.last4, on ? null : 0.5, `${c.bank} ${c.type} card`);
              await load();
              bump();
              onChange();
            }}
            className="flex-row items-center justify-between py-2 active:opacity-70"
          >
            <View>
              <Text className="font-inter-medium text-[14px] text-ng-ink">
                {c.bank} {c.type} ··{c.last4}
              </Text>
              <Muted className="text-xs">{c.count} payments</Muted>
            </View>
            <View className="rounded-full px-2.5 py-1" style={{ backgroundColor: on ? ng.emeraldSoft : ng.raised }}>
              <Text className="font-inter-semibold text-[12px]" style={{ color: on ? ng.emerald : ng.muted }}>
                {on ? 'Shared · 50%' : 'Mine'}
              </Text>
            </View>
          </Pressable>
        );
      })}
    </Card>
  );
}
