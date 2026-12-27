import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { ng } from '../theme/nightGarden';
import { formatMoney } from '../utils/money';
import type { SplitChoice } from '../services/split';
import { Chip, Muted } from './ui';

const QUICK: SplitChoice[] = [1, 'roommate', 2, 3, 4, 5];

/** "Split between": just you, your roommate, 2 to 5 people (someone else), or any number. Only your share is counted. */
export function SplitPicker({ full, value, onPick }: { full: number; value: SplitChoice; onPick: (choice: SplitChoice) => void }) {
  const big = typeof value === 'number' && value > 5;
  const [more, setMore] = useState(big);
  const [n, setN] = useState(big ? (value as number) : 6);
  const shown = more ? n : value === 'roommate' ? 2 : value;
  return (
    <View className="gap-2">
      <Text className="font-inter-medium text-[14px] text-ng-ink">Split between</Text>
      <View className="flex-row flex-wrap gap-2">
        {QUICK.map((k) => (
          <Chip
            key={k}
            label={k === 1 ? 'Just me' : k === 'roommate' ? 'Roommate' : k === 2 ? '2 people' : String(k)}
            selected={!more && value === k}
            onPress={() => {
              setMore(false);
              if (k !== value) onPick(k);
            }}
          />
        ))}
        <Chip label="More" selected={more} onPress={() => setMore(true)} />
      </View>
      {more ? (
        <View className="flex-row items-center gap-3">
          <Stepper icon="remove" label="One fewer person" onPress={() => setN((x) => Math.max(2, x - 1))} />
          <Text className="min-w-[72px] text-center font-inter-semibold text-[15px] text-ng-ink">{n} people</Text>
          <Stepper icon="add" label="One more person" onPress={() => setN((x) => Math.min(50, x + 1))} />
          <Pressable
            accessibilityRole="button"
            onPress={() => onPick(n)}
            className="ml-auto rounded-xl px-3.5 py-2 active:opacity-70"
            style={{ backgroundColor: ng.emeraldSoft }}
          >
            <Text className="font-inter-semibold text-[13px] text-ng-emerald">Split {n} ways</Text>
          </Pressable>
        </View>
      ) : null}
      <Muted className="text-xs">
        {shown > 1 ? `${value === 'roommate' && !more ? 'With your roommate: you' : 'You'} pay ${formatMoney(Math.round((full / shown) * 100) / 100)} of ${formatMoney(full)}. Only your share counts.` : `Counted in full, ${formatMoney(full)}.`}
      </Muted>
    </View>
  );
}

function Stepper({ icon, label, onPress }: { icon: 'add' | 'remove'; label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={6} className="h-9 w-9 items-center justify-center rounded-xl border border-ng-line active:opacity-70">
      <Ionicons name={icon} size={18} color={ng.ink} />
    </Pressable>
  );
}
