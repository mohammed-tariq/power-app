import React, { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { addDays, format, parseISO } from 'date-fns';

import { Card, Muted, ProgressRing } from '../../components/ui';
import { useDatabase } from '../../context/DatabaseContext';
import { addTargetTap, setMilestoneDone, upsertNight } from '../../db/journeyRepos';
import { areaColor, areaName } from '../../journey/areas';
import { deenTonight, type DeenTonight } from '../../journey/autoTicks';
import { dayKey, isCounted, needOf, nightKey, targetTaps, waitOf, weekKey, weekTargets, type AreaState } from '../../journey/engine';
import { deenStatus, habitStatus, saveRoutine, savedAnswers } from '../../journey/tonight';
import type { JourneyItemRow } from '../../journey/types';
import { type Journey, useJourney } from '../../journey/useJourney';
import type { RootStackParamList } from '../../navigation/RootNavigator';
import { fonts, ng } from '../../theme/nightGarden';
import { JourneyMountain } from './JourneyMountain';

type Nav = NativeStackNavigationProp<RootStackParamList>;

/** The app's Today tab shows only the mountain: where you are, one tap from Journey. */
export function JourneyMountainCard() {
  const { journey } = useJourney();
  const navigation = useNavigation<Nav>();
  if (!journey || !journey.data.areas.length) return null;
  const { states, level } = journey;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Journey level ${level.level}. Open Journey`} onPress={() => navigation.navigate('Main', { screen: 'Journey' })}>
      <Card className="overflow-hidden" style={{ gap: 0, padding: 0 }}>
        <JourneyMountain camps={states.map((s) => ({ area: s.area.area, camp: s.area.camp }))} />
        <View className="flex-row items-center gap-2.5 px-[18px] pb-4 pt-1">
          <View className="flex-1">
            <Text className="font-display text-base text-ng-ink">
              Level {level.level} <Text className="font-inter text-[13px] text-ng-muted">· {stageOf(level.level)}</Text>
            </Text>
            <Muted className="text-xs">
              {journey.startDay
                ? `Camps start counting on ${format(parseISO(journey.startDay), 'd MMM')}`
                : `${level.toNext} camp${level.toNext === 1 ? '' : 's'} to Level ${level.level + 1}`}
            </Muted>
          </View>
          <Text className="font-inter-semibold text-[13px] text-ng-emerald">Journey ›</Text>
        </View>
      </Card>
    </Pressable>
  );
}

/**
 * Journey's Today tab: everything to tick, kept apart by rhythm. Daily resets each night, This week
 * fills over the week, and To do once holds the one-off tasks.
 */
export function JourneyTodayCards({ journey }: { journey: Journey }) {
  return (
    <>
      <DailyCard journey={journey} />
      <WeekCard journey={journey} />
      <OnceCard journey={journey} />
    </>
  );
}

export const stageOf = (level: number) => (level <= 5 ? 'Foundation' : level <= 10 ? 'Build' : 'Mastery');

function CardHead({ title, hint, right }: { title: string; hint: string; right?: React.ReactNode }) {
  return (
    <View className="flex-row items-center justify-between">
      <View className="flex-1">
        <Text className="font-display text-base text-ng-ink">{title}</Text>
        <Text className="font-inter text-[11.5px] text-ng-faint">{hint}</Text>
      </View>
      {right}
    </View>
  );
}

/** A row with the area's colour bar on the left. */
function Row({ color, children, first }: { color: string; children: React.ReactNode; first?: boolean }) {
  return (
    <View className="flex-row items-center gap-2.5 py-2.5" style={{ borderTopWidth: first ? 0 : 1, borderTopColor: ng.line }}>
      <View className="w-[3px] self-stretch rounded-full" style={{ backgroundColor: color }} />
      {children}
    </View>
  );
}

function Check({ on, color, onPress, label }: { on: boolean; color: string; onPress?: () => void; label: string }) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: on }}
      accessibilityLabel={label}
      onPress={onPress}
      disabled={!onPress}
      hitSlop={8}
      className="h-6 w-6 items-center justify-center rounded-full"
      style={{ borderWidth: 1.5, borderColor: on ? color : ng.lineStrong, backgroundColor: on ? color : 'transparent' }}
    >
      {on ? <Text style={{ color: ng.bg, fontSize: 13, fontFamily: fonts.interSemibold }}>✓</Text> : null}
    </Pressable>
  );
}

function Square({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label === '+' ? 'One more' : 'One fewer'}
      onPress={onPress}
      className="h-[34px] w-[34px] items-center justify-center rounded-[10px] border border-ng-line-strong"
    >
      <Text className="font-inter-semibold text-[17px] text-ng-ink">{label}</Text>
    </Pressable>
  );
}

function Pill({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      onPress={onPress}
      className="h-[34px] justify-center rounded-[10px] px-3.5"
      style={{ borderWidth: 1, borderColor: on ? ng.ink : ng.lineStrong, backgroundColor: on ? ng.ink : 'transparent' }}
    >
      <Text style={{ fontFamily: fonts.interSemibold, fontSize: 12.5, color: on ? ng.bg : ng.muted }}>{label}</Text>
    </Pressable>
  );
}

/** Tonight's ticks for Deen, Habits and Self-care. Each change counts the night straight away. */
function DailyCard({ journey }: { journey: Journey }) {
  const { db, revision, bump } = useDatabase();
  const { states, data } = journey;
  const night = nightKey(new Date());
  const deen = states.find((s) => s.area.area === 'deen');
  const habits = states.find((s) => s.area.area === 'habits');
  const selfcare = states.find((s) => s.area.area === 'selfcare');
  const deenNeed = deen?.season?.need ?? needOf(deen?.line);
  const maxCigs = needOf(habits?.line).maxCigs ?? 0;
  const dSaved = savedAnswers(data.nights, 'deen', night);
  const hSaved = savedAnswers(data.nights, 'habits', night);
  const routine = savedAnswers(data.nights, 'selfcare', night).routine ?? false;
  const hard = dSaved.hard ?? hSaved.hard ?? false;
  const cigs = hSaved.cigs ?? 0;
  const pmo = hSaved.pmo ?? null;
  const [auto, setAuto] = useState<DeenTonight | null>(null);
  // Camps 1–2 tick the rest of Deen's line from the Deen tab; later camps (and Ramadan) add adhkar and Quran you tick here.
  const restIsAuto = !!deen && deen.area.camp <= 2 && !deen.season;
  const rest = dSaved.rest ?? (restIsAuto && !!auto?.restAuto);

  useEffect(() => {
    if (!db || !deen) return;
    let live = true;
    void deenTonight(db, night, deenNeed).then((t) => {
      if (!live) return;
      setAuto(t);
      // Prayers logged on the prayer card count on their own: write the night once it counts.
      const r = dSaved.rest ?? (restIsAuto && t.restAuto);
      const status = deenStatus(t.prayersOk, { rest: r, hard });
      const row = data.nights.find((n) => n.area === 'deen' && n.day === night);
      if (isCounted({ status }) && row?.status !== status) void upsertNight(db, 'deen', night, status, { rest: r, hard }).then(bump);
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, night, revision]);

  const saveDeen = async (next: { rest: boolean; hard: boolean }) => {
    if (!db || !deen) return;
    const t = await deenTonight(db, night, deenNeed);
    await upsertNight(db, 'deen', night, deenStatus(t.prayersOk, next), next);
  };
  const saveHabits = async (p: Partial<{ cigs: number; pmo: boolean | null; hard: boolean }>) => {
    if (!db || !habits) return;
    const next = { cigs, pmo, hard, ...p };
    await upsertNight(db, 'habits', night, habitStatus(next, maxCigs), next);
    bump();
  };
  const toggleHard = async () => {
    await saveDeen({ rest, hard: !hard });
    await saveHabits({ hard: !hard });
  };

  const prayersOk = !!auto?.prayersOk;
  // The ring counts what you've answered, not what went well: an honest "No" still completes your check-in.
  // Whether the night counts shows on the Habits row and on the Progress strips.
  const habitsAnswered = data.nights.some((n) => n.area === 'habits' && n.day === night);
  const habitsCounted = cigs <= maxCigs && pmo === true;
  const items = [deen ? prayersOk && (rest || hard) : null, habits ? habitsAnswered : null, habits ? pmo !== null : null, selfcare ? routine : null].filter(
    (x): x is boolean => x !== null,
  );
  const done = items.filter(Boolean).length;
  const required = (auto?.required ?? []).map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join(' + ');

  return (
    <Card style={{ gap: 4 }}>
      <CardHead
        title="Daily"
        hint="Resets every night · counts for Deen, Habits, Self-care"
        right={
          <View className="flex-row items-center gap-2">
            <Muted className="text-xs">
              {done} of {items.length}
            </Muted>
            <ProgressRing size={30} stroke={3} value={items.length ? done / items.length : 0}>
              {null}
            </ProgressRing>
          </View>
        }
      />
      {deen ? (
        <Row color={areaColor('deen')} first>
          <View className="flex-1">
            <Text className="font-inter text-[14px] text-ng-ink">Prayers</Text>
            <Text className="font-inter text-[11.5px] text-ng-faint">{required ? `${required} · from your prayer card` : 'From your prayer card'}</Text>
          </View>
          <Check on={prayersOk} color={areaColor('deen')} label="Camp prayers logged" />
        </Row>
      ) : null}
      {deen && !restIsAuto && !hard ? (
        <Row color={areaColor('deen')}>
          <View className="flex-1">
            <Text className="font-inter text-[14px] text-ng-ink">The rest of Deen's line</Text>
            <Text className="font-inter text-[11.5px] text-ng-faint" numberOfLines={1}>
              {deen.season?.line ?? deen.lineText}
            </Text>
          </View>
          <Check on={rest} color={areaColor('deen')} label="Rest of Deen's line done" onPress={() => void saveDeen({ rest: !rest, hard }).then(bump)} />
        </Row>
      ) : null}
      {habits ? (
        <>
          <Row color={areaColor('habits')}>
            <View className="flex-1">
              <Text className="font-inter text-[14px] text-ng-ink">Cigarettes</Text>
              <Text className="font-inter text-[11.5px]" style={{ color: cigs > maxCigs ? ng.danger : ng.faint }}>
                {cigs > maxCigs ? `Over the limit of ${maxCigs}` : maxCigs ? `Limit ${maxCigs} · ${maxCigs - cigs} left` : 'Smoke-free at this camp'}
              </Text>
            </View>
            <Square label="−" onPress={() => void saveHabits({ cigs: Math.max(0, cigs - 1) })} />
            <Text className="w-5 text-center font-display text-lg text-ng-ink">{cigs}</Text>
            <Square label="+" onPress={() => void saveHabits({ cigs: cigs + 1 })} />
          </Row>
          <Row color={areaColor('habits')}>
            <Text className="flex-1 font-inter text-[14px] text-ng-ink">PMO-free</Text>
            <Pill label="Yes" on={pmo === true} onPress={() => void saveHabits({ pmo: true })} />
            <Pill label="No" on={pmo === false} onPress={() => void saveHabits({ pmo: false })} />
          </Row>
          {habitsAnswered && pmo !== null && !habitsCounted ? (
            <Text className="pb-1 pl-[13px] font-inter text-[12px] text-ng-muted">
              {maxCigs
                ? `Habits not counted tonight. Don't miss twice: tomorrow just the two basics, ${maxCigs} or fewer cigarettes and PMO-free.`
                : "Habits not counted tonight. Don't miss twice: tomorrow just the two basics, smoke-free and PMO-free."}
            </Text>
          ) : null}
        </>
      ) : null}
      {selfcare ? (
        <Row color={areaColor('selfcare')}>
          <View className="flex-1">
            <Text className="font-inter text-[14px] text-ng-ink">Night routine</Text>
            <Text className="font-inter text-[11.5px] text-ng-faint">Counts toward Self-care's week</Text>
          </View>
          <Check
            on={routine}
            color={areaColor('selfcare')}
            label="Night routine done"
            onPress={() => {
              if (!db) return;
              void saveRoutine(db, night, !routine, data.nights).then(bump);
            }}
          />
        </Row>
      ) : null}
      <Pressable accessibilityRole="button" onPress={() => void toggleHard().then(bump)} hitSlop={6} className="pt-1.5">
        <Text className="font-inter-semibold text-[12.5px]" style={{ color: hard ? ng.muted : ng.amber }}>
          {hard ? 'Hard day on: the minimum counts tonight · Undo' : 'Hard day? Keep it to the minimum'}
        </Text>
      </Pressable>
    </Card>
  );
}

/** This week's targets for the weekly areas, each with a big +. Finished ones drop to the bottom line. */
function WeekCard({ journey }: { journey: Journey }) {
  const { db, bump } = useDatabase();
  const today = dayKey(new Date());
  const week = weekKey(today);
  const rows = journey.states
    .filter((s) => s.area.cadence === 'week')
    .flatMap((s) => {
      const taps = targetTaps(journey.data.weeks.find((w) => w.area === s.area.area && w.week === week));
      return weekTargets(needOf(s.line)).map((t) => ({ s, t, n: taps[t.key] ?? 0 }));
    });
  const open = rows.filter((r) => r.n < r.t.count);
  const finished = rows.filter((r) => r.n >= r.t.count);
  const label = (r: (typeof rows)[number]) => r.t.label || (r.s.area.area === 'selfcare' ? 'Night routine nights' : areaName(r.s.area.area));
  const tap = async (s: AreaState, key: string, delta: number) => {
    if (!db) return;
    await addTargetTap(db, s.area.area, week, key, delta, today);
    bump();
  };

  return (
    <Card style={{ gap: 4 }}>
      <CardHead
        title="This week"
        hint={`${format(parseISO(week), 'EEE d')} – ${format(addDays(parseISO(week), 6), 'EEE d MMM')} · tap + each time`}
        right={
          <Muted className="text-xs">
            {finished.length} of {rows.length} done
          </Muted>
        }
      />
      {open.map((r, i) => {
        const color = areaColor(r.s.area.area);
        // Self-care fills from the Daily card's night routine, so it has no + of its own.
        const auto = r.s.area.area === 'selfcare';
        return (
          <Row key={`${r.s.area.area}-${r.t.key}`} color={color} first={i === 0}>
            <View className="min-w-0 flex-1 gap-1.5">
              <Text className="font-inter text-[14px] text-ng-ink">{label(r)}</Text>
              <View className="flex-row items-center gap-[3px]">
                {Array.from({ length: Math.min(r.t.count, 7) }, (_, k) => (
                  <View key={k} className="h-[5px] w-4 rounded-full" style={{ backgroundColor: k < r.n ? color : ng.line }} />
                ))}
                <Text className="ml-1.5 font-inter text-[11.5px] text-ng-faint">
                  {r.n}/{r.t.count}
                  {auto ? ' · from Daily' : ''}
                </Text>
              </View>
            </View>
            {!auto ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`One more: ${label(r)}. Hold to take one back.`}
                onPress={() => void tap(r.s, r.t.key, 1)}
                onLongPress={() => void tap(r.s, r.t.key, -1)}
                className="h-[38px] w-[38px] items-center justify-center rounded-[11px] border"
                style={{ borderColor: color }}
              >
                <Text style={{ fontFamily: fonts.interSemibold, fontSize: 18, color }}>+</Text>
              </Pressable>
            ) : null}
          </Row>
        );
      })}
      <View className="pt-2" style={{ borderTopWidth: open.length ? 1 : 0, borderTopColor: ng.line }}>
        <Text className="font-inter text-[11.5px] text-ng-faint">
          {finished.length ? (
            <>
              <Text style={{ color: ng.emerald }}>✓ Done this week: </Text>
              {finished.map(label).join(', ')}
            </>
          ) : (
            'Hold a + to take one back.'
          )}
        </Text>
      </View>
    </Card>
  );
}

/** One-off tasks: your last finished one and the next two, each with the end of its camp as a soft deadline. */
function OnceCard({ journey }: { journey: Journey }) {
  const { db, bump } = useDatabase();
  const navigation = useNavigation<Nav>();
  const today = dayKey(new Date());
  const all = journey.states.flatMap((s) => s.milestones.map((m) => ({ m, s })));
  const lockedUntil = (m: JourneyItemRow) => {
    const w = waitOf(m);
    return w?.until && today < w.until ? w.until : null;
  };
  const open = all
    .filter(({ m }) => !m.done_at)
    .sort((x, y) => Number(!!lockedUntil(x.m)) - Number(!!lockedUntil(y.m)) || x.s.area.camp - y.s.area.camp || x.m.sort_order - y.m.sort_order);
  // The last task you finished, from any camp, so ticking one doesn't make it vanish.
  const lastDone = journey.data.items.filter((m) => m.kind === 'milestone' && m.done_at).sort((x, y) => (y.done_at ?? 0) - (x.done_at ?? 0))[0];
  const lastState = lastDone && journey.states.find((s) => s.area.area === lastDone.area);
  const last = lastDone && lastState ? { m: lastDone, s: lastState } : undefined;
  const shown = [...(last ? [last] : []), ...open.slice(0, 2)];
  if (!shown.length) return null;

  const aim = (s: AreaState) => {
    const end = dayKey(addDays(parseISO(s.area.camp_started), 13));
    return end >= today ? `aim by ${format(parseISO(end), 'd MMM')}` : `holding camp ${s.area.camp + 1}`;
  };

  return (
    <Card style={{ gap: 4 }}>
      <CardHead
        title="To do once"
        hint="Each area climbs when its tasks are done"
        right={
          <Pressable onPress={() => navigation.navigate('JourneyNext')} hitSlop={8}>
            <Text className="font-inter-semibold text-[12.5px] text-ng-emerald">All tasks ›</Text>
          </Pressable>
        }
      />
      {shown.map(({ m, s }, i) => {
        const color = areaColor(s.area.area);
        const locked = !m.done_at ? lockedUntil(m) : null;
        const wait = waitOf(m);
        return (
          <Pressable
            key={m.id}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: !!m.done_at, disabled: !!locked }}
            onPress={() => {
              if (!db || locked) return;
              void setMilestoneDone(db, m.id, !m.done_at).then(bump);
            }}
            className="flex-row items-start gap-2.5 py-2.5"
            style={{ borderTopWidth: i === 0 ? 0 : 1, borderTopColor: ng.line }}
          >
            <View
              className="mt-[1px] h-5 w-5 items-center justify-center rounded-md"
              style={{ borderWidth: 1.5, borderColor: color, backgroundColor: m.done_at ? color : 'transparent' }}
            >
              {m.done_at ? <Text style={{ color: ng.bg, fontSize: 12, fontFamily: fonts.interSemibold }}>✓</Text> : null}
            </View>
            <View className="flex-1">
              <Text className="font-inter text-[14px]" style={{ color: m.done_at ? ng.faint : ng.ink, textDecorationLine: m.done_at ? 'line-through' : 'none' }}>
                {m.text}
              </Text>
              <Text className="font-inter text-[11.5px]" style={{ color: locked || (wait && !m.done_at) ? ng.amber : ng.faint }}>
                {areaName(s.area.area)} · camp {m.level} ·{' '}
                {m.done_at ? 'done' : locked ? `opens ${format(parseISO(locked), 'd MMM')}` : wait ? `waiting: ${wait.why}` : aim(s)}
              </Text>
            </View>
          </Pressable>
        );
      })}
    </Card>
  );
}
