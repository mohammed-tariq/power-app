import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import { addDays, format, isSunday, parseISO, subDays } from 'date-fns';

import { Button, Card, Muted, Screen } from '../../components/ui';
import { StackHeader } from '../../components/ui/kit';
import { useDatabase } from '../../context/DatabaseContext';
import { setWeekStatus } from '../../db/journeyRepos';
import { areaColor, areaName } from '../../journey/areas';
import { dayKey, needOf, targetTaps, weekFill, weekKey, weekTargets } from '../../journey/engine';
import { useJourney } from '../../journey/useJourney';
import type { AreaKey, WeekStatus } from '../../journey/types';
import type { RootStackParamList } from '../../navigation/RootNavigator';
import { ng } from '../../theme/nightGarden';

const CHOICES: { v: WeekStatus; label: string }[] = [
  { v: 'kept', label: 'Kept' },
  { v: 'hard', label: 'Hard week' },
  { v: 'missed', label: 'Not this week' },
];

/**
 * Sunday review: one answer per weekly area, pre-filled from the week's taps. On Sunday it closes
 * this week; early in the week it closes last week if you missed reviewing it.
 */
export function JourneyReviewScreen() {
  const navigation = useNavigation();
  const params = useRoute<RouteProp<RootStackParamList, 'JourneyReview'>>().params;
  const { db, bump } = useDatabase();
  const { journey } = useJourney();
  const [answers, setAnswers] = useState<Partial<Record<AreaKey, WeekStatus>>>({});

  const today = dayKey(new Date());
  const lastWeek = weekKey(dayKey(subDays(new Date(), 7)));
  const weekAreas = journey?.states.filter((s) => s.area.cadence === 'week') ?? [];
  const week = useMemo(() => {
    if (params?.week) return params.week;
    if (!journey || isSunday(new Date())) return weekKey(today);
    const unreviewed = weekAreas.some((s) => !journey.data.weeks.find((w) => w.area === s.area.area && w.week === lastWeek)?.status);
    return unreviewed && lastWeek >= weekKey(journey.data.areas.map((a) => a.camp_started).sort()[0] ?? today) ? lastWeek : weekKey(today);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [journey, today, lastWeek, params?.week]);

  useEffect(() => {
    if (!journey) return;
    const pre: Partial<Record<AreaKey, WeekStatus>> = {};
    for (const s of weekAreas) {
      const row = journey.data.weeks.find((w) => w.area === s.area.area && w.week === week);
      const fill = weekFill(row, needOf(s.line));
      if (row?.status) pre[s.area.area] = row.status;
      else if (fill) pre[s.area.area] = fill;
    }
    setAnswers(pre);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [journey, week]);

  if (!journey) return <Screen withNav={false}>{null}</Screen>;

  const save = async () => {
    if (!db) return;
    for (const [area, status] of Object.entries(answers)) await setWeekStatus(db, area as AreaKey, week, status!);
    bump();
    navigation.goBack();
  };

  const range = `${format(parseISO(week), 'd MMM')} – ${format(addDays(parseISO(week), 6), 'd MMM')}`;

  return (
    <Screen withNav={false}>
      <StackHeader title="Sunday review" subtitle={`${range} · about 2 minutes`} />
      <Muted>Taps from the week are filled in. A hard week still counts toward your camp.</Muted>
      {weekAreas.map((s) => {
        const row = journey.data.weeks.find((w) => w.area === s.area.area && w.week === week);
        const targets = weekTargets(needOf(s.line));
        const taps = targetTaps(row);
        const done = targets.reduce((n, t) => n + Math.min(taps[t.key] ?? 0, t.count), 0);
        const of = targets.reduce((n, t) => n + t.count, 0);
        const v = answers[s.area.area];
        return (
          <Card key={s.area.area} className="gap-2 p-4">
            <View className="flex-row justify-between">
              <Text className="font-inter-semibold text-[11px] uppercase tracking-[1px]" style={{ color: areaColor(s.area.area) }}>
                {areaName(s.area.area)} · camp {s.area.camp}
              </Text>
              <Muted className="text-xs">
                {of ? `${done}/${of}` : 0} done
              </Muted>
            </View>
            <Text className="font-inter text-[14px] text-ng-ink">{s.lineText}</Text>
            {targets.length > 1
              ? targets.map((t) => (
                  <Muted key={t.key} className="text-xs">
                    {t.label}: {Math.min(taps[t.key] ?? 0, t.count)}/{t.count}
                  </Muted>
                ))
              : null}
            {s.line?.hard ? <Muted className="text-xs">Hard week: {s.line.hard}</Muted> : null}
            <View className="flex-row gap-1.5">
              {CHOICES.map((c) => (
                <Pressable
                  key={c.v}
                  accessibilityRole="button"
                  accessibilityState={{ selected: v === c.v }}
                  onPress={() => setAnswers((a) => ({ ...a, [s.area.area]: c.v }))}
                  className={`h-9 flex-1 items-center justify-center rounded-xl ${v === c.v ? 'bg-ng-ink' : 'border border-ng-line'}`}
                >
                  <Text className={`font-inter-semibold text-[13px] ${v === c.v ? 'text-ng-bg' : 'text-ng-muted'}`}>{c.label}</Text>
                </Pressable>
              ))}
            </View>
          </Card>
        );
      })}
      <Button label="Close the week" onPress={() => void save()} />
      <Text className="text-center font-inter text-xs" style={{ color: ng.faint }}>
        This week counts toward your camps from Monday.
      </Text>
    </Screen>
  );
}
