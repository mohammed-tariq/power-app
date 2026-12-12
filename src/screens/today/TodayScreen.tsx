import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, RefreshControl, Text, View } from 'react-native';
import type { CompositeNavigationProp } from '@react-navigation/native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { addDays, differenceInCalendarDays, endOfDay, format, isToday, isTomorrow, startOfWeek } from 'date-fns';

import {
  BeadsIcon,
  CheckIcon,
  ChevronRightIcon,
  NoteIcon,
  TimerIcon,
  WalletIcon,
} from '../../components/icons';
import { Button, Card, Eyebrow, Muted, ProgressBar, ProgressRing, Screen, SectionTitle } from '../../components/ui';
import { useDatabase } from '../../context/DatabaseContext';
import { useExpenseQuickAdd } from '../../context/ExpenseQuickAddContext';
import { clearFardPrayer, getFardPrayersInRange, upsertFardPrayer } from '../../db/prayerRepos';
import { getHabitLogs, getHabits, getTasks, setTaskCompleted, updateTask } from '../../db/repos';
import type { FardPrayerKey, FardPrayerLogRow, HabitLogRow, HabitRow, TaskRow } from '../../db/types';
import type { MainTabParamList, RootStackParamList } from '../../navigation/RootNavigator';
import { getReflections, upsertReflection } from '../../db/routineRepos';
import { getTodayMood, loadDailyVerse, moodLabel, type DailyVerse } from '../../services/dailyVerse';
import {
  FARD_ORDER,
  duePrayers,
  findNextPrayer,
  formatCountdown,
  formatHijri,
  formatShortTime,
  formatTime,
  loadPrayerDays,
  type PrayerDay,
} from '../../services/prayerTimes';
import { getDisplayName, initialsOf } from '../../services/profile';
import { fonts, ng } from '../../theme/nightGarden';
import { fajrOnTimeStreak, habitStreakDays } from '../../utils/streaks';
import { isTaskDoneToday, isTaskOpenOrDoneToday, isTaskOverdue, pickTopHomeTasks } from '../../utils/taskExpiry';
import { describeRepeat, taskRepeat } from '../../utils/taskRepeat';
import { AddTaskSheet } from '../plan/AddTaskSheet';
import { JourneyMountainCard } from '../journey/JourneyToday';
import { StreakTicker } from '../../components/StreakTicker';

type Nav = CompositeNavigationProp<
  BottomTabNavigationProp<MainTabParamList, 'Home'>,
  NativeStackNavigationProp<RootStackParamList>
>;

const dayKey = (d: Date) => format(d, 'yyyy-MM-dd');
const isPrayed = (r?: FardPrayerLogRow) => r?.status === 'on_time' || r?.status === 'late';

const MOOD_FACES: { v: number; label: string; icon: React.ComponentProps<typeof Ionicons>['name']; color: string }[] = [
  { v: 1, label: 'Very hard day', icon: 'thunderstorm-outline', color: '#C98B7A' },
  { v: 2, label: 'Hard day', icon: 'rainy-outline', color: '#C9B07A' },
  { v: 3, label: 'Okay day', icon: 'cloud-outline', color: ng.muted },
  { v: 4, label: 'Good day', icon: 'partly-sunny-outline', color: '#5FBF8E' },
  { v: 5, label: 'Great day', icon: 'sunny-outline', color: ng.emerald },
];

type HabitWithStreak = { habit: HabitRow; logs: HabitLogRow[]; streak: number };

/** v2 Today: next prayer, daily score, top 3 tasks, streaks, quick actions, verse for your mood. */
export function TodayScreen() {
  const navigation = useNavigation<Nav>();
  const { db, ready, revision, bump } = useDatabase();
  const { openQuickAdd } = useExpenseQuickAdd();

  const [now, setNow] = useState(() => Date.now());
  const [refreshing, setRefreshing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [prayerDays, setPrayerDays] = useState<{ today: PrayerDay; tomorrow: PrayerDay } | null>(null);
  const [prayerLoadFailed, setPrayerLoadFailed] = useState(false);
  const [prayerLogs, setPrayerLogs] = useState<FardPrayerLogRow[]>([]);
  const [tasks, setTasks] = useState<TaskRow[]>([]);
  const [habits, setHabits] = useState<HabitWithStreak[]>([]);
  const [verse, setVerse] = useState<DailyVerse | null>(null);
  const [todayMood, setTodayMood] = useState<number | null>(null);

  const today = dayKey(new Date(now));

  const loadLocal = useCallback(async () => {
    if (!db) return;
    const from = dayKey(addDays(new Date(), -60));
    const [logs, taskRows, habitRows] = await Promise.all([
      getFardPrayersInRange(db, from, dayKey(new Date())),
      getTasks(db),
      getHabits(db),
    ]);
    setPrayerLogs(logs);
    const refl = await getReflections(db, dayKey(new Date()), dayKey(new Date()));
    setTodayMood(refl[0]?.mood ?? null);
    setTasks(pickTopHomeTasks(taskRows.filter(isTaskOpenOrDoneToday), 3));
    const withLogs = await Promise.all(
      habitRows.map(async (habit) => {
        const hl = habit.mode === 'streak' ? await getHabitLogs(db, habit.id) : [];
        return { habit, logs: hl, streak: habitStreakDays(habit, hl) };
      }),
    );
    setHabits(withLogs);
  }, [db]);

  /** Prayer times + verse; both are cached per day in SQLite, so refocusing is cheap. */
  const loadRemote = useCallback(async () => {
    if (!db) return;
    const [days, mood] = await Promise.all([loadPrayerDays(db), getTodayMood()]);
    setPrayerDays(days);
    setPrayerLoadFailed(!days);
    setVerse(await loadDailyVerse(db, mood));
  }, [db]);

  useEffect(() => {
    if (ready && db) void loadLocal();
  }, [ready, db, revision, loadLocal]);

  useFocusEffect(
    useCallback(() => {
      if (!ready || !db) return;
      setNow(Date.now());
      void getDisplayName().then(setName);
      void loadRemote();
    }, [ready, db, loadRemote]),
  );

  // Countdown tick.
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);

  // Day rolled over while open (prayer cache is per day).
  useEffect(() => {
    if (prayerDays && prayerDays.today.day !== today) void loadRemote();
  }, [today, prayerDays, loadRemote]);

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      setNow(Date.now());
      await Promise.all([loadLocal(), loadRemote()]);
    } finally {
      setRefreshing(false);
    }
  };

  const todayLogs = useMemo(() => {
    const m: Partial<Record<FardPrayerKey, FardPrayerLogRow>> = {};
    for (const l of prayerLogs) if (l.day === today) m[l.prayer as FardPrayerKey] = l;
    return m;
  }, [prayerLogs, today]);

  const next = prayerDays ? findNextPrayer(prayerDays.today, prayerDays.tomorrow, now) : null;
  // Next sunrise (Fajr's window closes then): today's until it passes, then tomorrow's.
  const sunrise = prayerDays
    ? now < prayerDays.today.sunrise
      ? { at: prayerDays.today.sunrise, tomorrow: false }
      : { at: prayerDays.tomorrow.sunrise, tomorrow: true }
    : null;
  const fajrOpen =
    !!prayerDays && now >= prayerDays.today.times.fajr && now < prayerDays.today.sunrise && !isPrayed(todayLogs.fajr);
  const due = prayerDays ? duePrayers(prayerDays.today, now) : [];
  /** Most recent prayer whose time has come but isn't logged yet. */
  const pending = [...due].reverse().find((k) => !isPrayed(todayLogs[k]));
  const pendingName = FARD_ORDER.find((p) => p.key === pending)?.name;

  const togglePrayer = async (key: FardPrayerKey) => {
    if (!db) return;
    if (isPrayed(todayLogs[key])) await clearFardPrayer(db, today, key);
    else await upsertFardPrayer(db, today, key, 'on_time');
    bump();
  };

  const reflect = async (mood: number) => {
    if (!db) return;
    await upsertReflection(db, today, mood);
    bump();
  };

  const moveToToday = async (t: TaskRow) => {
    if (!db) return;
    await updateTask(db, t.id, { expiry_kind: 'today', due_at: endOfDay(new Date()).getTime() });
    bump();
  };

  const toggleTask = async (t: TaskRow) => {
    if (!db) return;
    await setTaskCompleted(db, t.id, !isTaskDoneToday(t));
    bump();
  };

  // Daily score: prayers 40 · habits 30 · tasks 20 · reflection 10.
  const prayedCount = FARD_ORDER.filter((p) => isPrayed(todayLogs[p.key])).length;
  const streakHabits = habits.filter((h) => h.habit.mode === 'streak');
  const habitsDone = streakHabits.filter((h) => h.logs.some((l) => l.day === today && l.completed)).length;
  const tasksDone = tasks.filter(isTaskDoneToday).length;
  const parts = [
    { label: 'Prayers', v: prayedCount * 8, max: 40 },
    { label: 'Habits', v: streakHabits.length ? Math.round((habitsDone / streakHabits.length) * 30) : 0, max: 30 },
    { label: 'Tasks', v: tasks.length ? Math.round((tasksDone / tasks.length) * 20) : 0, max: 20 },
    { label: 'Reflection', v: todayMood != null ? 10 : 0, max: 10 },
  ];
  const score = parts.reduce((s, p) => s + p.v, 0);

  const fajrStreak = fajrOnTimeStreak(prayerLogs, new Date(now));

  // Week so far (Mon–today).
  const weekStart = dayKey(startOfWeek(new Date(now), { weekStartsOn: 1 }));
  // Count from Monday, or from the first day anything was logged if that's later (new users).
  const firstLogged = prayerLogs.reduce<string | null>((m, l) => (m == null || l.day < m ? l.day : m), null);
  const countFrom = firstLogged && firstLogged > weekStart ? firstLogged : weekStart;
  const daysBeforeToday = Math.round(
    (new Date(today).getTime() - new Date(countFrom).getTime()) / 86_400_000,
  );
  // Today's ticks count once that prayer's time has come, the same as the weekly review.
  const weekPrayed = prayerLogs.filter(
    (l) => l.day >= countFrom && l.day <= today && isPrayed(l) && (l.day < today || due.includes(l.prayer as FardPrayerKey)),
  ).length;
  const weekPossible = daysBeforeToday * 5 + due.length;
  const streaksAlive = habits.filter((h) => h.streak > 0).length + (fajrStreak > 0 ? 1 : 0);

  const hijri = formatHijri(prayerDays?.today.hijri ?? null);
  const initials = initialsOf(name);
  const firstName = name.split(/\s+/)[0];

  return (
    <Screen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={ng.emerald} />}>
      {/* Header */}
      <View className="flex-row items-start justify-between">
        <View className="flex-1 gap-1 pr-3">
          <Text className="font-inter text-[13px] text-ng-muted">
            {format(new Date(now), 'EEEE, d MMM')}
            {hijri ? <Text className="text-ng-amber"> · {hijri}</Text> : null}
          </Text>
          <Text accessibilityRole="header" className="font-display text-[26px] leading-[30px] text-ng-ink">
            Assalamu alaikum{firstName ? `,\n${firstName}` : ''}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Profile and settings"
          onPress={() => navigation.navigate('Profile')}
          className="h-11 w-11 items-center justify-center rounded-full border border-ng-line bg-ng-card active:opacity-80"
        >
          {initials ? (
            <Text className="font-inter-semibold text-sm text-ng-ink">{initials}</Text>
          ) : (
            <Ionicons name="person-outline" size={20} color={ng.ink} />
          )}
        </Pressable>
      </View>

      {/* Next prayer */}
      <Card tone="prayer" accessibilityLabel="Next prayer" style={{ gap: 16 }}>
        <View className="flex-row items-end justify-between">
          <View className="flex-1 gap-0.5">
            <Eyebrow>Next prayer</Eyebrow>
            {next ? (
              <>
                <Text className="font-display text-[30px] text-ng-ink">{next.name}</Text>
                <Muted className="text-sm">
                  in {formatCountdown(next.at - now)} · {formatTime(next.at)}
                  {next.tomorrow ? ' tomorrow' : ''}
                </Muted>
              </>
            ) : (
              <Muted className="mt-1 text-sm">
                {prayerLoadFailed ? 'Connect once to download prayer times.' : 'Loading prayer times…'}
              </Muted>
            )}
          </View>
          {pending && pendingName ? (
            <Button
              label={`Mark ${pendingName}`}
              variant="amber"
              accessibilityLabel={`Mark ${pendingName} prayed`}
              onPress={() => void togglePrayer(pending)}
            />
          ) : null}
        </View>
        <View className="flex-row gap-2">
          {FARD_ORDER.map((p) => {
            const on = isPrayed(todayLogs[p.key]);
            const isNext = !on && next?.key === p.key && !next.tomorrow;
            const time = prayerDays ? formatShortTime(prayerDays.today.times[p.key]) : '--';
            return (
              <Pressable
                key={p.key}
                accessibilityRole="button"
                accessibilityLabel={`${p.name}${on ? ' prayed' : ' not yet prayed'}`}
                onPress={() => void togglePrayer(p.key)}
                className="h-[52px] flex-1 items-center justify-center gap-0.5 rounded-[14px] active:opacity-80"
                style={
                  on
                    ? { backgroundColor: ng.emerald, borderWidth: 1, borderColor: ng.emerald }
                    : isNext
                      ? { borderWidth: 1.5, borderColor: ng.amber }
                      : { backgroundColor: ng.bg, borderWidth: 1, borderColor: ng.line }
                }
              >
                <Text
                  style={{ fontFamily: fonts.interSemibold, fontSize: 12, color: on ? ng.bg : isNext ? ng.amber : ng.muted }}
                >
                  {p.short}
                </Text>
                <Text
                  style={{ fontFamily: fonts.inter, fontSize: 11, opacity: 0.8, color: on ? ng.bg : isNext ? ng.amber : ng.muted }}
                >
                  {time}
                </Text>
              </Pressable>
            );
          })}
        </View>
        {sunrise ? (
          <View className="-mt-1 flex-row items-center gap-1.5" accessibilityLabel={`Sunrise ${formatTime(sunrise.at)}`}>
            <Ionicons name="sunny-outline" size={14} color={ng.muted} />
            <Muted className="flex-1 text-xs">
              Sunrise {formatTime(sunrise.at)}
              {sunrise.tomorrow ? ' tomorrow' : ''}
            </Muted>
            {fajrOpen ? (
              <Text className="font-inter-semibold text-xs text-ng-amber">Fajr ends in {formatCountdown(sunrise.at - now)}</Text>
            ) : null}
          </View>
        ) : null}
      </Card>

      <JourneyMountainCard />

      {/* Daily score */}
      <Card accessibilityLabel="Daily score" className="flex-row items-center" style={{ gap: 18 }}>
        <ProgressRing value={score / 100}>
          <Text className="font-display-bold text-2xl text-ng-ink">{score}</Text>
          <Text className="font-inter text-[10px] text-ng-muted">of 100</Text>
        </ProgressRing>
        <View className="flex-1 gap-2">
          <Text className="font-inter-semibold text-sm text-ng-ink">Daily score</Text>
          {parts.map((p) => (
            <View key={p.label} className="gap-[3px]">
              <View className="flex-row justify-between">
                <Text className="font-inter text-[11px] text-ng-muted">{p.label}</Text>
                <Text className="font-inter text-[11px] text-ng-muted">
                  {p.v}/{p.max}
                </Text>
              </View>
              <ProgressBar value={p.v / p.max} />
            </View>
          ))}
        </View>
      </Card>

      {/* Top 3 */}
      <View className="gap-2.5" accessibilityLabel="Top tasks">
        <SectionTitle action="All tasks" onAction={() => navigation.navigate('GoalsTasks', { screen: 'Focus' })}>
          Top 3 today
        </SectionTitle>
        <View className="rounded-2xl border border-ng-line bg-ng-card px-3.5 py-1">
          {tasks.map((t, i) => (
            <TaskLine
              key={t.id}
              task={t}
              divider={i > 0}
              onToggle={() => void toggleTask(t)}
              onMoveToToday={() => void moveToToday(t)}
              onOpen={() => navigation.navigate('GoalsTasks', { screen: 'TaskDetail', params: { taskId: t.id } })}
            />
          ))}
          {tasks.length < 3 ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => setAdding(true)}
              className="flex-row items-center gap-3 py-3 active:opacity-80"
              style={tasks.length ? { borderTopWidth: 1, borderTopColor: ng.line } : undefined}
            >
              <View className="h-[22px] w-[22px] items-center justify-center rounded-full border border-dashed border-ng-line-strong">
                <Ionicons name="add" size={14} color={ng.muted} />
              </View>
              <Muted>{tasks.length ? 'Add a task for today' : 'Nothing planned yet · Add a task'}</Muted>
            </Pressable>
          ) : null}
        </View>
      </View>

      {/* Streaks */}
      <View className="gap-2.5" accessibilityLabel="Habit streaks">
        <SectionTitle action="Habits" onAction={() => navigation.navigate('Streaks')}>
          Streaks
        </SectionTitle>
        <StreakTicker
          items={[
            { key: 'fajr', label: 'Fajr on time', days: fajrStreak, color: ng.amber },
            ...[...habits].sort((x, y) => y.streak - x.streak).map((h) => ({ key: h.habit.id, label: h.habit.title, days: h.streak, color: ng.emerald })),
          ]}
          onPress={() => navigation.navigate('Streaks')}
        />
      </View>

      {/* Quick actions */}
      <View className="flex-row gap-2.5" accessibilityLabel="Quick actions">
        <QuickAction label="Dhikr" onPress={() => navigation.navigate('Spiritual')}>
          <BeadsIcon color={ng.amber} />
        </QuickAction>
        <QuickAction label="Focus" onPress={() => navigation.navigate('GoalsTasks', { screen: 'Focus' })}>
          <TimerIcon color={ng.emerald} />
        </QuickAction>
        <QuickAction label="Expense" onPress={() => openQuickAdd()}>
          <WalletIcon color={ng.emerald} />
        </QuickAction>
        <QuickAction label="Note" onPress={() => navigation.navigate('PointsNotes')}>
          <NoteIcon color={ng.emerald} />
        </QuickAction>
      </View>

      {/* Verse */}
      {verse ? (
        <Card accessibilityLabel="Verse of the day" style={{ gap: 10 }}>
          <Eyebrow>{verse.mood ? `For your mood: ${moodLabel(verse.mood).toLowerCase()}` : 'Verse of the day'}</Eyebrow>
          <Text
            accessibilityLanguage="ar"
            className="text-right font-arabic text-[26px] leading-[42px] text-ng-ink"
            style={{ writingDirection: 'rtl' }}
          >
            {verse.arabic}
          </Text>
          <Text className="font-inter text-[15px] leading-[22px] text-ng-ink">{verse.english}</Text>
          <Muted className="text-xs">{verse.ref}</Muted>
        </Card>
      ) : null}

      {/* Reflection: one tap a day; feeds the score and the weekly review */}
      <Card accessibilityLabel="How was today?" style={{ gap: 12, padding: 16 }}>
        <View className="flex-row items-center justify-between">
          <Text className="font-inter-semibold text-[15px] text-ng-ink">How was today?</Text>
          <Muted className="text-xs">{todayMood != null ? 'Saved · tap to change' : '+10 to your score'}</Muted>
        </View>
        <View className="flex-row gap-2">
          {MOOD_FACES.map((f) => {
            const on = todayMood === f.v;
            return (
              <Pressable
                key={f.v}
                accessibilityRole="button"
                accessibilityLabel={f.label}
                accessibilityState={{ selected: on }}
                onPress={() => void reflect(f.v)}
                className="h-12 flex-1 items-center justify-center rounded-[14px]"
                style={on ? { backgroundColor: f.color } : { backgroundColor: ng.bg, borderWidth: 1, borderColor: ng.line }}
              >
                <Ionicons name={f.icon} size={22} color={on ? ng.bg : f.color} />
              </Pressable>
            );
          })}
        </View>
      </Card>

      {/* Week so far */}
      <Pressable
        accessibilityRole="button"
        onPress={() => navigation.navigate('Review')}
        className="flex-row items-center justify-between gap-3 rounded-[20px] bg-ng-emerald px-[18px] py-4 active:opacity-90"
      >
        <View className="gap-0.5">
          <Text className="font-inter-semibold text-[15px] text-ng-bg">Your week so far</Text>
          <Text className="font-inter text-[13px] text-ng-bg">
            {weekPrayed} of {weekPossible} prayers · {streaksAlive} {streaksAlive === 1 ? 'streak' : 'streaks'} alive
          </Text>
        </View>
        <ChevronRightIcon color={ng.bg} />
      </Pressable>
      <AddTaskSheet visible={adding} onClose={() => setAdding(false)} />
    </Screen>
  );
}

/** Same colours as the Plan tab: high amber, medium emerald, low grey. */
const PRIORITY_COLOR: Record<string, string> = { high: ng.amber, med: ng.emerald, low: '#5D6B64' };

/** Short due label for a task row: Overdue, Today, Tomorrow, a weekday or date; repeating tasks show their rule. */
function whenLabel(t: TaskRow, done: boolean): { label: string; overdue: boolean } {
  if (!done && isTaskOverdue(t.due_at)) return { label: 'Overdue', overdue: true };
  const repeat = describeRepeat(taskRepeat(t));
  if (repeat) return { label: repeat, overdue: false };
  if (t.due_at == null) return { label: 'Anytime', overdue: false };
  const d = new Date(t.due_at);
  if (isToday(d)) return { label: 'Today', overdue: false };
  if (isTomorrow(d)) return { label: 'Tomorrow', overdue: false };
  return { label: differenceInCalendarDays(d, new Date()) < 7 ? format(d, 'EEE') : format(d, 'd MMM'), overdue: false };
}

/** One task in Today's card. An overdue one-off task gets an amber circle and a one-tap move to today. */
function TaskLine({
  task,
  divider,
  onToggle,
  onMoveToToday,
  onOpen,
}: {
  task: TaskRow;
  divider: boolean;
  onToggle: () => void;
  onMoveToToday: () => void;
  onOpen: () => void;
}) {
  const done = isTaskDoneToday(task);
  const when = whenLabel(task, done);
  // A missed repeating task rolls on by itself, so only one-offs get the move button.
  const canMove = when.overdue && task.recurrence === 'none';
  const color = PRIORITY_COLOR[task.priority] ?? ng.emerald;
  return (
    <View className="flex-row items-center gap-3 py-3" style={divider ? { borderTopWidth: 1, borderTopColor: ng.line } : undefined}>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: done }}
        accessibilityLabel={`Complete ${task.title}`}
        hitSlop={10}
        onPress={onToggle}
        className="h-[22px] w-[22px] items-center justify-center rounded-full"
        style={done ? { backgroundColor: color } : { borderWidth: 2, borderColor: color }}
      >
        {done ? <CheckIcon color={ng.bg} size={12} /> : null}
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={`${task.title}, ${task.priority} priority`} onPress={onOpen} className="flex-1 flex-row items-center gap-2">
        <Text numberOfLines={1} className={`shrink font-inter-medium text-[15px] ${done ? 'text-ng-faint line-through' : 'text-ng-ink'}`}>
          {task.title}
        </Text>
        {task.priority === 'high' && !done ? (
          <View className="rounded-md px-1.5 py-0.5" style={{ backgroundColor: ng.amberLine }}>
            <Text className="font-inter-semibold text-[10px] text-ng-amber">High</Text>
          </View>
        ) : null}
      </Pressable>
      {canMove ? (
        <Pressable accessibilityRole="button" accessibilityLabel={`Move ${task.title} to today`} hitSlop={8} onPress={onMoveToToday}>
          <Text className="font-inter-medium text-xs" style={{ color: ng.danger }}>
            Overdue · move to today
          </Text>
        </Pressable>
      ) : (
        <Text className="font-inter text-xs" style={{ color: done ? ng.faint : when.overdue ? ng.danger : ng.muted }}>
          {done ? 'Done' : when.label}
        </Text>
      )}
    </View>
  );
}

function QuickAction({ label, onPress, children }: { label: string; onPress: () => void; children: React.ReactNode }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      className="flex-1 items-center gap-1.5 rounded-2xl border border-ng-line bg-ng-card px-1 py-3 active:opacity-80"
    >
      {children}
      <Text className="font-inter text-xs text-ng-ink">{label}</Text>
    </Pressable>
  );
}
