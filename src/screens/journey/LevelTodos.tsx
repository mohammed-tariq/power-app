import React, { useState } from 'react';
import { levelResults, type AreaResult } from '../../journey/levelReview';
import { LevelReviewSheet } from './LevelReviewSheet';
import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { differenceInCalendarDays, format, parseISO } from 'date-fns';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import { Button, Card, Muted } from '../../components/ui';
import { Sheet } from '../../components/ui/kit';
import { useDatabase } from '../../context/DatabaseContext';
import { addTargetTap, setMilestoneDone } from '../../db/journeyRepos';
import { prayersText, type PrayerGate } from '../../journey/autoTicks';
import { makeUpDay } from '../../journey/qadha';
import { showAlert } from '../../components/Dialog';
import { moveToNextLevel } from '../../db/ladderRepos';
import { AREA_META, areaColor, areaName } from '../../journey/areas';
import { CAMPS, dayKey, levelDeadline, needOf, stageOf, targetTaps, waitOf, weekKey, weekTargets } from '../../journey/engine';
import type { AreaKey, JourneyItemRow } from '../../journey/types';
import type { Journey } from '../../journey/useJourney';
import type { RootStackParamList } from '../../navigation/RootNavigator';
import { fonts, ng } from '../../theme/nightGarden';

type Nav = NativeStackNavigationProp<RootStackParamList>;
const ORDER = Object.keys(AREA_META) as AreaKey[];

function AreaTag({ area, text, onPress }: { area: AreaKey; text: string; onPress?: () => void }) {
  const c = areaColor(area);
  return (
    <Pressable accessibilityRole="button" onPress={onPress} disabled={!onPress} className="self-start rounded-full px-2.5 py-1" style={{ backgroundColor: `${c}26` }}>
      <Text style={{ fontFamily: fonts.interSemibold, fontSize: 11.5, color: c }}>{text}</Text>
    </Pressable>
  );
}

/** A weekly counter: dots up to the target and a + (hold to take one back). Self-care's fills from the night routine. */
export function Counter({ area, label, n, count, first, onTap }: { area: AreaKey; label: string; n: number; count: number; first: boolean; onTap: (delta: number) => void }) {
  const color = areaColor(area);
  const auto = area === 'selfcare';
  const met = n >= count;
  return (
    <View className="flex-row items-center gap-2.5 py-2" style={{ borderTopWidth: first ? 0 : 1, borderTopColor: ng.line }}>
      <View className="min-w-0 flex-1 gap-1">
        <Text className="font-inter text-[14px] text-ng-ink">{label}</Text>
        <View className="flex-row items-center gap-[3px]">
          {Array.from({ length: Math.min(count, 7) }, (_, k) => (
            <View key={k} className="h-[5px] w-4 rounded-full" style={{ backgroundColor: k < n ? color : ng.line }} />
          ))}
          <Text className="ml-1.5 font-inter text-[11.5px]" style={{ color: met ? ng.emerald : ng.faint }}>
            {n}/{count} this week{met ? ' ✓' : ''}
            {auto ? ' · from Today' : ''}
          </Text>
        </View>
      </View>
      {!auto ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`One more: ${label}. Hold to take one back.`}
          onPress={() => onTap(1)}
          onLongPress={() => onTap(-1)}
          className="h-[36px] w-[36px] items-center justify-center rounded-[11px] border"
          style={{ borderColor: color }}
        >
          <Text style={{ fontFamily: fonts.interSemibold, fontSize: 18, color }}>+</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** The prayer window, one block per day: prayed, missed, today, and the days still to come. */
/** The gate's days: ✓ prayed, ↺ made up (qadha), amber missed (red when it's a second miss in a row). Tap a miss to make it up. */
function PrayerBlocks({ days, onMissed }: { days: PrayerGate['days']; onMissed: (day: string) => void }) {
  const green = areaColor('deen');
  return (
    <View className="gap-1">
      <View className="flex-row gap-[4px]">
        {days.map((d) => (
          <Pressable
            key={d.day}
            accessibilityRole={d.state === 'missed' ? 'button' : undefined}
            accessibilityLabel={`${format(parseISO(d.day), 'EEE d MMM')}: ${
              d.state === 'kept' ? (d.qadha ? 'made up (qadha)' : 'prayed') : d.state === 'missed' ? (d.twice ? 'missed twice in a row, tap to make up' : 'missed, tap to make up') : d.state === 'today' ? 'today, not yet' : 'to come'
            }`}
            disabled={d.state !== 'missed'}
            onPress={() => onMissed(d.day)}
            className="h-[26px] flex-1 items-center justify-center rounded-[6px]"
            style={{
              backgroundColor: d.state === 'kept' ? (d.qadha ? `${green}99` : green) : d.state === 'missed' ? (d.twice ? `${ng.danger}55` : `${ng.amber}33`) : 'transparent',
              borderWidth: d.state === 'kept' || d.state === 'missed' ? 0 : 1.5,
              borderColor: d.state === 'today' ? green : ng.line,
              borderStyle: d.state === 'later' ? 'dashed' : 'solid',
            }}
          >
            {d.state === 'kept' ? <Text style={{ color: ng.bg, fontSize: 11, fontFamily: fonts.interSemibold }}>{d.qadha ? '↺' : '✓'}</Text> : null}
          </Pressable>
        ))}
      </View>
      <View className="flex-row gap-[4px]">
        {days.map((d) => (
          <Text key={d.day} className="flex-1 text-center font-inter text-[9.5px]" style={{ color: d.state === 'today' ? green : ng.faint }}>
            {format(parseISO(d.day), 'EEEEE')}
          </Text>
        ))}
      </View>
    </View>
  );
}

/**
 * Everything to finish for the next level, by area, and the button to move up. Moving up asks what to
 * do with anything still open: carry it to the new level, or leave it behind.
 */
export function LevelTodos({ journey, onMoved }: { journey: Journey; onMoved: (level: number) => void }) {
  const { db, bump } = useDatabase();
  const navigation = useNavigation<Nav>();
  const [moving, setMoving] = useState(false);
  const { level, open, done } = journey.level;
  const prayers = journey.prayers;
  const locked = !!prayers && !prayers.met;
  const today = dayKey(new Date());
  const next = level + 1;
  const total = open.length + done.length;
  const atTop = level >= CAMPS;
  const deadline = levelDeadline(level);
  const daysLeft = differenceInCalendarDays(parseISO(deadline), parseISO(today));

  const lockedUntil = (m: JourneyItemRow) => {
    const w = waitOf(m);
    return w?.until && today < w.until && !m.done_at ? w.until : null;
  };
  const toggle = (m: JourneyItemRow) => {
    if (!db || lockedUntil(m)) return;
    void setMilestoneDone(db, m.id, !m.done_at).then(bump);
  };
  const byArea = (list: JourneyItemRow[], a: AreaKey) => list.filter((i) => i.area === a);

  // This week's counters live with their area's tasks; each resets on Monday.
  const week = weekKey(today);
  const counters = journey.states
    .filter((s) => s.area.cadence === 'week')
    .flatMap((s) => {
      const taps = targetTaps(journey.data.weeks.find((w) => w.area === s.area.area && w.week === week));
      return weekTargets(needOf(s.line)).map((t) => ({ area: s.area.area, t, n: taps[t.key] ?? 0 }));
    });
  const countersOf = (a: AreaKey) => counters.filter((c) => c.area === a);
  const tap = async (area: AreaKey, key: string, delta: number) => {
    if (!db) return;
    await addTargetTap(db, area, week, key, delta, today);
    bump();
  };
  const areas = ORDER.filter((a) => byArea(open, a).length || byArea(done, a).length || countersOf(a).length);
  // Areas with nothing at this level still get a way in, with when their next task comes.
  const others = ORDER.filter((a) => !areas.includes(a) && journey.data.areas.some((x) => x.area === a)).map((a) => {
    const later = journey.data.items.filter((i) => i.area === a && i.level > level && !i.done_at && !i.skipped_at && i.kind !== 'rhythm');
    return { area: a, from: later.length ? Math.min(...later.map((i) => i.level)) : null };
  });

  const [review, setReview] = useState<{ level: number; results: AreaResult[] } | null>(null);
  const move = async (carry: boolean) => {
    if (!db || locked) return;
    // How the level went is read before moving: moving up resets every area's start day.
    const results = await levelResults(db, journey.data, level, today).catch(() => null);
    await moveToNextLevel(db, level, open, carry, today);
    setMoving(false);
    bump();
    onMoved(next);
    if (results?.length) setReview({ level, results });
  };

  const row = (m: JourneyItemRow, k: number) => {
    const locked = lockedUntil(m);
    const wait = waitOf(m);
    return (
      <Pressable
        key={m.id}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: !!m.done_at, disabled: !!locked }}
        onPress={() => toggle(m)}
        className="flex-row items-start gap-2.5 py-2"
        style={{ borderTopWidth: k === 0 ? 0 : 1, borderTopColor: ng.line }}
      >
        <View
          className="mt-0.5 h-[18px] w-[18px] items-center justify-center rounded-[5px]"
          style={{ borderWidth: 1.5, borderColor: m.done_at ? ng.emerald : ng.lineStrong, backgroundColor: m.done_at ? ng.emerald : 'transparent' }}
        >
          {m.done_at ? <Text style={{ color: ng.bg, fontSize: 11, fontFamily: fonts.interSemibold }}>✓</Text> : null}
        </View>
        <View className="flex-1">
          <Text className={`font-inter text-[14px] ${m.done_at ? 'text-ng-faint line-through' : 'text-ng-ink'}`}>{m.text}</Text>
          {m.level < level && !m.done_at ? <Muted className="text-[11.5px]">Carried from Level {m.level}</Muted> : null}
          {wait && !m.done_at ? <Muted className="text-[11.5px] text-ng-amber">Waiting: {wait.why}{locked ? ' · can be ticked from then' : ''}</Muted> : null}
        </View>
      </Pressable>
    );
  };

  return (
    <>
      <Card style={{ gap: 6 }}>
        <View className="flex-row items-center">
          <Text className="flex-1 font-display text-base text-ng-ink">{atTop ? `Level ${level} · the summit` : `To reach Level ${next}`}</Text>
          {total ? (
            <Text className="font-inter-semibold text-[12.5px]" style={{ color: open.length ? ng.muted : ng.emerald }}>
              {done.length} of {total} tasks done
            </Text>
          ) : null}
        </View>
        {!atTop ? (
          <View className="flex-row items-center gap-1.5">
            <Ionicons name="flag-outline" size={13} color={daysLeft < 0 ? ng.amber : ng.emerald} />
            <Text className="font-inter-semibold text-[12.5px]" style={{ color: daysLeft < 0 ? ng.amber : ng.ink }}>
              {daysLeft < 0 ? `Aim was ${format(parseISO(deadline), 'd MMM')}` : `Finish by ${format(parseISO(deadline), 'EEE d MMM')}`}
            </Text>
            <Muted className="text-[12.5px]">
              ·{' '}
              {daysLeft < 0
                ? `${-daysLeft} day${daysLeft === -1 ? '' : 's'} over`
                : daysLeft === 0
                  ? 'today'
                  : `${daysLeft} day${daysLeft === 1 ? '' : 's'} left`}
            </Muted>
          </View>
        ) : null}
        <Muted className="-mt-1 text-[11.5px]">Weekly counters reset on Monday · hold a + to take one back</Muted>
        {total ? (
          <View className="flex-row gap-[3px]">
            {done.length ? <View className="h-[5px] rounded-full" style={{ flex: done.length, backgroundColor: ng.emerald }} /> : null}
            {open.length ? <View className="h-[5px] rounded-full" style={{ flex: open.length, backgroundColor: ng.line }} /> : null}
          </View>
        ) : (
          <Muted className="text-[12.5px]">No tasks at this level. Move up when you're ready.</Muted>
        )}

        {prayers && !atTop ? (
          <View className="gap-1.5 pt-3">
            <AreaTag area="deen" text={prayers.met ? 'Prayers · done ✓' : 'Prayers · needed to move up'} onPress={() => navigation.navigate('JourneyArea', { area: 'deen' })} />
            <Text className="font-inter text-[14px] text-ng-ink">
              {prayersText(prayers)} on {prayers.need} of {prayers.window} days
            </Text>
            {prayers.penalty ? (
              <Text className="font-inter text-[11.5px]" style={{ color: ng.danger }}>
                +{prayers.penalty} day{prayers.penalty > 1 ? 's' : ''} for missing two in a row · never miss twice
              </Text>
            ) : null}
            <PrayerBlocks
              days={prayers.days}
              onMissed={(day) =>
                showAlert(`Make up ${format(parseISO(day), 'EEEE d MMM')}?`, `If you've prayed ${prayersText({ ...prayers, onTime: false })} as qadha, the day counts again (marked ↺).`, [
                  { text: 'Cancel', style: 'cancel' },
                  {
                    text: 'I made them up',
                    onPress: async () => {
                      if (!db) return;
                      await makeUpDay(db, day, prayers.required);
                      bump();
                    },
                  },
                ])
              }
            />
            <Text className="font-inter text-[11.5px]" style={{ color: prayers.met ? ng.emerald : ng.faint }}>
              {prayers.met
                ? `${prayers.kept} of ${prayers.window} days prayed ✓`
                : `${prayers.kept} of ${prayers.need} days so far · ${prayers.need - prayers.kept} more to go · tap a missed day to make it up`}
            </Text>
          </View>
        ) : null}

        {areas.map((a) => {
          const left = byArea(open, a).length;
          const tasks = [...byArea(open, a), ...byArea(done, a)];
          const tag = left ? `${areaName(a)} · ${left} to do` : tasks.length ? `${areaName(a)} · tasks done ✓` : areaName(a);
          return (
            <View key={a} className="gap-0.5 pt-3">
              <AreaTag area={a} text={tag} onPress={() => navigation.navigate('JourneyArea', { area: a })} />
              {countersOf(a).map((c, k) => (
                <Counter key={c.t.key || a} area={a} label={c.t.label || areaName(a)} n={c.n} count={c.t.count} first={k === 0} onTap={(d) => void tap(a, c.t.key, d)} />
              ))}
              {tasks.map((m, k) => row(m, countersOf(a).length ? 1 : k))}
            </View>
          );
        })}

        {others.length ? (
          <View className="mt-3 gap-2 pt-3" style={{ borderTopWidth: 1, borderTopColor: ng.line }}>
            <Muted className="text-[11.5px]">Nothing at this level for these. Tap one to see its ladder.</Muted>
            <View className="flex-row flex-wrap gap-2">
              {others.map((o) => (
                <AreaTag
                  key={o.area}
                  area={o.area}
                  text={o.from ? `${areaName(o.area)} · from Level ${o.from}` : areaName(o.area)}
                  onPress={() => navigation.navigate('JourneyArea', { area: o.area })}
                />
              ))}
            </View>
          </View>
        ) : null}
      </Card>

      {!atTop ? (
        <>
          <Button label={locked ? `Level ${next} is locked` : `Move to Level ${next}`} disabled={locked} onPress={() => setMoving(true)} />
          <Muted className="-mt-2 text-center text-xs">
            {locked && prayers
              ? `Pray ${prayersText(prayers)} on ${prayers.need - prayers.kept} more day${prayers.need - prayers.kept === 1 ? '' : 's'} to unlock. Tasks can come with you; prayers can't.`
              : "Prayers done. Move up any time; only what's still open comes with you."}
          </Muted>
        </>
      ) : null}

      <LevelReviewSheet request={review} onClose={() => setReview(null)} />

      <Sheet visible={moving} onClose={() => setMoving(false)}>
        <Text className="font-display text-2xl text-ng-ink">Move to Level {next}</Text>
        <Muted>
          {stageOf(next) !== stageOf(level) ? `This starts the ${stageOf(next)} stage. ` : ''}
          {open.length ? `${done.length} done. ${open.length} still to do:` : 'Everything at this level is done.'}
        </Muted>
        {[...open].sort((a, b) => ORDER.indexOf(a.area) - ORDER.indexOf(b.area)).map((m) => (
          <View key={m.id} className="flex-row items-start gap-2 py-1">
            <AreaTag area={m.area} text={areaName(m.area)} />
            <Text className="flex-1 pt-0.5 font-inter text-[13.5px] text-ng-ink">{m.text}</Text>
          </View>
        ))}
        {open.length ? (
          <>
            <Button label={`Carry ${open.length === 1 ? 'it' : 'them'} to Level ${next}`} onPress={() => void move(true)} />
            <Button label={`Leave ${open.length === 1 ? 'it' : 'them'} behind`} variant="subtle" onPress={() => void move(false)} />
            <Muted className="text-center text-xs">Left-behind tasks stay in Ladder history, where Undo brings one back.</Muted>
          </>
        ) : (
          <Button label={`Move to Level ${next}`} onPress={() => void move(true)} />
        )}
      </Sheet>
    </>
  );
}
