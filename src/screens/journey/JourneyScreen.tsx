import React, { useMemo, useState } from 'react';
import { Modal, Pressable, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { differenceInCalendarDays, format, parseISO, subDays } from 'date-fns';

import { Button, Card, Eyebrow, Muted, Screen, ScreenTitle } from '../../components/ui';
import { Segmented } from '../../components/ui/kit';
import { useDatabase } from '../../context/DatabaseContext';
import { markLevelUpsSeen, startJourney } from '../../db/journeyRepos';
import { areaColor, areaName } from '../../journey/areas';
import { CAMPS, CAMPS_PER_LEVEL, dayKey, missedYesterday, needOf, nightKey, weekFill, weekKey, type AreaState } from '../../journey/engine';
import { useJourney } from '../../journey/useJourney';
import type { AreaKey } from '../../journey/types';
import type { RootStackParamList } from '../../navigation/RootNavigator';
import { fonts, ng } from '../../theme/nightGarden';
import { AreaRow } from './AreaRow';
import { ChallengeCard, ChallengeHistory } from './ChallengeCard';
import { JourneyTodayCards, stageOf } from './JourneyToday';
import { StartOverSheet } from './StartOverSheet';

type Nav = NativeStackNavigationProp<RootStackParamList>;
/** Today: what to tick. Progress: how you're doing. */
type JourneyTab = 'today' | 'progress';

/**
 * Journey tab, in two parts: Today (Daily, This week, To do once: everything to tick) and Progress
 * (your stage and level line, then each area's camp and the 14 days that decide it).
 */
export function JourneyScreen() {
  const navigation = useNavigation<Nav>();
  const { db, bump } = useDatabase();
  const { journey, error, reload } = useJourney();
  const [tab, setTab] = useState<JourneyTab>('today');
  const [startOver, setStartOver] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const today = dayKey(new Date());
  const night = nightKey(new Date());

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
  const tonightCounts = nightAreas.every((s) => data.nights.some((n) => n.area === s.area.area && n.day === night && n.status !== 'miss'));
  const missed = startDay ? [] : nightAreas.filter((s) => missedYesterday(s.area, data.nights, night)).map((s) => areaName(s.area.area));
  const dayN = startDay ? 0 : differenceInCalendarDays(new Date(), parseISO(journey.firstDay)) + 1;
  // Weeks close themselves from your taps. Only a week that fell short asks whether it was a hard week.
  const lastWeek = weekKey(dayKey(subDays(new Date(), 7)));
  const short = startDay
    ? []
    : states.filter((s) => {
        if (s.area.cadence !== 'week' || lastWeek < weekKey(s.area.camp_started)) return false;
        const row = data.weeks.find((w) => w.area === s.area.area && w.week === lastWeek);
        return !row?.status && !weekFill(row, needOf(s.line));
      });

  return (
    <Screen>
      <View className="flex-row items-end justify-between">
        <View>
          <Eyebrow className="text-ng-emerald">{startDay ? `Starts ${format(parseISO(startDay), 'd MMM yyyy')}` : `Day ${dayN}`}</Eyebrow>
          <ScreenTitle>Journey</ScreenTitle>
        </View>
      </View>

      {notice ? (
        <Pressable onPress={() => setNotice(null)} className="rounded-2xl border border-ng-emerald-line bg-ng-emerald-soft p-3">
          <Text className="font-inter text-[13px] text-ng-ink">{notice}</Text>
        </Pressable>
      ) : null}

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

      <Segmented<JourneyTab>
        options={[
          { value: 'today', label: 'Today' },
          { value: 'progress', label: 'Progress' },
        ]}
        value={tab}
        onChange={setTab}
      />

      {tab === 'today' ? (
        <>
        {missed.length && !tonightCounts ? (
          <View className="flex-row gap-2.5 rounded-2xl border border-ng-amber-line bg-[#2A2410] p-3">
            <Text className="flex-1 font-inter text-[13px] text-ng-ink">
              <Text className="font-inter-semibold text-ng-amber">{missed.join(' and ')} missed last night.</Text> Don't miss twice: tonight the basics are enough.
            </Text>
          </View>
        ) : null}

          <JourneyTodayCards journey={journey} />
          <ChallengeCard />
        </>
      ) : (
        <>
        <Pressable accessibilityRole="button" accessibilityLabel={`Journey level ${level.level}. See what gets you to the next level`} onPress={() => navigation.navigate('JourneyNext')}>
          <Card className="gap-3.5">
            <View className="flex-row items-baseline justify-between">
              <Muted className="text-xs">{stageOf(level.level)} stage</Muted>
              <Muted className="text-xs">
                {level.toNext} camp{level.toNext === 1 ? '' : 's'} to Level {level.level + 1}
              </Muted>
            </View>
            <CheckpointTrail level={level.level} toNext={level.toNext} firstDay={journey.firstDay} />
            <View className="gap-1.5">
              <View className="flex-row gap-[3px]">
                {Array.from({ length: CAMPS_PER_LEVEL }, (_, i) => (
                  <View key={i} className="h-1.5 flex-1 rounded-[3px]" style={{ backgroundColor: i < level.into ? ng.emerald : ng.line }} />
                ))}
              </View>
              <Muted className="text-[11.5px]">
                {level.into} of {CAMPS_PER_LEVEL} camps · any area's camp counts
              </Muted>
            </View>
          </Card>
        </Pressable>

        {short.length ? (
          <Pressable accessibilityRole="button" onPress={() => navigation.navigate('JourneyReview', { week: lastWeek })}>
            <View className="flex-row items-center gap-2.5 rounded-2xl border border-ng-amber-line bg-[#2A2410] p-3">
              <Text className="flex-1 font-inter text-[13px] text-ng-ink">
                <Text className="font-inter-semibold text-ng-amber">Was last week a hard week for {short.map((x) => areaName(x.area.area)).join(', ')}?</Text> It didn't reach the target, and a hard week still counts.
              </Text>
              <Text className="font-inter-semibold text-[13px] text-ng-amber">Review ›</Text>
            </View>
          </Pressable>
        ) : null}

        <Card style={{ gap: 2, paddingBottom: 6 }}>
          <Text className="font-display text-base text-ng-ink">Your 8 areas</Text>
          {dayN <= 14 ? (
            <Muted className="text-[11.5px]">
              Each camp is 2 weeks · {tonightCounts ? 'tonight counts ✓' : 'tick tonight under Today'} · tap an area for its mountain
            </Muted>
          ) : null}
          {states.map((s, i) => (
            <AreaRow
              key={s.area.area}
              s={s}
              nights={data.nights}
              weeks={data.weeks}
              today={today}
              night={night}
              first={i === 0}
              onPress={() => navigation.navigate('JourneyArea', { area: s.area.area })}
            />
          ))}
        </Card>

        <ChallengeHistory />

        {/* Rarely needed, so it sits at the very end. */}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Start over: pick a first day and clear progress"
          onPress={() => setStartOver(true)}
          hitSlop={8}
          className="flex-row items-center justify-center gap-1.5 py-2"
        >
          <Ionicons name="refresh" size={13} color={ng.faint} />
          <Text className="font-inter text-[12.5px] text-ng-faint">Start over from a new first day</Text>
        </Pressable>
        </>
      )}

      <StartOverSheet
        visible={startOver}
        onClose={() => setStartOver(false)}
        onDone={(day) => {
          setStartOver(false);
          setTab('today');
          setNotice(`Fresh start: every area is at camp 1, counting from ${format(parseISO(day), 'd MMMM')}.`);
        }}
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

/** The journey line, kept short: the last checkpoint passed, where you are, and the next two. */
function CheckpointTrail({ level, toNext, firstDay }: { level: number; toNext: number; firstDay: string }) {
  const points = [
    { label: level <= 1 ? 'Start' : `Level ${level - 1}`, sub: level <= 1 ? format(parseISO(firstDay), 'd MMM') : 'Passed', state: 'done' as const },
    { label: `Level ${level}`, sub: "You're here", state: 'here' as const },
    ...[1, 2]
      .filter((n) => level + n <= CAMPS)
      .map((n) => ({ label: `Level ${level + n}`, sub: `${toNext + (n - 1) * CAMPS_PER_LEVEL} camps`, state: n === 1 ? ('next' as const) : ('later' as const) })),
  ];
  const step = 100 / points.length;
  return (
    <View>
      <View className="absolute h-0.5" style={{ left: `${step / 2}%`, right: `${step / 2}%`, top: 12, backgroundColor: ng.lineStrong }} />
      <View className="absolute h-1 rounded-full" style={{ left: `${step / 2}%`, width: `${step}%`, top: 11, backgroundColor: ng.emerald }} />
      <View className="flex-row">
        {points.map((p) => (
          <View key={p.label} className="flex-1 items-center gap-1">
            <View
              className="h-[26px] w-[26px] items-center justify-center rounded-full"
              style={{
                backgroundColor: p.state === 'done' ? ng.emerald : ng.card,
                borderWidth: p.state === 'here' ? 3 : p.state === 'done' ? 0 : 1.5,
                borderColor: p.state === 'here' ? ng.emerald : ng.lineStrong,
                borderStyle: p.state === 'later' ? 'dashed' : 'solid',
              }}
            >
              {p.state === 'done' ? <Text style={{ color: ng.bg, fontSize: 13, fontFamily: fonts.interSemibold }}>✓</Text> : null}
            </View>
            <Text style={{ fontFamily: p.state === 'here' || p.state === 'done' ? fonts.interSemibold : fonts.inter, fontSize: 12.5, color: p.state === 'here' ? ng.emerald : p.state === 'later' ? ng.muted : ng.ink }}>
              {p.label}
            </Text>
            <Text style={{ fontFamily: fonts.inter, fontSize: 11, color: ng.faint }}>{p.sub}</Text>
          </View>
        ))}
      </View>
    </View>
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
