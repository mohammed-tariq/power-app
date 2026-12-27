import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { format, parseISO } from 'date-fns';

import { showToast } from '../../components/Dialog';
import { useDatabase } from '../../context/DatabaseContext';
import { insertSubscription, updateSubscription } from '../../db/repos';
import type { RootStackParamList } from '../../navigation/RootNavigator';
import { getLastScan } from '../../services/moneyAuto';
import { findSubscriptions, ignoreFound, type FoundSubscription, type PriceChange } from '../../services/subscriptionFinder';
import { ng } from '../../theme/nightGarden';
import { formatAed } from '../../utils/money';

/** Recurring charges found in expenses and bank SMS: add in one tap, or say it isn't one. Also price rises. */
export function FoundSubscriptions() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { db, ready, revision, bump } = useDatabase();
  const [found, setFound] = useState<FoundSubscription[]>([]);
  const [changes, setChanges] = useState<PriceChange[]>([]);
  const [scanned, setScanned] = useState(true);

  const load = useCallback(async () => {
    if (!db) return;
    const r = await findSubscriptions(db);
    setFound(r.found);
    setChanges(r.changes);
    setScanned(!!(await getLastScan()));
  }, [db]);

  useEffect(() => {
    if (ready) void load();
  }, [ready, revision, load]);

  const add = async (f: FoundSubscription) => {
    if (!db) return;
    await insertSubscription(db, {
      title: f.name,
      amount: f.cadence === 'yearly' ? Math.round((f.amount / 12) * 100) / 100 : f.amount,
      renews_on: f.next,
      notes: f.cadence === 'yearly' ? `Billed yearly: ${formatAed(f.amount)}` : 'Found in your payments',
    });
    bump();
    showToast(`Tracking ${f.name}`);
  };

  if (!found.length && !changes.length && scanned) return null;
  return (
    <View className="gap-2 rounded-3xl border border-ng-emerald-line bg-ng-card p-4">
      <Text className="font-inter-semibold text-[12px] uppercase tracking-[1px] text-ng-emerald">Found in your payments</Text>
      {!scanned && !found.length ? (
        <Pressable accessibilityRole="button" onPress={() => navigation.navigate('PaymentsImport')} className="active:opacity-70">
          <Text className="font-inter text-[14px] leading-5 text-ng-ink">Read your bank SMS to find subscriptions you're paying for.</Text>
          <Text className="pt-1 font-inter-semibold text-[13px] text-ng-emerald">Read my bank SMS</Text>
        </Pressable>
      ) : null}
      {changes.map((c) => (
        <View key={c.sub.id} className="flex-row items-center gap-2 py-1.5">
          <View className="flex-1">
            <Text className="font-inter-medium text-[14.5px] text-ng-ink">{c.sub.title} went up</Text>
            <Text className="font-inter text-[12px]" style={{ color: ng.amber }}>
              {formatAed(c.from)} → {formatAed(c.to)}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            onPress={async () => {
              if (!db) return;
              await updateSubscription(db, c.sub.id, { amount: c.to });
              bump();
            }}
            className="rounded-xl bg-ng-emerald-soft px-3 py-1.5 active:opacity-70"
          >
            <Text className="font-inter-semibold text-[12.5px] text-ng-emerald">Update</Text>
          </Pressable>
        </View>
      ))}
      {found.map((f) => (
        <View key={f.key} className="flex-row items-center gap-2 py-1.5">
          <View className="flex-1">
            <Text className="font-inter-medium text-[14.5px] text-ng-ink">{f.name}</Text>
            <Text className="font-inter text-[12px] text-ng-muted">
              {formatAed(f.amount)} / {f.cadence === 'monthly' ? 'month' : 'year'} · next {format(parseISO(f.next), 'd MMM')}
              {f.sure ? '' : ' · seen once'}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${f.name} isn't a subscription`}
            onPress={async () => {
              await ignoreFound(f.key);
              setFound(found.filter((x) => x.key !== f.key));
            }}
            hitSlop={6}
            className="px-2 py-1.5"
          >
            <Text className="font-inter text-[12.5px] text-ng-faint">Not one</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => void add(f)} className="rounded-xl bg-ng-emerald-soft px-3 py-1.5 active:opacity-70">
            <Text className="font-inter-semibold text-[12.5px] text-ng-emerald">Add</Text>
          </Pressable>
        </View>
      ))}
    </View>
  );
}
