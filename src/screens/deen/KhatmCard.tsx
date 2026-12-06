import React, { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { Card, Muted, ProgressBar } from '../../components/ui';
import { useDatabase } from '../../context/DatabaseContext';
import { getKhatmJuz, saveKhatmJuz } from '../../services/deenLocal';
import type { HijriDate } from '../../services/prayerTimes';
import { ng } from '../../theme/nightGarden';
import { RAMADAN, daysUntilHijriMonth } from '../../utils/islamicCalendar';

const MUSHAF_PAGES = 604;

/** Quran khatm progress by juz, paced to finish before Ramadan. */
export function KhatmCard({ hijri }: { hijri: HijriDate | null }) {
  const { revision, bump } = useDatabase();
  const [juz, setJuz] = useState(0);

  // Reload on every data revision so progress synced from another phone shows up.
  useEffect(() => {
    void getKhatmJuz().then(setJuz);
  }, [revision]);

  const change = (d: number) => {
    const next = Math.max(0, Math.min(30, juz + d));
    setJuz(next);
    // bump() also kicks off a sync.
    void saveKhatmJuz(next).then(bump);
  };

  const daysLeft = hijri ? daysUntilHijriMonth(hijri, RAMADAN) : null;
  const pagesLeft = Math.round(MUSHAF_PAGES * (1 - juz / 30));
  const perDay = daysLeft ? Math.ceil(pagesLeft / daysLeft) : null;

  return (
    <Card accessibilityLabel="Quran" style={{ gap: 10, padding: 16 }}>
      <View className="flex-row items-center gap-2">
        <Text className="flex-1 font-inter-semibold text-[15px] text-ng-ink">
          {daysLeft === 0 ? 'Khatm this Ramadan' : 'Khatm before Ramadan'}
        </Text>
        <View className="shrink-0 flex-row items-center gap-1">
          <StepButton icon="remove" label="One juz less" onPress={() => change(-1)} />
          <Text numberOfLines={1} className="px-1 text-center font-inter-medium text-[13px] text-ng-amber">Juz {juz} of 30</Text>
          <StepButton icon="add" label="One juz more" onPress={() => change(1)} />
        </View>
      </View>
      <ProgressBar value={juz / 30} color={ng.amber} height={8} />
      <View className="flex-row flex-wrap justify-between gap-x-3">
        <Muted className="text-xs">
          {juz >= 30 ? 'Khatm complete, alhamdulillah' : perDay ? `About ${perDay} pages a day` : `${pagesLeft} pages left`}
        </Muted>
        {daysLeft ? <Muted className="text-xs">Ramadan in about {daysLeft} days</Muted> : null}
      </View>
    </Card>
  );
}

function StepButton({
  icon,
  label,
  onPress,
}: {
  icon: 'add' | 'remove';
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      onPress={onPress}
      className="h-8 w-8 items-center justify-center rounded-lg border border-ng-amber-line active:opacity-70"
    >
      <Ionicons name={icon} size={16} color={ng.amber} />
    </Pressable>
  );
}
