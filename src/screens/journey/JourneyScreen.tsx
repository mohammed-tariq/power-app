import { TwoWeeksCard } from './TwoWeeksCard';
import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { differenceInCalendarDays, format, parseISO } from 'date-fns';

import { Button, Card, Eyebrow, Muted, Screen, ScreenTitle } from '../../components/ui';
import { useDatabase } from '../../context/DatabaseContext';
import { startJourney } from '../../db/journeyRepos';
import { CAMPS, dayKey, stageOf } from '../../journey/engine';
import { useJourney } from '../../journey/useJourney';
import { fonts, ng } from '../../theme/nightGarden';
import { ChallengeCard } from './ChallengeCard';
import { JourneyTodayCards } from './JourneyToday';
import { LevelTodos } from './LevelTodos';
import { StartOverSheet } from './StartOverSheet';

/**
 * Journey on one screen: where you stand (one shared level, all areas together), what to do
 * tonight, and the to-dos for the next level by area, with a button to move up when you choose.
 */
export function JourneyScreen() {
  const { db, bump } = useDatabase();
  const { journey, error, reload } = useJourney();
  const [startOver, setStartOver] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const today = dayKey(new Date());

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
  const { data, level, startDay } = journey;

  if (!data.areas.length) {
    return (
      <Screen>
        <ScreenTitle>Journey</ScreenTitle>
        <Card>
          <Text className="font-display text-lg text-ng-ink">Your ladders aren't here yet</Text>
          <Muted>They load from your account. Make sure you're signed in on the Account screen, then pull to refresh on Home.</Muted>
        </Card>
      </Screen>
    );
  }

  const dayN = startDay ? 0 : differenceInCalendarDays(new Date(), parseISO(journey.firstDay)) + 1;

  return (
    <Screen>
      <View>
        <Eyebrow className="text-ng-emerald">{startDay ? `Starts ${format(parseISO(startDay), 'd MMM yyyy')}` : `Day ${dayN}`}</Eyebrow>
        <ScreenTitle>Journey</ScreenTitle>
      </View>

      {notice ? (
        <Pressable onPress={() => setNotice(null)} className="rounded-2xl border border-ng-emerald-line bg-ng-emerald-soft p-3">
          <Text className="font-inter text-[13px] text-ng-ink">{notice}</Text>
        </Pressable>
      ) : null}

      {startDay ? (
        <Card>
          <Text className="font-display text-lg text-ng-ink">Your journey starts on {format(parseISO(startDay), 'd MMMM')}</Text>
          <Muted>Practise until then, or start from today.</Muted>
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

      <Card className="gap-3.5">
        <View className="flex-row items-baseline justify-between">
          <Muted className="text-xs">{level.stage} stage</Muted>
          <Muted className="text-xs">
            Level {level.level} of {CAMPS}
          </Muted>
        </View>
        <StageLine level={level.level} firstDay={journey.firstDay} />
      </Card>

      <JourneyTodayCards journey={journey} />

      <TwoWeeksCard journey={journey} />

      <LevelTodos
        journey={journey}
        onMoved={(n) => setNotice(`Welcome to Level ${n}${stageOf(n) !== stageOf(n - 1) ? `: the ${stageOf(n)} stage begins` : ''}. Tonight's line may have changed.`)}
      />

      <ChallengeCard />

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

      <StartOverSheet
        visible={startOver}
        onClose={() => setStartOver(false)}
        onDone={(day) => {
          setStartOver(false);
          setNotice(`Fresh start: back to Level 1, counting from ${format(parseISO(day), 'd MMMM')}.`);
        }}
      />
    </Screen>
  );
}

/** The level line, kept short: the last one passed, where you are, and the next two. */
function StageLine({ level, firstDay }: { level: number; firstDay: string }) {
  const points = [
    { label: level <= 1 ? 'Start' : `Level ${level - 1}`, sub: level <= 1 ? format(parseISO(firstDay), 'd MMM') : 'Passed', state: 'done' as const },
    { label: `Level ${level}`, sub: "You're here", state: 'here' as const },
    ...[1, 2]
      .filter((n) => level + n <= CAMPS)
      .map((n) => ({
        label: `Level ${level + n}`,
        sub: stageOf(level + n) !== stageOf(level) ? stageOf(level + n) : n === 1 ? 'Next' : 'Later',
        state: n === 1 ? ('next' as const) : ('later' as const),
      })),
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
            <Text
              style={{
                fontFamily: p.state === 'here' || p.state === 'done' ? fonts.interSemibold : fonts.inter,
                fontSize: 12.5,
                color: p.state === 'here' ? ng.emerald : p.state === 'later' ? ng.muted : ng.ink,
              }}
            >
              {p.label}
            </Text>
            <Text style={{ fontFamily: fonts.inter, fontSize: 11, color: ng.faint }}>{p.sub}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}
