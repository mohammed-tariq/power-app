import React, { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { format, parseISO, subDays } from 'date-fns';

import { Card, Muted, ProgressRing } from '../../components/ui';
import { useDatabase } from '../../context/DatabaseContext';
import { upsertNight } from '../../db/journeyRepos';
import { clearFardPrayer, upsertFardPrayer } from '../../db/prayerRepos';
import type { FardPrayerKey } from '../../db/types';
import { areaColor } from '../../journey/areas';
import { deenTonight, type DeenTonight } from '../../journey/autoTicks';
import { dayKey, isCounted, needOf, nightKey } from '../../journey/engine';
import { deenStatus, habitsKept, habitsOn, saveHabitsNight, saveRoutine, savedAnswers } from '../../journey/tonight';
import type { Journey } from '../../journey/useJourney';
import { fonts, ng } from '../../theme/nightGarden';

/** Journey's Today: tonight's check-in. Weekly counters sit with each area's tasks. */
export function JourneyTodayCards({ journey }: { journey: Journey }) {
  return <DailyCard journey={journey} />;
}


export function CardHead({ title, hint, right }: { title: string; hint: string; right?: React.ReactNode }) {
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

export function Check({ on, color, onPress, label }: { on: boolean; color: string; onPress?: () => void; label: string }) {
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

export function Pill({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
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
  const h = habitsOn(data.nights, night);
  const routine = savedAnswers(data.nights, 'selfcare', night).routine ?? false;
  const hard = dSaved.hard ?? h.hard;
  const { cigs, pmo } = h;
  const [auto, setAuto] = useState<DeenTonight | null>(null);
  // The habit rows edit the day picked on the week strip; tonight unless you tap another.
  const [picked, setPicked] = useState<string | null>(null);
  const day = picked && picked >= journey.firstDay && picked <= night ? picked : night;
  const sel = day === night ? h : habitsOn(data.nights, day);
  const week = Array.from({ length: 7 }, (_, k) => dayKey(subDays(parseISO(night), 6 - k))).filter((d) => d >= journey.firstDay);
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
  const saveHabits = async (p: Partial<{ cigs: number; pmo: boolean }>) => {
    if (!db || !habits) return;
    await saveHabitsNight(db, day, { cigs: sel.cigs, pmo: sel.pmo, hard: day === night ? hard : sel.hard, ...p }, maxCigs);
    bump();
  };
  // Tick a required prayer here (or untick it); it's the same salah log the Deen tab writes.
  const togglePrayer = async (k: FardPrayerKey) => {
    if (!db) return;
    if (auto?.logged[k]) await clearFardPrayer(db, night, k);
    else await upsertFardPrayer(db, night, k, 'on_time');
    bump();
  };
  const toggleHard = async () => {
    await saveDeen({ rest, hard: !hard });
    if (db && habits) await saveHabitsNight(db, night, { cigs, pmo, hard: !hard }, maxCigs);
  };

  const prayersOk = !!auto?.prayersOk;
  // The ring counts what you've answered, not what went well: an honest "No" still completes your check-in.
  // Whether the night counts shows on the Habits row and on the Progress strips.
  // Habits not logged count as no cigarettes and PMO-free, so they're always answered.
  const habitsCounted = habitsKept(h, maxCigs);
  // Only what you can see counts here: at the first levels the rest of Deen's line ticks itself in the Deen tab.
  const items = [deen ? prayersOk && (restIsAuto || rest || hard) : null, habits ? true : null, selfcare ? routine : null].filter(
    (x): x is boolean => x !== null,
  );
  const done = items.filter(Boolean).length;
  const required = (auto?.required ?? []).map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join(' + ');

  return (
    <Card style={{ gap: 4 }}>
      <CardHead
        title="Today"
        hint="Resets every night"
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
            <Text className="font-inter text-[11.5px] text-ng-faint">{required ? 'Tap each one once prayed' : 'None needed at this level'}</Text>
          </View>
          {/* One tick per prayer this level asks for; already logged in Deen shows ticked. */}
          <View className="flex-row gap-2">
            {(auto?.required ?? []).map((k) => {
              const on = !!auto?.logged[k];
              const name = k.charAt(0).toUpperCase() + k.slice(1);
              return (
                <Pressable
                  key={k}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                  accessibilityLabel={`${name} prayed`}
                  onPress={() => void togglePrayer(k)}
                  hitSlop={6}
                  className="flex-row items-center gap-1.5 rounded-full px-2.5 py-1.5"
                  style={{ borderWidth: 1.5, borderColor: on ? areaColor('deen') : ng.lineStrong, backgroundColor: on ? areaColor('deen') : 'transparent' }}
                >
                  {on ? <Text style={{ color: ng.bg, fontSize: 12, fontFamily: fonts.interSemibold }}>✓</Text> : null}
                  <Text style={{ color: on ? ng.bg : ng.ink, fontSize: 12.5, fontFamily: fonts.interSemibold }}>{name}</Text>
                </Pressable>
              );
            })}
          </View>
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
          <View className="gap-2 pt-2.5" style={{ borderTopWidth: 1, borderTopColor: ng.line }}>
            <View className="flex-row items-baseline justify-between">
              <Text className="font-inter-semibold text-[13px] text-ng-ink">Habits</Text>
              <Text className="font-inter text-[11px] text-ng-faint">Tap a day to change it</Text>
            </View>
            <HabitWeek days={week} tonight={night} picked={day} nights={data.nights} maxCigs={maxCigs} onPick={setPicked} />
            <Text className="font-inter text-[11.5px]" style={{ color: day === night ? areaColor('habits') : ng.muted }}>
              {day === night ? `Today · ${format(parseISO(day), 'EEE d MMM')}` : format(parseISO(day), 'EEE d MMM')}
              {!sel.logged ? ' · not logged, counts as kept' : ''}
            </Text>
          </View>
          <Row color={areaColor('habits')} first>
            <View className="flex-1">
              <Text className="font-inter text-[14px] text-ng-ink">Cigarettes</Text>
              <Text className="font-inter text-[11.5px]" style={{ color: sel.cigs > maxCigs ? ng.danger : ng.faint }}>
                {sel.cigs > maxCigs ? `Over the limit of ${maxCigs}` : maxCigs ? `Limit ${maxCigs} · ${maxCigs - sel.cigs} left` : 'Smoke-free at this level'}
              </Text>
            </View>
            <Square label="−" onPress={() => void saveHabits({ cigs: Math.max(0, sel.cigs - 1) })} />
            <Text className="w-5 text-center font-display text-lg text-ng-ink">{sel.cigs}</Text>
            <Square label="+" onPress={() => void saveHabits({ cigs: sel.cigs + 1 })} />
          </Row>
          <Row color={areaColor('habits')}>
            <Text className="flex-1 font-inter text-[14px] text-ng-ink">PMO-free</Text>
            <Pill label="Yes" on={sel.pmo} onPress={() => void saveHabits({ pmo: true })} />
            <Pill label="No" on={!sel.pmo} onPress={() => void saveHabits({ pmo: false })} />
          </Row>
          {day === night && !habitsCounted ? (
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
          {hard ? "Hard day on: tonight Deen needs only its prayers · Undo" : 'Hard day? Tonight Deen can be just the prayers'}
        </Text>
      </Pressable>
    </Card>
  );
}

/** The last 7 nights for Habits: kept (✓), slipped (amber, with the cigarettes if over), or not logged. */
function HabitWeek({
  days,
  tonight,
  picked,
  nights,
  maxCigs,
  onPick,
}: {
  days: string[];
  tonight: string;
  picked: string;
  nights: Journey['data']['nights'];
  maxCigs: number;
  onPick: (day: string) => void;
}) {
  const purple = areaColor('habits');
  return (
    <View className="flex-row gap-[5px]">
      {days.map((d) => {
        const x = habitsOn(nights, d);
        const kept = habitsKept(x, maxCigs);
        const state = !kept ? 'slipped' : x.logged ? 'kept' : 'open';
        const on = d === picked;
        return (
          <Pressable
            key={d}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            accessibilityLabel={`${format(parseISO(d), 'EEEE d MMMM')}: ${state === 'slipped' ? 'slipped' : state === 'kept' ? 'kept' : 'not logged'}`}
            onPress={() => onPick(d)}
            className="flex-1 items-center gap-1"
          >
            <View
              className="h-[30px] w-full items-center justify-center rounded-[7px]"
              style={{
                backgroundColor: state === 'kept' ? purple : state === 'slipped' ? `${ng.amber}33` : ng.line,
                borderWidth: on ? 2 : 0,
                borderColor: ng.ink,
              }}
            >
              {state === 'kept' ? (
                <Text style={{ color: ng.bg, fontSize: 12, fontFamily: fonts.interSemibold }}>✓</Text>
              ) : state === 'slipped' ? (
                <Text style={{ color: ng.amber, fontSize: 12, fontFamily: fonts.interSemibold }}>{x.cigs > maxCigs ? x.cigs : '✕'}</Text>
              ) : null}
            </View>
            <Text style={{ fontFamily: on ? fonts.interSemibold : fonts.inter, fontSize: 10.5, color: on ? ng.ink : ng.faint }}>
              {d === tonight ? 'Today' : format(parseISO(d), 'EEEEE')}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** This week's targets for the weekly areas, each with a big +. Finished ones drop to the bottom line. */

