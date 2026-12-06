import React, { useCallback, useEffect, useState } from 'react';
import { Share, Text, View } from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { addMonths, format } from 'date-fns';

import { showAlert, showToast } from '../../components/Dialog';
import { Button, Card, Chip, Eyebrow, IconButton, Muted, ProgressBar, Screen } from '../../components/ui';
import { Field, Sheet, StackHeader } from '../../components/ui/kit';
import { useDatabase } from '../../context/DatabaseContext';
import {
  addDebtPayment,
  deleteDebt,
  getDebtPayments,
  getDebts,
  updateDebt,
  type DebtPaymentRow,
  type DebtWithPaid,
} from '../../db/moneyRepos';
import type { RootStackParamList } from '../../navigation/RootNavigator';
import { ng } from '../../theme/nightGarden';
import { formatMoney, parseAmount } from '../../utils/money';
import { useMoneyDisplay } from '../../hooks/useMoneyDisplay';
import { AddDebtSheet, debtHeadline, dueLine, KIND_LABEL } from './DebtsScreen';

/** One debt or loan: balance, repayments, payoff estimate, settle. */
export function DebtScreen() {
  useMoneyDisplay();
  const navigation = useNavigation();
  const { params } = useRoute<RouteProp<RootStackParamList, 'Debt'>>();
  const { db, ready, revision, bump } = useDatabase();
  const [debt, setDebt] = useState<DebtWithPaid | null>(null);
  const [payments, setPayments] = useState<DebtPaymentRow[]>([]);
  const [paying, setPaying] = useState(false);
  const [editing, setEditing] = useState(false);
  const [amount, setAmount] = useState('');

  const load = useCallback(async () => {
    if (!db) return;
    setDebt((await getDebts(db)).find((d) => d.id === params.id) ?? null);
    setPayments(await getDebtPayments(db, params.id));
  }, [db, params.id]);

  useEffect(() => {
    if (ready) void load();
  }, [ready, revision, load]);

  if (!debt) {
    return (
      <Screen withNav={false}>
        <StackHeader title="Debt" />
        <Muted>This entry no longer exists.</Muted>
      </Screen>
    );
  }

  const remaining = Math.max(0, debt.principal - debt.paid);
  const open = debt.status === 'open';
  const due = dueLine(debt);
  const monthsLeft = debt.kind === 'loan' && debt.monthly_payment ? Math.ceil(remaining / debt.monthly_payment) : null;
  const paidWord = debt.kind === 'owed_to_me' ? 'Received' : 'Paid';

  const pay = async (n: number) => {
    if (!db || n <= 0) return;
    await addDebtPayment(db, debt.id, Math.min(n, remaining || n));
    bump();
    setPaying(false);
    setAmount('');
    showToast(n >= remaining ? 'Settled. Alhamdulillah!' : `${formatMoney(n)} recorded`);
  };

  const remind = () =>
    void Share.share({
      message: `Salam ${debt.person}, just a gentle reminder about the ${formatMoney(remaining)}${debt.title ? ` for ${debt.title}` : ''}. No rush, whenever suits you. JazakAllah khair!`,
    });

  const remove = () =>
    showAlert('Delete this entry?', 'Its repayment history is deleted too.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          if (!db) return;
          await deleteDebt(db, debt.id);
          bump();
          navigation.goBack();
        },
      },
    ]);

  return (
    <Screen withNav={false}>
      <StackHeader
        title={debtHeadline(debt)}
        subtitle={[KIND_LABEL[debt.kind], debt.title].filter(Boolean).join(' · ')}
        right={
          <IconButton accessibilityLabel="Edit" onPress={() => setEditing(true)}>
            <Ionicons name="create-outline" size={19} color={ng.ink} />
          </IconButton>
        }
      />

      <Card tone="prayer">
        <Eyebrow className="text-ng-emerald">{open ? 'Remaining' : 'Settled'}</Eyebrow>
        <View className="flex-row items-baseline gap-2">
          <Text className="font-display-bold text-[34px] text-ng-ink">{formatMoney(remaining)}</Text>
          <Muted>of {formatMoney(debt.principal, false)}</Muted>
        </View>
        <ProgressBar value={debt.principal ? debt.paid / debt.principal : 0} height={8} />
        {due ? <Text className={`font-inter-medium text-[13px] ${due.late ? 'text-ng-amber' : 'text-ng-muted'}`}>{due.text}</Text> : null}
        {monthsLeft && open ? (
          <Muted className="text-xs">
            At {formatMoney(debt.monthly_payment!)} a month: paid off in {monthsLeft} {monthsLeft === 1 ? 'month' : 'months'} (around{' '}
            {format(addMonths(new Date(), monthsLeft), 'MMM yyyy')})
            {debt.interest_rate ? ` · ${debt.interest_rate}% interest not included` : ''}
          </Muted>
        ) : null}
      </Card>

      {open ? (
        <View className="flex-row gap-2">
          <Button label={debt.kind === 'owed_to_me' ? 'Got paid back' : 'Record payment'} className="h-12 flex-1" onPress={() => setPaying(true)} />
          {debt.kind === 'owed_to_me' ? <Button label="Remind" variant="subtle" className="h-12 flex-1" onPress={remind} /> : null}
        </View>
      ) : null}

      <Card>
        <Eyebrow className="text-ng-emerald">{paidWord}</Eyebrow>
        {payments.length ? (
          payments.map((p) => (
            <View key={p.id} className="flex-row items-center justify-between">
              <Text className="font-inter-medium text-[14px] text-ng-ink">{formatMoney(p.amount)}</Text>
              <Muted className="text-xs">{format(new Date(p.at), 'd MMM yyyy')}</Muted>
            </View>
          ))
        ) : (
          <Muted>Nothing yet.</Muted>
        )}
      </Card>

      <View className="flex-row gap-2">
        <Button
          label={open ? 'Mark settled' : 'Reopen'}
          variant="subtle"
          className="flex-1"
          onPress={async () => {
            if (!db) return;
            await updateDebt(db, debt.id, { status: open ? 'settled' : 'open' });
            bump();
          }}
        />
        <Button label="Delete" variant="subtle" className="flex-1" onPress={remove} />
      </View>

      <Sheet visible={paying} onClose={() => setPaying(false)}>
        <Text className="font-display text-xl text-ng-ink">{debt.kind === 'owed_to_me' ? `${debt.person} paid you` : 'Record a payment'}</Text>
        <View className="flex-row flex-wrap gap-2">
          {debt.monthly_payment ? <Chip label={`Instalment ${formatMoney(debt.monthly_payment)}`} onPress={() => void pay(debt.monthly_payment!)} /> : null}
          <Chip label={`All ${formatMoney(remaining)}`} onPress={() => void pay(remaining)} />
          {remaining >= 200 ? <Chip label={`Half ${formatMoney(Math.round(remaining / 2))}`} onPress={() => void pay(Math.round(remaining / 2))} /> : null}
        </View>
        <Field label="Amount (AED)" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="0" />
        <Button label="Save" disabled={parseAmount(amount) <= 0} className="h-12" onPress={() => void pay(parseAmount(amount))} />
      </Sheet>

      <AddDebtSheet
        visible={editing}
        initial={{
          kind: debt.kind,
          person: debt.person,
          principal: debt.principal,
          title: debt.title,
          due_date: debt.due_date,
          interest_rate: debt.interest_rate,
          monthly_payment: debt.monthly_payment,
          notes: debt.notes,
        }}
        onClose={() => setEditing(false)}
        onSave={async (v) => {
          if (!db) return;
          await updateDebt(db, debt.id, {
            person: v.person,
            principal: v.principal,
            title: v.title,
            due_date: v.due_date,
            interest_rate: v.interest_rate,
            monthly_payment: v.monthly_payment,
          });
          bump();
          setEditing(false);
        }}
      />
    </Screen>
  );
}
