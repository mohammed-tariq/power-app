import React, { useMemo, useState } from 'react';
import { Modal, Pressable, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { differenceInCalendarDays, format, parseISO } from 'date-fns';

import { Button, Card, Eyebrow, Muted, ProgressBar, Screen, ScreenTitle, SectionTitle } from '../../components/ui';
import { useDatabase } from '../../context/DatabaseContext';
import { addWeekTap, markLevelUpsSeen, setMilestoneDone, startJourney } from '../../db/journeyRepos';
import { AREA_META, areaColor, areaName } from '../../journey/areas';
import { CAMPS_PER_LEVEL, dayKey, lowestArea, missedYesterday, needOf, nightKey, waitOf, weekKey, type AreaState } from '../../journey/engine';
import { useJourney } from '../../journey/useJourney';
import type { AreaKey } from '../../journey/types';
import type { RootStackParamList } from '../../navigation/RootNavigator';
import { fonts, ng } from '../../theme/nightGarden';
import { NightCheckinSheet } from './NightCheckinSheet';

type Nav = NativeStackNavigationProp<RootStackParamList>;

/** Journey home: your Journey Level, tonight's check-in, this week's targets and what's next. */
export function JourneyScreen() {
  const navigation = useNavigation<Nav>();
  const { db, bump } = useDatabase();
  const { journey, error, reload } = useJourney();
  const [checkin, setCheckin] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const today = dayKey(new Date());
  const night = nightKey(new Date());
  const week = weekKey(today);

  if (!journey) {
    return (
      <Screen>
        <ScreenTitle>Journey</ScreenTitle>
        {error ? (
          <Card>
            <Text className="font-display text-lg text-ng-ink">Journey couldn't load</Text>
            <Muted>{error}</Muted>
            <Button label="Try again" variant="subtle" onPress={() => void reload()} />
          </Card>
        ) : null}
      </Screen>
    );
  }
  const { data, states, level, startDay } = journey;

  if (!data.areas.length) {
    return (
      <Screen>
        <ScreenTitle>Journey</ScreenTitle>
        <Card>
          <Text className="font-display text-lg text-ng-ink">Your ladders aren't here yet</Text>
          <Muted>They load from your account. Make sure you're signed in on the Account screen, then pull to refresh on Today.</Muted>
        </Card>
      </Screen>
    );
  }

  const nightAreas = states.filter((s) => s.area.cadence === 'night');
  const weekAreas = states.filter((s) => s.area.cadence === 'week');
  const doneTonight = nightAreas.every((s) => data.nights.some((n) => n.area === s.area.area && n.day === night));
  const low = lowestArea(states);
  const missed = startDay ? [] : nightAreas.filter((s) => missedYesterday(s.area, data.nights, night)).map((s) => areaName(s.area.area));
  const openMilestones = states
    .flatMap((s) => s.milestones.filter((m) => !m.done_at).map((m) => ({ m, s })))
    .sort((x, y) => x.s.area.camp - y.s.area.camp)
    .slice(0, 3);
  const dayN = startDay ? 0 : differenceInCalendarDays(new Date(), parseISO(journey.firstDay)) + 1;

  const tap = async (area: AreaKey, delta: number) => {
    if (!db) return;
    await addWeekTap(db, area, week, delta);
    bump();
  };

  return (
    <Screen>
      <View className="flex-row items-end justify-between">
        <View>
          <Eyebrow className="text-ng-emerald">{startDay ? `Starts ${format(parseISO(startDay), 'd MMM yyyy')}` : `Day ${dayN}`}</Eyebrow>
          <ScreenTitle>Journey</ScreenTitle>
        </View>
        <Muted className="pb-1">{format(new Date(), 'EEE d MMM')}</Muted>
      </View>

      {startDay ? (
        <Card>
          <Text className="font-display text-lg text-ng-ink">Your camps start counting on {format(parseISO(startDay), 'd MMMM')}</Text>
          <Muted>Practise until then, or start counting from today.</Muted>
          <Button
            label="Start today"
            variant="subtle"
            onPress={() => {
              if (!db) return;
              void startJourney(db, today).then(bump);
            }}
          />
        </Card>
      ) : null}

      <Pressable accessibilityRole="button" onPress={() => navigation.navigate('JourneyNext')}>
        <Card>
          <View className="flex-row items-end justify-between">
            <View>
              <Muted className="text-xs uppercase tracking-[1px]">Journey Level</Muted>
              <Text style={{ fontFamily: fonts.displayBold, fontSize: 46, lineHeight: 50, color: ng.ink }}>{level.level}</Text>
            </View>
            <View className="items-end pb-1">
              <Text className="font-inter-semibold text-[13px] text-ng-ink">
                {level.toNext} camp{level.toNext === 1 ? '' : 's'} to Level {level.level + 1}
              </Text>
              <Muted className="text-xs">{level.total} of 120 camps</Muted>
            </View>
          </View>
          <View className="flex-row gap-[3px]">
            {Array.from({ length: CAMPS_PER_LEVEL }, (_, i) => (
              <View key={i} className="h-2 flex-1 rounded-[3px]" style={{ backgroundColor: i < level.into ? ng.emerald : ng.line }} />
            ))}
          </View>
          <View className="flex-row justify-between">
            {states.map((s) => (
              <View key={s.area.area} className="items-center">
                <Text style={{ fontFamily: fonts.displayBold, fontSize: 15, color: areaColor(s.area.area) }}>{s.area.camp}</Text>
                <Text style={{ fontFamily: fonts.inter, fontSize: 10, color: ng.faint }}>{AREA_META[s.area.area].short}</Text>
              </View>
            ))}
          </View>
        </Card>
      </Pressable>

      {missed.length && !doneTonight ? (
        <View className="flex-row gap-2.5 rounded-2xl border border-ng-amber-line bg-[#2A2410] p-3">
          <Text className="flex-1 font-inter text-[13px] text-ng-ink">
            <Text className="font-inter-semibold text-ng-amber">{missed.join(' and ')} missed last night.</Text> Don't miss twice: tonight the hard-day version is enough.
          </Text>
        </View>
      ) : null}

      <SectionTitle>Tonight</SectionTitle>
      <Pressable accessibilityRole="button" onPress={() => setCheckin(true)}>
        <Card className="flex-row items-center gap-3">
          <View className="h-3 w-3 rounded-full" style={{ backgroundColor: doneTonight ? ng.emerald : ng.lineStrong }} />
          <View className="flex-1">
            <Text className="font-display text-base text-ng-ink">{doneTonight ? 'Tonight is done' : 'Night check-in · 30 sec'}</Text>
            <Muted className="text-xs">
              {nightAreas.map((s) => `${areaName(s.area.area)} ${s.progress.counted}/${s.progress.need}`).join(' · ')}
            </Muted>
          </View>
          <Text className="font-inter-semibold text-[13px] text-ng-emerald">{doneTonight ? 'Edit' : 'Open ›'}</Text>
        </Card>
      </Pressable>

      <SectionTitle action="Sunday review ›" onAction={() => navigation.navigate('JourneyReview')}>
        This week
      </SectionTitle>
      <View className="gap-2">
        {weekAreas.map((s) => (
          <WeekRow
            key={s.area.area}
            s={s}
            taps={data.weeks.find((w) => w.area === s.area.area && w.week === week)?.taps ?? 0}
            low={low?.area.area === s.area.area}
            onOpen={() => navigation.navigate('JourneyArea', { area: s.area.area })}
            onTap={(d) => void tap(s.area.area, d)}
          />
        ))}
      </View>

      {openMilestones.length ? (
        <>
          <SectionTitle>Up next</SectionTitle>
          <View className="gap-2">
            {openMilestones.map(({ m, s }) => (
              <Pressable
                key={m.id}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: false }}
                onPress={() => {
                  if (!db || waitOf(m)) return navigation.navigate('JourneyArea', { area: s.area.area });
                  void setMilestoneDone(db, m.id, true).then(bump);
                }}
                className="flex-row items-center gap-3 rounded-2xl border border-ng-line bg-ng-card px-3.5 py-3"
              >
                <View className="h-5 w-5 rounded-md border-[1.5px]" style={{ borderColor: areaColor(s.area.area) }} />
                <View className="flex-1">
                  <Text className="font-inter text-[14px] text-ng-ink">{m.text}</Text>
                  <Muted className="text-xs">
                    {areaName(s.area.area)} · camp {m.level}
                    {m.wait_json ? ' · waiting' : ''}
                  </Muted>
                </View>
              </Pressable>
            ))}
          </View>
        </>
      ) : null}

      {toast ? (
        <Pressable onPress={() => setToast(null)} className="rounded-2xl border border-ng-emerald-line bg-ng-emerald-soft p-3">
          <Text className="font-inter text-[13px] text-ng-ink">{toast}</Text>
        </Pressable>
      ) : null}

      <NightCheckinSheet
        visible={checkin}
        onClose={() => setCheckin(false)}
        states={states}
        nights={data.nights}
        onSaved={setToast}
      />
      <LevelUpModal
        ups={data.unseen}
        level={level.level}
        total={level.total}
        lines={states}
        onDone={() => {
          if (!db) return;
          void markLevelUpsSeen(db, data.unseen.map((u) => u.id)).then(bump);
        }}
      />
    </Screen>
  );
}

function WeekRow({
  s,
  taps,
  low,
  onOpen,
  onTap,
}: {
  s: AreaState;
  taps: number;
  low: boolean;
  onOpen: () => void;
  onTap: (delta: number) => void;
}) {
  const need = needOf(s.line);
  const count = need.count ?? 0;
  const color = areaColor(s.area.area);
  // Self-care's week comes only from the night routine switch; Learning also ticks from course sessions but can be tapped.
  const auto = s.area.area === 'selfcare';
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onOpen}
      className="flex-row items-center gap-3 rounded-2xl border bg-ng-card px-3.5 py-3"
      style={{ borderColor: low ? '#4A2A20' : ng.line }}
    >
      <View className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: color }} />
      <View className="flex-1">
        <Text className="font-inter text-[13.5px] text-ng-ink" numberOfLines={2}>
          {s.lineText || '—'}
        </Text>
        <Muted className="text-[11.5px]">
          {areaName(s.area.area)} · camp {s.area.camp} · {s.progress.counted}/{s.progress.need} weeks
          {low ? ' · needs you' : ''}
          {s.waiting ? ' · waiting' : ''}
        </Muted>
      </View>
      {count ? (
        <View className="flex-row gap-1">
          {Array.from({ length: Math.min(count, 7) }, (_, i) => (
            <View key={i} className="h-2.5 w-2.5 rounded-[3px]" style={{ backgroundColor: i < taps ? color : ng.line }} />
          ))}
        </View>
      ) : null}
      {!auto ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`One more for ${areaName(s.area.area)}`}
          onPress={() => onTap(1)}
          onLongPress={() => onTap(-1)}
          hitSlop={6}
          className="h-8 w-8 items-center justify-center rounded-lg border border-ng-line"
        >
          <Text className="font-inter-semibold text-base text-ng-ink">+</Text>
        </Pressable>
      ) : null}
    </Pressable>
  );
}

function LevelUpModal({
  ups,
  level,
  total,
  lines,
  onDone,
}: {
  ups: { id: string; area: AreaKey; to_camp: number }[];
  level: number;
  total: number;
  lines: AreaState[];
  onDone: () => void;
}) {
  const visible = ups.length > 0;
  const crossed = useMemo(() => {
    const before = total - ups.length;
    return Math.floor(before / CAMPS_PER_LEVEL) < level;
  }, [total, ups.length, level]);
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onDone}>
      <View className="flex-1 items-center justify-center bg-black/80 px-6">
        <View className="w-full gap-4 rounded-3xl border border-ng-line bg-ng-card p-6">
          <Eyebrow className="text-center text-ng-emerald">{crossed ? 'Journey Level up' : 'New camp'}</Eyebrow>
          {crossed ? (
            <Text className="text-center" style={{ fontFamily: fonts.displayBold, fontSize: 80, lineHeight: 84, color: ng.ink }}>
              {level}
            </Text>
          ) : null}
          {ups.map((u) => {
            const st = lines.find((s) => s.area.area === u.area);
            return (
              <View key={u.id} className="gap-1">
                <Text className="font-display text-lg" style={{ color: areaColor(u.area) }}>
                  {areaName(u.area)} → camp {u.to_camp}
                </Text>
                {st?.lineText ? <Muted>New line: {st.lineText}</Muted> : null}
              </View>
            );
          })}
          <Muted className="text-center">{total} camps climbed. Each one came from days you showed up.</Muted>
          <Button label={crossed ? `Level ${level} begins` : 'Keep going'} onPress={onDone} />
        </View>
      </View>
    </Modal>
  );
}
