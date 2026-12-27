import React from 'react';
import { Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { paybackInfo, refundInfo, splitInfo } from '../services/splitNote';
import { ng } from '../theme/nightGarden';
import { formatMoney } from '../utils/money';

/** "Split · half of AED 21.50" on a shared-card payment, or "Not split · full price" once marked so. */
/** "Refunded" on a payment that was given back, or how much of it was. */
export function RefundTag({ notes }: { notes: string | null | undefined }) {
  const r = refundInfo(notes);
  if (!r) return null;
  return (
    <View className="flex-row items-center gap-1">
      <Ionicons name="arrow-undo-outline" size={12} color={ng.emerald} />
      <Text className="font-inter-medium text-[11.5px]" style={{ color: ng.emerald }}>
        {r.all ? `Refunded ${formatMoney(r.back)}` : `${formatMoney(r.back)} refunded`}
      </Text>
    </View>
  );
}

export function SplitTag({ expense }: { expense: { notes?: string | null; amount: number } }) {
  const s = splitInfo(expense);
  if (!s) return null;
  const share = s.ways === 2 && Math.abs(expense.amount * 2 - s.full) < 0.03 ? 'half' : s.ways > 2 ? `1/${s.ways}` : 'your share';
  const color = s.split ? ng.amber : ng.muted;
  return (
    <View className="flex-row items-center gap-1">
      <Ionicons name={s.split ? 'people-outline' : 'person-outline'} size={12} color={color} />
      <Text className="font-inter-medium text-[11.5px]" style={{ color }}>
        {s.split ? `${s.roommate ? 'Roommate' : 'Split'} · ${share} of ${formatMoney(s.full)}` : 'Not split · full price'}
      </Text>
    </View>
  );
}

/** "Paid back AED 40" when someone returned their part of it. */
export function PaybackTag({ notes }: { notes: string | null | undefined }) {
  const p = paybackInfo(notes);
  if (!p) return null;
  return (
    <View className="flex-row items-center gap-1">
      <Ionicons name="return-down-back-outline" size={12} color={ng.emerald} />
      <Text className="font-inter-medium text-[11.5px]" style={{ color: ng.emerald }}>
        {formatMoney(p.back)} paid back
      </Text>
    </View>
  );
}
