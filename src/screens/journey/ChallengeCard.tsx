import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { addDays, addMonths, format, parseISO } from 'date-fns';

import { Button, Card, Muted } from '../../components/ui';
import { Field, Segmented, Sheet } from '../../components/ui/kit';
import { useDatabase } from '../../context/DatabaseContext';
import { getChallenges, setChallengeDay, setChallengeDone, startChallenge, type ChallengeData } from '../../db/challengeRepos';
import {
  CHALLENGE_IDEAS,
  challengeKept,
  challengeLength,
  challengeNeed,
  ideaFor,
  levelLabel,
  monthEnd,
  monthKey,
  monthName,
  type ChallengeIdea,
  type ChallengeKind,
  type ChallengeRow,
} from '../../journey/challenges';
import { dayKey, nightKey } from '../../journey/engine';
import { fonts, ng } from '../../theme/nightGarden';
import { CardHead, Check, Pill } from './JourneyToday';

const C = ng.night;

function useChallenges() {
  const { db, revision } = useDatabase();
  const [data, setData] = useState<ChallengeData | null>(null);
  useEffect(() => {
    if (!db) return;
    getChallenges(db)
      .then(setData)
      .catch((e) => console.warn('[challenges]', e));
  }, [db, revision]);
  return data;
}

/** This month's challenge on Journey's Today tab: tick tonight, see the month, pick next month's near the end. */
export function ChallengeCard() {
  const { db, bump } = useDatabase();
  const data = useChallenges();
  const [picking, setPicking] = useState<'this' | 'next' | null>(null);
  if (!data) return null;
  const night = nightKey(new Date());
  const month = monthKey(night);
  const next = format(addMonths(parseISO(`${month}-01`), 1), 'yyyy-MM');
  const current = data.challenges.find((c) => c.month === month);
  const upcoming = data.challenges.find((c) => c.month === next);
  const days = current ? data.days[current.id] ?? [] : [];
  const daysLeftInMonth = Math.round((parseISO(monthEnd(month)).getTime() - parseISO(night).getTime()) / 86_400_000);

  const toggleDay = async (day: string, on: boolean) => {
    if (!db || !current) return;
    await setChallengeDay(db, current.id, day, on);
    bump();
  };
  const toggleDone = async () => {
    if (!db || !current) return;
    await setChallengeDone(db, current.id, current.done_at == null);
    bump();
  };

  const nextLine = upcoming ? (
    <Text className="font-inter text-[11.5px] text-ng-faint">
      Next: {monthName(next)} · {upcoming.title}
    </Text>
  ) : daysLeftInMonth <= 7 ? (
    <Pressable accessibilityRole="button" onPress={() => setPicking('next')} hitSlop={6}>
      <Text className="font-inter-semibold text-[12px]" style={{ color: C }}>
        Pick {monthName(next)}'s challenge ›
      </Text>
    </Pressable>
  ) : null;

  return (
    <Card style={{ gap: 10 }}>
      {!current ? (
        <>
          <CardHead title={`${monthName(month)}'s challenge`} hint="One thing for the month, on top of your camps" />
          {ideaFor(month) ? (
            <Muted className="text-[13px]">
              Planned for {monthName(month)}: <Text className="text-ng-ink">{ideaFor(month)!.title}</Text>
            </Muted>
          ) : null}
          <Button label="Pick a challenge" variant="subtle" onPress={() => setPicking('this')} />
        </>
      ) : (
        <>
          <CardHead
            title={current.title}
            hint={
              current.kind === 'daily'
                ? `${monthName(month)}'s challenge · ${days.length} of ${challengeLength(current)} days · need ${challengeNeed(current)}`
                : `${monthName(month)}'s challenge · finish by ${format(parseISO(current.end_day), 'd MMM')}`
            }
            right={
              <Pressable accessibilityRole="button" onPress={() => setPicking('this')} hitSlop={8}>
                <Text className="font-inter text-[12px] text-ng-faint">Change</Text>
              </Pressable>
            }
          />
          {current.detail ? <Muted className="text-[12.5px]">{current.detail}</Muted> : null}
          {current.kind === 'daily' ? (
            <>
              <View className="flex-row items-center gap-2.5 py-1">
                <Text className="flex-1 font-inter-semibold text-[14px] text-ng-ink">
                  {night === dayKey(new Date()) ? 'Today' : 'Tonight (before 4 AM)'}
                </Text>
                <Check on={days.includes(night)} color={C} label={`${current.title} today`} onPress={() => void toggleDay(night, !days.includes(night))} />
              </View>
              <DayGrid c={current} days={days} today={night} onToggle={(d, on) => void toggleDay(d, on)} />
              <Text className="font-inter text-[11.5px]" style={{ color: challengeKept(current, days) ? ng.emerald : ng.faint }}>
                {challengeKept(current, days)
                  ? `Kept ✓ ${days.length} of ${challengeLength(current)} days. Keep it going.`
                  : `${challengeNeed(current) - days.length} more day${challengeNeed(current) - days.length === 1 ? '' : 's'} to keep it · tap a past day if you forgot`}
              </Text>
            </>
          ) : (
            <View className="flex-row items-center gap-2.5 py-1">
              <Text className="flex-1 font-inter text-[13px] text-ng-muted">
                {current.done_at ? `Done on ${format(new Date(current.done_at), 'd MMM')} ✓` : `${daysLeftInMonth + 1} day${daysLeftInMonth ? 's' : ''} left this month`}
              </Text>
              <Pill label={current.done_at ? 'Done ✓' : 'Mark done'} on={!!current.done_at} onPress={() => void toggleDone()} />
            </View>
          )}
        </>
      )}
      {nextLine}
      <ChallengePicker
        visible={picking != null}
        initial={picking ?? 'this'}
        onClose={() => setPicking(null)}
        thisMonth={month}
        nextMonth={next}
        today={night}
        taken={data.challenges}
        ticks={data.days}
      />
    </Card>
  );
}

/** The challenge's days, two rows at most. Past days can be ticked if you forgot. */
function DayGrid({ c, days, today, onToggle }: { c: ChallengeRow; days: string[]; today: string; onToggle: (day: string, on: boolean) => void }) {
  const n = challengeLength(c);
  const all = Array.from({ length: n }, (_, i) => dayKey(addDays(parseISO(c.start_day), i)));
  const perRow = n > 16 ? Math.ceil(n / 2) : n;
  const rows = [all.slice(0, perRow), all.slice(perRow)].filter((r) => r.length);
  return (
    <View className="gap-[3px]">
      {rows.map((row, ri) => (
        <View key={ri} className="flex-row gap-[3px]">
          {row.map((d) => {
            const on = days.includes(d);
            const future = d > today;
            return (
              <Pressable
                key={d}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on, disabled: future }}
                accessibilityLabel={format(parseISO(d), 'EEEE d MMMM')}
                disabled={future}
                onPress={() => onToggle(d, !on)}
                className="aspect-square flex-1 rounded-[3px]"
                style={{
                  backgroundColor: on ? C : future ? 'transparent' : ng.line,
                  borderWidth: d === today ? 1.5 : future ? 1 : 0,
                  borderColor: future ? ng.line : C,
                  borderStyle: future ? 'dashed' : 'solid',
                }}
              />
            );
          })}
          {/* Keep the second row's squares the same size as the first. */}
          {ri > 0 && row.length < perRow ? Array.from({ length: perRow - row.length }, (_, i) => <View key={`pad${i}`} className="flex-1" />) : null}
        </View>
      ))}
    </View>
  );
}

function ChallengePicker({
  visible,
  initial,
  onClose,
  thisMonth,
  nextMonth,
  today,
  taken,
  ticks,
}: {
  visible: boolean;
  initial: 'this' | 'next';
  onClose: () => void;
  thisMonth: string;
  nextMonth: string;
  today: string;
  taken: ChallengeRow[];
  ticks: Record<string, string[]>;
}) {
  const { db, bump } = useDatabase();
  const [which, setWhich] = useState<'this' | 'next'>(initial);
  const [picked, setPicked] = useState<ChallengeIdea | null>(null);
  const [own, setOwn] = useState(false);
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<ChallengeKind>('daily');
  const [error, setError] = useState<string | null>(null);

  const reset = useCallback(() => {
    setWhich(initial);
    setPicked(null);
    setOwn(false);
    setTitle('');
    setKind('daily');
    setError(null);
  }, [initial]);
  useEffect(() => {
    if (visible) reset();
  }, [visible, reset]);

  const month = which === 'this' ? thisMonth : nextMonth;
  const existing = taken.find((c) => c.month === month);
  const existingTicks = existing ? (ticks[existing.id] ?? []).length + (existing.done_at ? 1 : 0) : 0;
  const planned = ideaFor(month);
  const usedTitles = new Set(taken.map((c) => c.title));
  const rest = CHALLENGE_IDEAS.filter((i) => i !== planned && !i.seasonal);

  const start = async () => {
    if (!db) return;
    const chosen = own ? { title: title.trim(), detail: null, kind } : picked ? { title: picked.title, detail: picked.detail, kind: picked.kind } : null;
    if (!chosen) return setError('Pick a challenge first');
    if (!chosen.title) return setError('Give your challenge a name');
    await startChallenge(db, {
      month,
      ...chosen,
      start_day: which === 'this' ? today : `${nextMonth}-01`,
      end_day: monthEnd(month),
    });
    bump();
    onClose();
  };

  const startLabel = which === 'this' ? 'Start today' : `Start on 1 ${format(parseISO(`${nextMonth}-01`), 'MMM')}`;

  /** One idea; the level shows only where the list isn't already grouped by level. */
  const idea = (i: ChallengeIdea, showLevel = false) => {
    const on = !own && picked === i;
    return (
      <Pressable
        key={i.title}
        accessibilityRole="radio"
        accessibilityState={{ selected: on }}
        onPress={() => (setPicked(i), setOwn(false), setError(null))}
        className="gap-0.5 rounded-2xl px-3.5 py-3"
        style={{ borderWidth: 1, borderColor: on ? C : ng.line, backgroundColor: on ? '#1B2033' : 'transparent' }}
      >
        <View className="flex-row items-center gap-2">
          <Text className="flex-1 font-inter-semibold text-[14px] text-ng-ink">{i.title}</Text>
          <Text style={{ fontFamily: fonts.inter, fontSize: 11, color: showLevel && i.level === 'hard' ? ng.amber : ng.muted }}>
            {[showLevel ? levelLabel[i.level] : null, i.kind === 'once' ? 'one-off' : null, usedTitles.has(i.title) ? 'done before' : null].filter(Boolean).join(' · ')}
          </Text>
        </View>
        <Text className="font-inter text-[12px] leading-[17px] text-ng-faint">{i.detail}</Text>
        {/* Start right here, so a pick near the top doesn't need a scroll to the bottom. */}
        {on ? <Button label={startLabel} size="sm" className="mt-2" onPress={() => void start()} /> : null}
      </Pressable>
    );
  };

  return (
    <Sheet visible={visible} onClose={onClose}>
      <Text className="font-display text-2xl text-ng-ink">Pick a challenge</Text>
      <Segmented<'this' | 'next'>
        options={[
          { value: 'this', label: `${monthName(thisMonth)} (from today)` },
          { value: 'next', label: monthName(nextMonth) },
        ]}
        value={which}
        onChange={(v) => (setWhich(v), setError(null))}
      />
      <Muted className="text-[12.5px]">
        Daily ones count when you keep about three in four days. A one-off just needs finishing before the month ends.
      </Muted>
      {planned ? (
        <>
          <Text className="font-inter-semibold text-[12px] text-ng-muted">Planned for {monthName(month)}</Text>
          {idea(planned, true)}
        </>
      ) : null}
      {(['easy', 'medium', 'hard'] as const).map((lvl) => (
        <View key={lvl} className="gap-2">
          <Text className="font-inter-semibold text-[12px] text-ng-muted">{levelLabel[lvl]}</Text>
          {rest.filter((i) => i.level === lvl).map((i) => idea(i))}
        </View>
      ))}
      <Pressable
        accessibilityRole="radio"
        accessibilityState={{ selected: own }}
        onPress={() => (setOwn(true), setPicked(null), setError(null))}
        className="gap-2.5 rounded-2xl px-3.5 py-3"
        style={{ borderWidth: 1, borderColor: own ? C : ng.line, backgroundColor: own ? '#1B2033' : 'transparent' }}
      >
        <Text className="font-inter-semibold text-[14px] text-ng-ink">Write your own</Text>
        {own ? (
          <>
            <Field label="Challenge" value={title} onChangeText={(t) => (setTitle(t), setError(null))} placeholder="No YouTube on weekdays" />
            <View className="flex-row gap-2">
              <Pill label="Tick daily" on={kind === 'daily'} onPress={() => setKind('daily')} />
              <Pill label="Finish once" on={kind === 'once'} onPress={() => setKind('once')} />
            </View>
          </>
        ) : null}
      </Pressable>
      {existing ? (
        <Text className="font-inter text-[12.5px] text-ng-amber">
          This replaces {monthName(month)}'s "{existing.title}"{existingTicks ? ` and its ${existingTicks} tick${existingTicks === 1 ? '' : 's'}` : ''}.
        </Text>
      ) : null}
      {error ? <Text className="font-inter text-[13px] text-ng-danger">{error}</Text> : null}
      {own ? <Button label={startLabel} onPress={() => void start()} /> : null}
    </Sheet>
  );
}

/** Progress tab: every month's challenge and how it went. */
export function ChallengeHistory() {
  const data = useChallenges();
  if (!data || !data.challenges.length) return null;
  const today = nightKey(new Date());
  return (
    <Card style={{ gap: 2, paddingBottom: 8 }}>
      <Text className="font-display text-base text-ng-ink">Monthly challenges</Text>
      {data.challenges.map((c, i) => {
        const days = data.days[c.id] ?? [];
        const ended = c.end_day < today;
        const started = c.start_day <= today;
        const kept = challengeKept(c, days);
        const result = !started
          ? `starts ${format(parseISO(c.start_day), 'd MMM')}`
          : c.kind === 'once'
            ? c.done_at
              ? 'done ✓'
              : ended
                ? 'not done'
                : 'in progress'
            : `${days.length} of ${challengeLength(c)} days${kept ? ' ✓' : ended ? '' : ' so far'}`;
        return (
          <View key={c.id} className="flex-row items-center gap-3 py-2.5" style={{ borderTopWidth: i === 0 ? 0 : 1, borderTopColor: ng.line, marginTop: i === 0 ? 6 : 0 }}>
            <Text className="w-[64px] font-inter text-[12px] text-ng-faint">{monthName(c.month, false)}</Text>
            <Text className="flex-1 font-inter-semibold text-[13.5px] text-ng-ink" numberOfLines={1}>
              {c.title}
            </Text>
            <Text className="font-inter text-[12px]" style={{ color: kept ? ng.emerald : ended ? ng.amber : ng.muted }}>
              {result}
            </Text>
          </View>
        );
      })}
    </Card>
  );
}
