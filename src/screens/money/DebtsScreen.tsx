import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { differenceInCalendarDays, format, parseISO } from 'date-fns';

import { showToast } from '../../components/Dialog';
import { Button, Card, Eyebrow, IconButton, Muted, ProgressBar, Screen, Tag } from '../../components/ui';
import { DateField, Field, Segmented, Sheet, StackHeader } from '../../components/ui/kit';
import { useDatabase } from '../../context/DatabaseContext';
import { getDebts, insertDebt, type DebtKind, type DebtWithPaid } from '../../db/moneyRepos';
import type { RootStackParamList } from '../../navigation/RootNavigator';
import { ng } from '../../theme/nightGarden';
import { formatMoney, parseAmount } from '../../utils/money';
import { useMoneyDisplay } from '../../hooks/useMoneyDisplay';

type Filter = 'all' | DebtKind;

export const KIND_LABEL: Record<DebtKind, string> = { i_owe: 'I owe', owed_to_me: 'Owed to me', loan: 'Loan' };

export function debtHeadline(d: Pick<DebtWithPaid, 'kind' | 'person'>): string {
  return d.kind === 'owed_to_me' ? `${d.person} owes you` : d.kind === 'loan' ? d.person : `You owe ${d.person}`;
}

export function dueLine(d: Pick<DebtWithPaid, 'due_date' | 'status'>): { text: string; late: boolean } | null {
  if (!d.due_date || d.status !== 'open') return null;
  const days = differenceInCalendarDays(parseISO(d.due_date), new Date());
  if (days < 0) return { text: `${-days} days overdue`, late: true };
  if (days === 0) return { text: 'Due today', late: true };
  return { text: `Due ${format(parseISO(d.due_date), 'd MMM')}`, late: days <= 3 };
}

/** Who owes whom, plus loans: remaining balances, due dates and repayments. */
export function DebtsScreen() {
  useMoneyDisplay();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { db, ready, revision, bump } = useDatabase();
  const [debts, setDebts] = useState<DebtWithPaid[]>([]);
  const [filter, setFilter] = useState<Filter>('all');
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    if (db) setDebts(await getDebts(db));
  }, [db]);

  useEffect(() => {
    if (ready) void load();
  }, [ready, revision, load]);

  const open = debts.filter((d) => d.status === 'open');
  const left = (k: DebtKind) => open.filter((d) => d.kind === k).reduce((t, d) => t + Math.max(0, d.principal - d.paid), 0);
  const owe = left('i_owe');
  const owed = left('owed_to_me');
  const loans = left('loan');
  const monthlyLoans = open.filter((d) => d.kind === 'loan').reduce((t, d) => t + (d.monthly_payment ?? 0), 0);
  const shown = debts.filter((d) => filter === 'all' || d.kind === filter);
  const net = owed - owe - loans;

  return (
    <Screen withNav={false}>
      <StackHeader
        title="Debts & loans"
        subtitle="Who you owe, who owes you"
        right={
          <IconButton accessibilityLabel="Add debt or loan" onPress={() => setAdding(true)}>
            <Ionicons name="add" size={22} color={ng.ink} />
          </IconButton>
        }
      />

      <Card tone="prayer">
        <Eyebrow className="text-ng-emerald">Net position</Eyebrow>
        <Text className={`font-display-bold text-[34px] ${net >= 0 ? 'text-ng-ink' : 'text-[#F8C3AB]'}`}>
          {net >= 0 ? '' : '−'}
          {formatMoney(Math.abs(net))}
        </Text>
        <View className="flex-row gap-2">
          <Stat label="I owe" value={owe} />
          <Stat label="Owed to me" value={owed} />
          <Stat label="Loans" value={loans} />
        </View>
        {monthlyLoans > 0 ? <Muted className="text-xs">Loan instalments: {formatMoney(monthlyLoans)} a month</Muted> : null}
      </Card>

      <Segmented<Filter>
        options={[
          { value: 'all', label: 'All' },
          { value: 'i_owe', label: 'I owe' },
          { value: 'owed_to_me', label: 'Owed' },
          { value: 'loan', label: 'Loans' },
        ]}
        value={filter}
        onChange={setFilter}
      />

      {shown.length ? (
        shown.map((d) => <DebtCard key={d.id} debt={d} onPress={() => navigation.navigate('Debt', { id: d.id })} />)
      ) : (
        <Card>
          <Muted className="leading-5">
            {debts.length
              ? 'Nothing here.'
              : 'Keep track of money you borrowed or lent, and loans you are repaying (car, personal, credit card). Repayments bring the balance down until it’s settled.'}
          </Muted>
          {!debts.length ? <Button label="Add the first one" onPress={() => setAdding(true)} /> : null}
        </Card>
      )}

      <AddDebtSheet
        visible={adding}
        initialKind={filter === 'all' ? 'i_owe' : filter}
        onClose={() => setAdding(false)}
        onSave={async (v) => {
          if (!db) return;
          await insertDebt(db, v);
          bump();
          setAdding(false);
          showToast('Saved');
        }}
      />
    </Screen>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <View className="flex-1 gap-0.5 rounded-2xl bg-ng-bg p-2.5">
      <Muted className="text-[11px]">{label}</Muted>
      <Text className="font-inter-semibold text-[14px] text-ng-ink">{formatMoney(value, false)}</Text>
    </View>
  );
}

function DebtCard({ debt, onPress }: { debt: DebtWithPaid; onPress: () => void }) {
  const remaining = Math.max(0, debt.principal - debt.paid);
  const due = dueLine(debt);
  const settled = debt.status === 'settled';
  const tone = debt.kind === 'owed_to_me' ? { color: ng.emerald, bg: ng.emeraldSoft } : debt.kind === 'loan' ? { color: ng.night, bg: ng.nightLine } : { color: ng.amber, bg: ng.amberLine };
  return (
    <Pressable accessibilityRole="button" onPress={onPress} className={`active:opacity-80 ${settled ? 'opacity-60' : ''}`}>
      <Card>
        <View className="flex-row items-start gap-3">
          <View className="flex-1 gap-0.5">
            <Text className="font-inter-semibold text-base text-ng-ink">{debtHeadline(debt)}</Text>
            <Muted className="text-xs">
              {[debt.title, due?.text, debt.kind === 'loan' && debt.monthly_payment ? `${formatMoney(debt.monthly_payment)}/month` : null].filter(Boolean).join(' · ') ||
                KIND_LABEL[debt.kind]}
            </Muted>
          </View>
          <View className="items-end gap-1">
            <Text className="font-display text-lg text-ng-ink">{formatMoney(remaining)}</Text>
            {settled ? <Tag label="Settled" /> : <Tag label={KIND_LABEL[debt.kind]} color={tone.color} bg={tone.bg} />}
          </View>
        </View>
        {debt.paid > 0 && !settled ? (
          <>
            <ProgressBar value={debt.paid / debt.principal} color={tone.color} />
            <Muted className="text-xs">
              {formatMoney(debt.paid)} of {formatMoney(debt.principal)} {debt.kind === 'owed_to_me' ? 'paid back' : 'repaid'}
            </Muted>
          </>
        ) : null}
        {due?.late ? <Text className="font-inter-medium text-xs text-ng-amber">{due.text}</Text> : null}
      </Card>
    </Pressable>
  );
}

export type DebtInput = {
  kind: DebtKind;
  person: string;
  principal: number;
  title: string | null;
  due_date: string | null;
  interest_rate: number | null;
  monthly_payment: number | null;
  notes: string | null;
};

export function AddDebtSheet({
  visible,
  onClose,
  onSave,
  initialKind = 'i_owe',
  initial,
}: {
  visible: boolean;
  onClose: () => void;
  onSave: (v: DebtInput) => void | Promise<void>;
  initialKind?: DebtKind;
  initial?: DebtInput;
}) {
  const [kind, setKind] = useState<DebtKind>(initialKind);
  const [person, setPerson] = useState('');
  const [amount, setAmount] = useState('');
  const [title, setTitle] = useState('');
  const [due, setDue] = useState<string | null>(null);
  const [rate, setRate] = useState('');
  const [monthly, setMonthly] = useState('');

  useEffect(() => {
    if (!visible) return;
    setKind(initial?.kind ?? initialKind);
    setPerson(initial?.person ?? '');
    setAmount(initial ? String(initial.principal) : '');
    setTitle(initial?.title ?? '');
    setDue(initial?.due_date ?? null);
    setRate(initial?.interest_rate != null ? String(initial.interest_rate) : '');
    setMonthly(initial?.monthly_payment != null ? String(initial.monthly_payment) : '');
  }, [visible, initial, initialKind]);

  const ok = person.trim() && parseAmount(amount) > 0;
  return (
    <Sheet visible={visible} onClose={onClose}>
      <Text className="font-display text-xl text-ng-ink">{initial ? 'Edit' : 'Add debt or loan'}</Text>
      {!initial ? (
        <Segmented<DebtKind>
          options={[
            { value: 'i_owe', label: 'I owe' },
            { value: 'owed_to_me', label: 'Owed to me' },
            { value: 'loan', label: 'Loan' },
          ]}
          value={kind}
          onChange={setKind}
        />
      ) : null}
      <Field
        label={kind === 'loan' ? 'Lender' : kind === 'owed_to_me' ? 'Who owes you?' : 'Who do you owe?'}
        value={person}
        onChangeText={setPerson}
        placeholder={kind === 'loan' ? 'Emirates NBD' : 'Bilal'}
      />
      <View className="flex-row gap-2">
        <View className="flex-1">
          <Field label={kind === 'loan' ? 'Balance (AED)' : 'Amount (AED)'} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="0" />
        </View>
        <View className="flex-1">
          <Field label="For" value={title} onChangeText={setTitle} placeholder={kind === 'loan' ? 'Car loan' : 'Concert tickets'} />
        </View>
      </View>
      {kind === 'loan' ? (
        <View className="flex-row gap-2">
          <View className="flex-1">
            <Field label="Monthly (AED)" value={monthly} onChangeText={setMonthly} keyboardType="decimal-pad" placeholder="1,250" />
          </View>
          <View className="flex-1">
            <Field label="Interest % / yr" value={rate} onChangeText={setRate} keyboardType="decimal-pad" placeholder="3.5" />
          </View>
        </View>
      ) : null}
      <DateField label={kind === 'loan' ? 'Final payment (optional)' : 'Due by (optional)'} value={due} onChange={setDue} />
      <Button
        label="Save"
        disabled={!ok}
        variant={ok ? 'primary' : 'subtle'}
        className="h-12"
        onPress={() =>
          void onSave({
            kind,
            person: person.trim(),
            principal: parseAmount(amount),
            title: title.trim() || null,
            due_date: due,
            interest_rate: rate.trim() ? parseFloat(rate) || null : null,
            monthly_payment: monthly.trim() ? parseAmount(monthly) || null : null,
            notes: initial?.notes ?? null,
          })
        }
      />
    </Sheet>
  );
}
