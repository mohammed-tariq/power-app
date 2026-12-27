import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { format } from 'date-fns';

import { showToast } from '../../components/Dialog';
import { Button, Card, Chip, Muted } from '../../components/ui';
import { Field, Sheet } from '../../components/ui/kit';
import { useDatabase } from '../../context/DatabaseContext';
import { EXPENSE_CATEGORIES } from '../../data/expenseCategories';
import { getDebts, type DebtWithPaid } from '../../db/moneyRepos';
import { getAutoLogSince } from '../../services/autoLog';
import { personKey } from '../../services/transferMatch';
import { answerTransfer, findTransfers, paybackCandidates, type Transfer, type TransferAnswer } from '../../services/transfers';
import type { ExpenseRow } from '../../db/types';
import { ng } from '../../theme/nightGarden';
import { formatMoney } from '../../utils/money';

const amountText = (t: Transfer) => (t.currency === 'AED' ? formatMoney(t.amount) : `${t.currency} ${t.raw.toLocaleString('en-US')} · ${formatMoney(t.amount)}`);

/** Money sent to or received from people, waiting for "what was it for?". Hidden when there's none. */
export function TransfersCard() {
  const { db, ready, revision, bump } = useDatabase();
  const [items, setItems] = useState<Transfer[]>([]);
  const [open, setOpen] = useState<Transfer | null>(null);

  const load = useCallback(async () => {
    const since = db ? await getAutoLogSince() : null;
    setItems(db && since ? await findTransfers(db, since) : []);
  }, [db]);
  useEffect(() => {
    if (ready) void load();
  }, [ready, load, revision]);

  const answer = async (a: TransferAnswer) => {
    if (!db || !open) return;
    const t = open;
    setOpen(null);
    showToast(await answerTransfer(db, t, a));
    bump();
  };

  if (!items.length) return null;
  return (
    <Card style={{ gap: 4 }}>
      <Text className="font-inter-semibold text-[15px] text-ng-ink">What were these for?</Text>
      <Muted className="pb-1 text-xs">Money to or from people. Not counted until you say.</Muted>
      {items.map((t) => (
        <Pressable key={t.key} accessibilityRole="button" onPress={() => setOpen(t)} className="flex-row items-center gap-3 border-t border-ng-line py-2.5 active:opacity-70">
          <Ionicons name={t.dir === 'out' ? 'arrow-up-circle-outline' : 'arrow-down-circle-outline'} size={24} color={t.dir === 'out' ? ng.amber : ng.emerald} />
          <View className="flex-1 gap-0.5">
            <Text className="font-inter-medium text-[14.5px] text-ng-ink" numberOfLines={1}>
              {t.dir === 'out' ? `Sent to ${t.person ?? 'someone'}` : `Received from ${t.person ?? 'someone'}`}
            </Text>
            <Muted className="text-xs">
              {amountText(t)} · {format(t.at, 'd MMM, h:mm a')}
            </Muted>
          </View>
          <Text className="font-inter-semibold text-[13px] text-ng-emerald">Answer</Text>
        </Pressable>
      ))}
      <Sheet visible={!!open} onClose={() => setOpen(null)}>
        {open ? <AnswerForm key={open.key} t={open} onAnswer={(a) => void answer(a)} /> : null}
      </Sheet>
    </Card>
  );
}

function AnswerForm({ t, onAnswer }: { t: Transfer; onAnswer: (a: TransferAnswer) => void }) {
  const { db } = useDatabase();
  const [mode, setMode] = useState<'pick' | 'spent' | 'debt' | 'payback'>('pick');
  const [paid, setPaid] = useState<ExpenseRow[] | null>(null);
  const [title, setTitle] = useState('');
  const [person, setPerson] = useState(t.person ?? '');
  const [debts, setDebts] = useState<DebtWithPaid[]>([]);
  const out = t.dir === 'out';

  useEffect(() => {
    if (!db) return;
    // Sending can pay back what you owe; receiving can pay back what they owe. The same person comes first.
    const same = (d: DebtWithPaid) => (t.person && personKey(d.person) === personKey(t.person) ? 0 : 1);
    void getDebts(db).then((all) => setDebts(all.filter((d) => d.status === 'open' && (d.kind === 'owed_to_me') !== out).sort((a, b) => same(a) - same(b))));
  }, [db, out, t.person]);

  return (
    <>
      <Text className="font-display text-xl text-ng-ink">{out ? `Sent to ${t.person ?? 'someone'}` : `Received from ${t.person ?? 'someone'}`}</Text>
      <Muted>
        {amountText(t)} · {format(t.at, 'd MMM, h:mm a')} · {t.bank}
      </Muted>

      {mode === 'pick' ? (
        <View>
          <Text className="pb-1 font-inter-medium text-[14px] text-ng-ink">What was it for?</Text>
          {out ? <Option icon="cart-outline" label="I paid for something" hint="Counts as spending; you pick the category" onPress={() => setMode('spent')} /> : null}
          {!out ? (
            <Option
              icon="return-down-back-outline"
              label="They paid me back"
              hint="Their part of something I paid for: only my part stays counted"
              onPress={() => {
                setMode('payback');
                if (db) void paybackCandidates(db, t).then(setPaid);
              }}
            />
          ) : null}
          <Option
            icon="people-outline"
            label={out ? 'I lent it' : 'I borrowed it'}
            hint={out ? 'They owe you: goes to Debts, not spending' : 'You owe them: goes to Debts, not income'}
            onPress={() => (t.person ? onAnswer({ kind: 'debt', person: t.person }) : setMode('debt'))}
          />
          {debts.map((d) => (
            <Option
              key={d.id}
              icon="checkmark-done-outline"
              label={out ? `Paying ${d.person} back` : `${d.person} paid me back`}
              hint={`${d.title ? `${d.title} · ` : ''}${formatMoney(Math.max(0, d.principal - d.paid))} left`}
              onPress={() => onAnswer({ kind: 'repay', debtId: d.id })}
            />
          ))}
          {t.person ? <Option icon="swap-horizontal-outline" label="It's my own account" hint="Not counted, and never asked again for this name" onPress={() => onAnswer({ kind: 'own' })} /> : null}
          <Option
            icon="remove-circle-outline"
            label="Don't count it"
            hint={out ? 'A gift, family support already in your fixed costs, or settled another way' : 'Their share of a bill, a gift, or settled another way'}
            onPress={() => onAnswer({ kind: 'ignore' })}
          />
        </View>
      ) : mode === 'payback' ? (
        <View>
          <Text className="pb-1 font-inter-medium text-[14px] text-ng-ink">Which payment was it for?</Text>
          {paid == null ? <Muted className="py-2">Looking…</Muted> : null}
          {paid?.length === 0 ? <Muted className="py-2">No payment of {formatMoney(t.amount)} or more in the 45 days before this. Go back and pick “Don't count it” instead.</Muted> : null}
          {paid?.map((e) => {
            const left = Math.max(0, Math.round((e.amount - t.amount) * 100) / 100);
            const parts = Math.round(e.amount / t.amount);
            const even = parts >= 2 && parts <= 10 && Math.abs(e.amount / t.amount - parts) < 0.04;
            return (
              <Option
                key={e.id}
                icon="receipt-outline"
                label={`${e.title} · ${formatMoney(e.amount)}`}
                hint={`${format(new Date(e.spent_at ?? e.date), 'EEE d MMM')} · ${even ? `${parts === 2 ? 'half' : `1/${parts}`} of it · ` : ''}${formatMoney(left)} stays yours`}
                onPress={() => onAnswer({ kind: 'payback', expenseId: e.id })}
              />
            );
          })}
          <Pressable accessibilityRole="button" onPress={() => setMode('pick')} className="py-3">
            <Text className="font-inter-medium text-[13px] text-ng-muted">Back</Text>
          </Pressable>
        </View>
      ) : mode === 'spent' ? (
        <>
          <Field label="What for? (optional)" value={title} onChangeText={setTitle} placeholder={t.person ? `Paid ${t.person}` : 'Transfer'} />
          <Muted className="text-xs">Pick a category to add it</Muted>
          <View className="flex-row flex-wrap gap-2">
            {EXPENSE_CATEGORIES.map((c) => (
              <Chip key={c.id} label={c.label} selected={false} onPress={() => onAnswer({ kind: 'spent', category: c.id, title: title.trim() || (t.person ? `Paid ${t.person}` : 'Transfer') })} />
            ))}
          </View>
        </>
      ) : (
        <>
          <Field label={out ? 'Who did you lend it to?' : 'Who did you borrow it from?'} value={person} onChangeText={setPerson} autoFocus />
          <Button label="Save" disabled={!person.trim()} onPress={() => onAnswer({ kind: 'debt', person: person.trim() })} />
        </>
      )}
    </>
  );
}

function Option({ icon, label, hint, onPress }: { icon: React.ComponentProps<typeof Ionicons>['name']; label: string; hint: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} className="flex-row items-center gap-3 border-t border-ng-line py-3 active:opacity-70">
      <Ionicons name={icon} size={20} color={ng.emerald} />
      <View className="flex-1 gap-0.5">
        <Text className="font-inter-medium text-[15px] text-ng-ink">{label}</Text>
        <Muted className="text-xs">{hint}</Muted>
      </View>
    </Pressable>
  );
}
