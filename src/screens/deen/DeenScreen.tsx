import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import type { CompositeNavigationProp } from '@react-navigation/native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { addDays, endOfMonth, format, parseISO, startOfMonth } from 'date-fns';
import Svg, { Circle, Path } from 'react-native-svg';

import { CheckIcon } from '../../components/icons';
import { Button, Card, Chip, Eyebrow, IconButton, Muted, Screen, ScreenTitle } from '../../components/ui';
import { Segmented, Sheet } from '../../components/ui/kit';
import { ProfileButton } from '../../components/ProfileButton';
import { useDatabase } from '../../context/DatabaseContext';
import { MOODS, type MoodId } from '../../data/spiritualMoods';
import { clearFardPrayer, getFardPrayersInRange, upsertFardPrayer } from '../../db/prayerRepos';
import type { FardPrayerKey, FardPrayerLogRow, FardPrayerStatus } from '../../db/types';
import type { MainTabParamList, RootStackParamList } from '../../navigation/RootNavigator';
import { getTodayMood } from '../../services/dailyVerse';
import {
  FARD_ORDER,
  findNextPrayer,
  formatCountdown,
  formatHijri,
  formatTime,
  loadPrayerDays,
  prayerWindowEnd,
  type PrayerDay,
} from '../../services/prayerTimes';
import { ng } from '../../theme/nightGarden';
import { comingUp } from '../../utils/islamicCalendar';
import { consecutiveDays } from '../../utils/streaks';
import { BedtimeCard } from './BedtimeCard';
import { DhikrCard } from './DhikrCard';
import { AfterSalahCard, NameOfDayCard, SalawatCard } from './DhikrExtras';
import { KhatmCard } from './KhatmCard';
import { MoodSheet } from './MoodSheet';

type Nav = CompositeNavigationProp<BottomTabNavigationProp<MainTabParamList, 'Spiritual'>, NativeStackNavigationProp<RootStackParamList>>;

const dayKey = (d: Date) => format(d, 'yyyy-MM-dd');
const isPrayed = (r?: FardPrayerLogRow) => r?.status === 'on_time' || r?.status === 'late';

type Days = { today: PrayerDay; tomorrow: PrayerDay; label: string };

/** v2 Deen: today's prayers, missed/qadha, month grid, dhikr, khatm, bedtime, coming up. */
type DeenTab = 'salah' | 'dhikr' | 'quran' | 'night';
const TABS: { value: DeenTab; label: string }[] = [
  { value: 'salah', label: 'Salah' },
  { value: 'dhikr', label: 'Dhikr' },
  { value: 'quran', label: 'Quran' },
  { value: 'night', label: 'Night' },
];

export function DeenScreen() {
  const navigation = useNavigation<Nav>();
  const { db, ready, revision, bump } = useDatabase();

  const [now, setNow] = useState(() => Date.now());
  const [days, setDays] = useState<Days | null>(null);
  const [logs, setLogs] = useState<FardPrayerLogRow[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [mood, setMood] = useState<MoodId | null>(null);
  /** A past day opened from the month grid for editing (YYYY-MM-DD). */
  const [editDay, setEditDay] = useState<string | null>(null);
  const [todayMood, setTodayMoodState] = useState<MoodId | null>(null);
  /** Chosen tab; null until picked, so the default can follow the time of day. */
  const [picked, setPicked] = useState<DeenTab | null>(null);

  const today = dayKey(new Date(now));

  const loadLogs = useCallback(async () => {
    if (!db) return;
    // 60 days back covers the qadha list and the full-day streak; the month grid is inside it.
    const from = dayKey(addDays(new Date(), -60));
    const monthStart = dayKey(startOfMonth(new Date()));
    setLogs(await getFardPrayersInRange(db, from < monthStart ? from : monthStart, dayKey(new Date())));
  }, [db]);

  const loadTimes = useCallback(async () => {
    if (!db) return;
    const d = await loadPrayerDays(db);
    setDays(d ? { today: d.today, tomorrow: d.tomorrow, label: d.coords.label } : null);
  }, [db]);

  useEffect(() => {
    if (ready && db) void loadLogs();
  }, [ready, db, revision, loadLogs]);

  useFocusEffect(
    useCallback(() => {
      if (!ready || !db) return;
      setNow(Date.now());
      void loadTimes();
      void getTodayMood().then(setTodayMoodState);
    }, [ready, db, loadTimes]),
  );

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      setNow(Date.now());
      await Promise.all([loadLogs(), loadTimes()]);
    } finally {
      setRefreshing(false);
    }
  };

  const byDay = useMemo(() => {
    const m = new Map<string, Partial<Record<FardPrayerKey, FardPrayerLogRow>>>();
    for (const l of logs) {
      const row = m.get(l.day) ?? {};
      row[l.prayer as FardPrayerKey] = l;
      m.set(l.day, row);
    }
    return m;
  }, [logs]);
  const todayLogs = byDay.get(today) ?? {};
  const prayedOn = (day: string) => FARD_ORDER.filter((p) => isPrayed(byDay.get(day)?.[p.key])).length;

  const setStatus = async (key: FardPrayerKey, status: FardPrayerStatus | null, day = today) => {
    if (!db) return;
    if (status) await upsertFardPrayer(db, day, key, status);
    else await clearFardPrayer(db, day, key);
    bump();
  };

  const next = days ? findNextPrayer(days.today, days.tomorrow, now) : null;
  const allFive = prayedOn(today) === 5;
  const fullDayStreak = consecutiveDays((d) => prayedOn(d) === 5, new Date(now));

  /** A prayer whose window is open now and isn't logged: it comes first, so no late card covers it. */
  const openNow = days
    ? FARD_ORDER.find((p) => !todayLogs[p.key] && days.today.times[p.key] <= now && prayerWindowEnd(p.key, days.today, days.tomorrow) > now)
    : undefined;
  /** Earliest prayer today whose window has closed without a log (Isha closes tomorrow). */
  const missed =
    days && !openNow ? FARD_ORDER.find((p) => !todayLogs[p.key] && prayerWindowEnd(p.key, days.today, days.tomorrow) < now) : undefined;

  const qadhaOwed = logs.filter((l) => l.status === 'missed').sort((a, b) => (a.day < b.day ? 1 : -1));

  const hijri = formatHijri(days?.today.hijri ?? null);
  // Between Isha and Fajr the page opens on Night; otherwise on Salah.
  const isNight = days ? now >= days.today.times.isha || now < days.today.times.fajr : false;
  const tab: DeenTab = picked ?? (isNight ? 'night' : 'salah');

  return (
    <>
      <Screen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={ng.amber} />}>
        <View className="flex-row items-center justify-between">
          <View className="flex-1 gap-0.5">
            <ScreenTitle>Deen</ScreenTitle>
            <Text className="font-inter text-[13px] text-ng-amber">{[hijri, days?.label].filter(Boolean).join(' · ') || 'Loading…'}</Text>
          </View>
          <View className="flex-row items-center gap-2">
            <IconButton accessibilityLabel="Qibla direction" onPress={() => navigation.navigate('Qibla')}>
              <Svg
                width={22}
                height={22}
                viewBox="0 0 24 24"
                fill="none"
                stroke={ng.amber}
                strokeWidth={1.8}
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <Circle cx={12} cy={12} r={9} />
                <Path d="M15.5 8.5l-2 5-5 2 2-5z" />
              </Svg>
            </IconButton>
            <ProfileButton />
          </View>
        </View>

        <Segmented<DeenTab> options={TABS} value={tab} onChange={setPicked} />

        {tab === 'salah' ? (
          <>
            {allFive ? (
              <AllPrayedCard streak={fullDayStreak} lateCount={FARD_ORDER.filter((p) => todayLogs[p.key]?.status === 'late').length} />
            ) : missed && days ? (
              <MissedCard
                name={missed.name}
                endedAt={formatTime(prayerWindowEnd(missed.key, days.today, days.tomorrow))}
                onPrayed={() => void setStatus(missed.key, 'late')}
                onLater={() => void setStatus(missed.key, 'missed')}
              />
            ) : null}

            {/* Today's prayers */}
            <View accessibilityLabel="Today's prayers" className="rounded-3xl border border-ng-line bg-ng-card px-4 py-1.5">
              {FARD_ORDER.map((p, i) => {
                const log = todayLogs[p.key];
                const on = isPrayed(log);
                const isNext = !log && next?.key === p.key && !next.tomorrow;
                const at = days?.today.times[p.key];
                const windowOpen = days ? at! <= now && prayerWindowEnd(p.key, days.today, days.tomorrow) > now : false;
                const sub =
                  log?.status === 'on_time'
                    ? 'On time'
                    : log?.status === 'late'
                      ? 'Prayed late'
                      : log?.status === 'missed'
                        ? 'Missed · on qadha list'
                        : windowOpen && days
                          ? `Time to pray · until ${formatTime(prayerWindowEnd(p.key, days.today, days.tomorrow))}`
                          : isNext && next
                            ? `Next · in ${formatCountdown(next.at - now)}`
                            : at && at < now
                              ? 'Window ended'
                              : 'Later today';
                const highlight = isNext || windowOpen;
                return (
                  <View
                    key={p.key}
                    className="flex-row items-center py-3"
                    style={
                      i < 4
                        ? {
                            borderBottomWidth: 1,
                            borderBottomColor: ng.navLine,
                          }
                        : undefined
                    }
                  >
                    <View className="flex-1 gap-0.5">
                      <Text className="font-inter-semibold text-base text-ng-ink">{p.name}</Text>
                      <Text className={`font-inter text-xs ${log?.status === 'missed' ? 'text-ng-amber' : 'text-ng-muted'}`}>{sub}</Text>
                    </View>
                    <Text className="mr-3 font-inter text-sm text-ng-muted">{at ? formatTime(at) : '--'}</Text>
                    <Pressable
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: on }}
                      accessibilityLabel={`${on ? 'Unmark' : 'Mark'} ${p.name}`}
                      accessibilityHint={on ? undefined : 'Long press to mark as prayed late'}
                      onPress={() => void setStatus(p.key, on ? null : 'on_time')}
                      onLongPress={() => void setStatus(p.key, 'late')}
                      className="h-9 w-9 items-center justify-center rounded-xl"
                      style={
                        on
                          ? {
                              backgroundColor: log?.status === 'late' ? ng.partial : ng.emerald,
                            }
                          : {
                              borderWidth: 1.5,
                              borderColor: highlight ? ng.amber : ng.lineStrong,
                            }
                      }
                    >
                      {on ? <CheckIcon color={log?.status === 'late' ? ng.ink : ng.bg} size={16} /> : null}
                    </Pressable>
                  </View>
                );
              })}
            </View>

            {qadhaOwed.length ? (
              <Card style={{ gap: 10, padding: 16 }}>
                <View className="flex-row items-baseline justify-between">
                  <Text className="font-inter-semibold text-sm text-ng-ink">Qadha list</Text>
                  <Muted>{qadhaOwed.length} owed</Muted>
                </View>
                {qadhaOwed.map((q, i) => (
                  <View
                    key={`${q.day}-${q.prayer}`}
                    className="flex-row items-center justify-between py-2"
                    style={
                      i < qadhaOwed.length - 1
                        ? {
                            borderBottomWidth: 1,
                            borderBottomColor: ng.navLine,
                          }
                        : undefined
                    }
                  >
                    <Text className="font-inter text-sm text-ng-ink">
                      {FARD_ORDER.find((p) => p.key === q.prayer)?.name} · {format(new Date(`${q.day}T12:00:00`), 'EEE d MMM')}
                    </Text>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => void setStatus(q.prayer as FardPrayerKey, 'late', q.day)}
                      className="h-8 justify-center rounded-[10px] border border-ng-amber-line px-2.5 active:opacity-80"
                    >
                      <Text className="font-inter-semibold text-xs text-ng-amber">Mark made up</Text>
                    </Pressable>
                  </View>
                ))}
              </Card>
            ) : null}

            <MonthGrid
              now={new Date(now)}
              prayedOn={prayedOn}
              dueToday={days ? FARD_ORDER.filter((p) => days.today.times[p.key] <= now).length : 0}
              firstDay={logs.length ? logs.reduce((m, l) => (l.day < m ? l.day : m), logs[0]!.day) : null}
              onPickDay={setEditDay}
            />
          </>
        ) : null}

        {tab === 'dhikr' ? (
          <>
            <AfterSalahCard todayLogs={todayLogs} days={days} now={now} />
            <DhikrCard />
            <NameOfDayCard now={now} />
            <SalawatCard days={days} now={now} />
          </>
        ) : null}

        {tab === 'quran' ? (
          <>
            <KhatmCard hijri={days?.today.hijri ?? null} />
            {/* Mood → verse + hadith (also drives Today's verse card) */}
            <View className="gap-2">
              <Muted>How are you feeling?</Muted>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2">
                {MOODS.map((m) => (
                  <Chip key={m.id} label={m.label} tone="amber" selected={m.id === todayMood} onPress={() => setMood(m.id)} />
                ))}
              </ScrollView>
            </View>

            <Pressable
              accessibilityRole="button"
              onPress={() => navigation.navigate('Hadith')}
              className="flex-row items-center gap-3 rounded-3xl border border-ng-amber-line bg-ng-card p-4 active:opacity-80"
            >
              <View className="h-11 w-11 items-center justify-center rounded-[14px]" style={{ backgroundColor: '#2A2412' }}>
                <Ionicons name="book-outline" size={22} color={ng.amber} />
              </View>
              <View className="flex-1 gap-0.5">
                <Text className="font-inter-semibold text-[15px] text-ng-ink">Hadith</Text>
                <Muted className="text-xs">Daily hadith, by mood, collections, saved</Muted>
              </View>
              <Ionicons name="chevron-forward" size={18} color={ng.muted} />
            </Pressable>

            <View className="flex-row gap-2.5" accessibilityLabel="Coming up">
              {comingUp(days?.today.hijri ?? null, new Date(now)).map((c) => (
                <View key={c.title} className="flex-1 gap-1 rounded-[18px] border border-ng-line bg-ng-card p-3.5">
                  <Eyebrow className="text-[11px]">{c.when}</Eyebrow>
                  <Text className="font-inter-semibold text-[15px] text-ng-ink">{c.title}</Text>
                  <Muted className="text-xs">{c.detail}</Muted>
                </View>
              ))}
            </View>
          </>
        ) : null}

        {tab === 'night' ? (
          <>
            <BedtimeCard />
            {days ? (
              <Card style={{ padding: 16, gap: 4 }}>
                <View className="flex-row items-baseline justify-between">
                  <Text className="font-inter-semibold text-[15px] text-ng-ink">
                    Fajr {now < days.today.times.fajr ? 'today' : 'tomorrow'}
                  </Text>
                  <Text className="font-inter-semibold text-[15px] text-ng-amber">
                    {formatTime(now < days.today.times.fajr ? days.today.times.fajr : days.tomorrow.times.fajr)}
                  </Text>
                </View>
                <Muted className="text-xs">
                  in {formatCountdown((now < days.today.times.fajr ? days.today.times.fajr : days.tomorrow.times.fajr) - now)}
                </Muted>
                <Pressable accessibilityRole="button" onPress={() => navigation.navigate('Notifications')} hitSlop={6} className="pt-1">
                  <Text className="font-inter-semibold text-[12.5px] text-ng-amber">Fajr wake-up alarm ›</Text>
                </Pressable>
              </Card>
            ) : null}
          </>
        ) : null}
      </Screen>

      <DayPrayersSheet
        day={editDay}
        logs={editDay ? (byDay.get(editDay) ?? {}) : {}}
        onSet={(key, status) => editDay && void setStatus(key, status, editDay)}
        onClose={() => setEditDay(null)}
      />

      <MoodSheet
        mood={mood}
        onChangeMood={(m) => {
          setMood(m);
          setTodayMoodState(m);
        }}
        onClose={() => setMood(null)}
      />
    </>
  );
}

function AllPrayedCard({ streak, lateCount }: { streak: number; lateCount: number }) {
  const onTime = 5 - lateCount;
  return (
    <Card tone="deen" style={{ alignItems: 'center', gap: 14, paddingVertical: 24 }}>
      <View className="flex-row gap-2.5">
        {FARD_ORDER.map((p) => (
          <View key={p.key} className="h-11 w-11 items-center justify-center rounded-[14px] bg-ng-amber">
            <Text className="font-inter-semibold text-[13px] text-ng-amber-ink">{p.short}</Text>
          </View>
        ))}
      </View>
      <Text className="text-center font-display text-[26px] text-ng-ink">All five, alhamdulillah</Text>
      <Text className="text-center font-inter text-sm leading-5" style={{ color: ng.amberMuted }}>
        {onTime === 5 ? 'All on time.' : `${onTime} on time, ${lateCount} late.`}
        {streak > 1 ? ` That's ${streak} full days in a row.` : ''}
      </Text>
    </Card>
  );
}

function MissedCard({ name, endedAt, onPrayed, onLater }: { name: string; endedAt: string; onPrayed: () => void; onLater: () => void }) {
  return (
    <View className="gap-3 rounded-3xl bg-ng-card p-[18px]" style={{ borderWidth: 1.5, borderColor: ng.amberLine }}>
      <Eyebrow>
        {name} window ended at {endedAt}
      </Eyebrow>
      <Text className="font-display text-[22px] text-ng-ink">It happens. Pray it now as qadha.</Text>
      <Muted className="text-sm leading-5">Making it up soon is better than leaving it.</Muted>
      <Button label="I prayed it (qadha)" variant="amber" className="h-[50px]" onPress={onPrayed} />
      <Pressable
        accessibilityRole="button"
        onPress={onLater}
        className="h-[50px] items-center justify-center rounded-[14px] border border-ng-line active:opacity-80"
      >
        <Text className="font-inter-semibold text-[15px] text-ng-ink">Add to qadha list for later</Text>
      </Pressable>
    </View>
  );
}

/** Days with 0–2 prayers: muted rust, clearly apart from the no-data outline. */
const LOW_DAY = '#5A3328';

/** Calendar month as a 10-column grid of squares coloured by prayers logged that day. */
function MonthGrid({
  now,
  prayedOn,
  dueToday,
  firstDay,
  onPickDay,
}: {
  now: Date;
  prayedOn: (day: string) => number;
  dueToday: number;
  /** First day anything was logged; earlier days show as no data and aren't counted. */
  firstDay: string | null;
  /** Tap on today or an earlier day: edit that day's prayers. */
  onPickDay: (day: string) => void;
}) {
  const [width, setWidth] = useState(0);
  const first = startOfMonth(now);
  const total = endOfMonth(now).getDate();
  const todayN = now.getDate();
  const gap = 5;
  const cell = width ? Math.floor((width - gap * 9) / 10) : 0;

  const monthKey = format(now, 'yyyy-MM');
  // Count from the 1st, from the first logged day if that's this month, or from today if nothing is logged yet.
  const startN = !firstDay || firstDay > dayKey(now) ? todayN : firstDay.startsWith(monthKey) ? Number(firstDay.slice(8)) : 1;

  let prayed = 0;
  for (let d = startN; d <= todayN; d += 1) prayed += prayedOn(dayKey(addDays(first, d - 1)));
  const possible = Math.max(0, todayN - startN) * 5 + dueToday;

  return (
    <Card accessibilityLabel="This month" style={{ gap: 12, padding: 16 }}>
      <View className="flex-row items-baseline justify-between">
        <Text accessibilityRole="header" className="font-inter-semibold text-[15px] text-ng-ink">
          {format(now, 'MMMM')} prayers
        </Text>
        <Text className="font-inter text-[13px] text-ng-emerald">
          {prayed} of {possible}
        </Text>
      </View>
      <View className="flex-row flex-wrap" style={{ gap }} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
        {width
          ? Array.from({ length: total }, (_, i) => {
              const n = i + 1;
              // -1: upcoming or before you started (outline only, not counted).
              const c = n > todayN || n < startN ? -1 : prayedOn(dayKey(addDays(first, i)));
              const bg = c === -1 ? 'transparent' : c === 5 ? ng.emerald : c >= 3 ? ng.partial : LOW_DAY;
              return (
                <Pressable
                  key={n}
                  disabled={n > todayN}
                  onPress={() => onPickDay(dayKey(addDays(first, i)))}
                  accessibilityRole="button"
                  accessibilityHint="Edit this day's prayers"
                  accessibilityLabel={`${format(addDays(first, i), 'MMM d')}: ${
                    n > todayN ? 'upcoming' : n < startN ? 'not tracked' : `${c} of 5`
                  }`}
                  style={{
                    width: cell,
                    height: cell,
                    borderRadius: 5,
                    backgroundColor: bg,
                    borderWidth: n === todayN ? 2 : c === -1 ? 1 : 0,
                    borderColor: n === todayN ? ng.amber : ng.line,
                  }}
                />
              );
            })
          : null}
      </View>
      <View className="flex-row flex-wrap gap-3.5">
        <Legend color={ng.emerald} label="All 5" />
        <Legend color={ng.partial} label="3 to 4" />
        <Legend color={LOW_DAY} label="0 to 2" />
        <Legend outline label="No data yet" />
      </View>
      <Muted className="text-xs">Tap a day to fix or fill in its prayers.</Muted>
    </Card>
  );
}

function Legend({ color, label, outline }: { color?: string; label: string; outline?: boolean }) {
  return (
    <View className="flex-row items-center gap-1.5">
      <View
        style={{
          width: 10,
          height: 10,
          borderRadius: 3,
          backgroundColor: outline ? 'transparent' : color,
          borderWidth: outline ? 1 : 0,
          borderColor: ng.lineStrong,
        }}
      />
      <Text className="font-inter text-[11px] text-ng-muted">{label}</Text>
    </View>
  );
}

const DAY_STATUSES: { value: FardPrayerStatus; label: string }[] = [
  { value: 'on_time', label: 'On time' },
  { value: 'late', label: 'Late' },
  { value: 'missed', label: 'Missed' },
];

/** Edit one day's five prayers from the month grid. Tapping the chosen status again clears it. */
function DayPrayersSheet({
  day,
  logs,
  onSet,
  onClose,
}: {
  day: string | null;
  logs: Partial<Record<FardPrayerKey, FardPrayerLogRow>>;
  onSet: (key: FardPrayerKey, status: FardPrayerStatus | null) => void;
  onClose: () => void;
}) {
  return (
    <Sheet visible={!!day} onClose={onClose}>
      <View className="gap-0.5">
        <Text className="font-display text-xl text-ng-ink">{day ? format(parseISO(day), 'EEEE d MMMM') : ''}</Text>
        <Muted className="text-xs">Tap a status; tap it again to clear.</Muted>
      </View>
      {FARD_ORDER.map((p) => {
        const cur = logs[p.key]?.status as FardPrayerStatus | undefined;
        return (
          <View key={p.key} className="flex-row items-center gap-2">
            <Text className="w-[72px] font-inter-semibold text-[15px] text-ng-ink">{p.name}</Text>
            <View className="flex-1 flex-row gap-1.5">
              {DAY_STATUSES.map((st) => {
                const on = cur === st.value;
                const color = st.value === 'missed' ? ng.danger : st.value === 'late' ? ng.amber : ng.emerald;
                return (
                  <Pressable
                    key={st.value}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    accessibilityLabel={`${p.name} ${st.label}`}
                    onPress={() => onSet(p.key, on ? null : st.value)}
                    className="h-10 flex-1 items-center justify-center rounded-xl active:opacity-80"
                    style={on ? { backgroundColor: color } : { borderWidth: 1, borderColor: ng.line }}
                  >
                    <Text className="font-inter-semibold text-[13px]" style={{ color: on ? ng.bg : ng.muted }}>
                      {st.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        );
      })}
      <Button label="Done" variant="subtle" className="h-12" onPress={onClose} />
    </Sheet>
  );
}
