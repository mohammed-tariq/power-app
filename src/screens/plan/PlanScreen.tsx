import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, RefreshControl, Text, View } from 'react-native';
import type { CompositeNavigationProp } from '@react-navigation/native';
import { useFocusEffect, useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { addDays, endOfDay, format, startOfWeek } from 'date-fns';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

import { CheckIcon } from '../../components/icons';
import { Button, Card, IconButton, Muted, ProgressBar, Screen, ScreenTitle, Tag } from '../../components/ui';
import { ProfileButton } from '../../components/ProfileButton';
import { useDatabase } from '../../context/DatabaseContext';
import { getFardPrayersInRange } from '../../db/prayerRepos';
import { getGoals, getHabitLogs, getHabits, getTasks, setTaskCompleted, toggleHabitLog } from '../../db/repos';
import type { FardPrayerLogRow, GoalRow, HabitLogRow, HabitRow, TaskPriority, TaskRow } from '../../db/types';
import { formatMmSs, phaseLabel, usePomodoroTimer } from '../../hooks/usePomodoroTimer';
import type { GoalsTasksStackParamList, RootStackParamList } from '../../navigation/RootNavigator';
import { findNextPrayer, loadPrayerDays, type NextPrayer } from '../../services/prayerTimes';
import { dismissMissed, getShieldInfo, spendShield, type ShieldInfo } from '../../services/streakShield';
import { fonts, ng } from '../../theme/nightGarden';
import { consecutiveDays, fajrOnTimeStreak, habitStreakDays } from '../../utils/streaks';
import { formatTaskDueLine, isTaskDoneToday, isTaskOpenOrDoneToday, isTaskOverdue } from '../../utils/taskExpiry';
import { AddTaskSheet } from './AddTaskSheet';
import { FocusSessionModal } from './FocusSessionModal';
import { repeatLine } from '../../utils/taskRepeat';

type Nav = CompositeNavigationProp<
  NativeStackNavigationProp<GoalsTasksStackParamList, 'Focus'>,
  NativeStackNavigationProp<RootStackParamList>
>;

type Tab = 'Tasks' | 'Habits' | 'Goals';

const PRIORITY_COLOR: Record<TaskPriority, string> = { high: ng.amber, med: ng.emerald, low: '#5D6B64' };
const PRIORITY_LABEL: Record<TaskPriority, string> = { high: 'High', med: 'Med', low: 'Low' };
const PRIORITY_RANK: Record<TaskPriority, number> = { high: 0, med: 1, low: 2 };
const byPriority = (a: TaskRow, b: TaskRow) =>
  PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] ||
  (a.due_at ?? Infinity) - (b.due_at ?? Infinity) ||
  a.sort_order - b.sort_order;

const WEEK_LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

const dayKey = (d: Date) => format(d, 'yyyy-MM-dd');

type HabitData = { habit: HabitRow; logs: HabitLogRow[]; streak: number };

/** v2 Plan: focus timer, then Tasks / Habits / Goals. */
export function PlanScreen() {
  const navigation = useNavigation<Nav>();
  const { db, ready, revision, bump } = useDatabase();
  const timer = usePomodoroTimer();

  const asked = useRoute<RouteProp<GoalsTasksStackParamList, 'Focus'>>().params?.tab;
  const [tab, setTab] = useState<Tab>(asked ?? 'Tasks');
  useEffect(() => {
    if (asked) setTab(asked);
  }, [asked]);
  const [tasks, setTasks] = useState<TaskRow[]>([]);
  const [habits, setHabits] = useState<HabitData[]>([]);
  const [goals, setGoals] = useState<GoalRow[]>([]);
  const [prayerLogs, setPrayerLogs] = useState<FardPrayerLogRow[]>([]);
  const [shield, setShield] = useState<ShieldInfo | null>(null);
  const [nextPrayer, setNextPrayer] = useState<NextPrayer | null>(null);
  const [adding, setAdding] = useState(false);
  const [focusOpen, setFocusOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!db) return;
    const [t, h, g, pl, sh] = await Promise.all([
      getTasks(db),
      getHabits(db),
      getGoals(db),
      getFardPrayersInRange(db, dayKey(addDays(new Date(), -60)), dayKey(new Date())),
      getShieldInfo(),
    ]);
    setTasks(t.filter(isTaskOpenOrDoneToday));
    setGoals(g);
    setPrayerLogs(pl);
    setShield(sh);
    setHabits(
      await Promise.all(
        h.map(async (habit) => {
          const logs = habit.mode === 'streak' ? await getHabitLogs(db, habit.id) : [];
          return { habit, logs, streak: habitStreakDays(habit, logs) };
        }),
      ),
    );
  }, [db]);

  useEffect(() => {
    if (ready && db) void load();
  }, [ready, db, revision, load]);

  useFocusEffect(
    useCallback(() => {
      if (!db) return;
      void loadPrayerDays(db).then((d) => setNextPrayer(d ? findNextPrayer(d.today, d.tomorrow) : null));
    }, [db]),
  );

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await load();
    } finally {
      setRefreshing(false);
    }
  };

  // ── Tasks ──
  const endToday = endOfDay(new Date()).getTime();
  const groups = useMemo(() => {
    const open = tasks.filter((t) => !isTaskDoneToday(t));
    const today = open.filter((t) => t.due_at != null && t.due_at <= endToday);
    const upcoming = open.filter((t) => t.due_at != null && t.due_at > endToday);
    const anytime = open.filter((t) => t.due_at == null);
    const done = tasks.filter(isTaskDoneToday);
    return [
      { name: 'Today', items: today.sort(byPriority) },
      { name: 'Upcoming', items: upcoming.sort(byPriority) },
      { name: 'Anytime', items: anytime.sort(byPriority) },
      { name: 'Done today', items: done },
    ].filter((g) => g.items.length);
  }, [tasks, endToday]);
  const focusTask = groups.find((g) => g.name !== 'Done today')?.items[0] ?? null;
  const allClear = !tasks.some((t) => !isTaskDoneToday(t) && t.due_at != null && t.due_at <= endToday);
  const tomorrowTasks = tasks.filter(
    (t) => t.due_at != null && t.due_at > endToday && t.due_at <= endOfDay(addDays(new Date(), 1)).getTime(),
  );

  const toggleTask = async (t: TaskRow) => {
    if (!db) return;
    await setTaskCompleted(db, t.id, !isTaskDoneToday(t));
    bump();
  };

  // ── Habits ──
  const today = dayKey(new Date());
  const yesterday = dayKey(addDays(new Date(), -1));
  const dayBefore = dayKey(addDays(new Date(), -2));
  const missed = shield
    ? habits.find(({ habit, logs }) => {
        if (habit.mode !== 'streak' || shield.isDismissed(habit.id, yesterday)) return false;
        const done = new Set(logs.map((l) => l.day));
        if (done.has(yesterday)) return false;
        // Streak alive up to the day before yesterday (at least 2 days) is worth saving.
        return consecutiveDays((d) => done.has(d), addDays(new Date(), -2)) >= 2 && done.has(dayBefore);
      })
    : undefined;
  const missedStreak = missed
    ? consecutiveDays((d) => missed.logs.some((l) => l.day === d), addDays(new Date(), -2))
    : 0;

  const toggleHabitDay = async (habitId: string, day: string) => {
    if (!db) return;
    await toggleHabitLog(db, habitId, day);
    bump();
  };

  const applyShield = async (habitId: string) => {
    if (!db) return;
    if (await spendShield(habitId, yesterday)) {
      await toggleHabitLog(db, habitId, yesterday);
      bump();
    }
  };

  const restart = async (habitId: string) => {
    await dismissMissed(habitId, yesterday);
    setShield(await getShieldInfo());
  };

  const weekStart = startOfWeek(new Date(), { weekStartsOn: 1 });
  const weekDays = WEEK_LETTERS.map((l, i) => ({ l, day: dayKey(addDays(weekStart, i)) }));
  const fajrOnTime = new Set(prayerLogs.filter((p) => p.prayer === 'fajr' && p.status === 'on_time').map((p) => p.day));

  const running = timer.mode === 'running';

  return (
    <>
      <Screen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={ng.emerald} />}>
        <View className="flex-row items-center justify-between">
          <View className="flex-row items-center gap-3">
            {/* Plan isn't on the bottom bar, so it needs a way back like other pages. */}
            <IconButton accessibilityLabel="Back" onPress={() => navigation.goBack()}>
              <Ionicons name="chevron-back" size={20} color={ng.ink} />
            </IconButton>
            <ScreenTitle>Plan</ScreenTitle>
          </View>
          <View className="flex-row items-center gap-2">
          <ProfileButton />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Add task"
            onPress={() => setAdding(true)}
            className="h-11 w-11 items-center justify-center rounded-[14px] bg-ng-emerald active:opacity-80"
          >
            <Ionicons name="add" size={24} color={ng.bg} />
          </Pressable>
          </View>
        </View>

        {/* Focus timer */}
        <Card tone="prayer" accessibilityLabel="Focus timer" style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
          <Pressable
            className="flex-1 gap-1"
            accessibilityRole="button"
            accessibilityHint="Opens full-screen focus"
            onPress={() => setFocusOpen(true)}
          >
            <Text className="font-inter-semibold text-xs uppercase tracking-[1px] text-ng-emerald">
              {running ? (timer.phase === 'work' ? 'Focusing' : phaseLabel(timer.phase)) : timer.mode === 'paused' ? 'Paused' : 'Focus session'}
            </Text>
            <Text style={{ fontFamily: fonts.displayBold, fontSize: 44, color: ng.ink, letterSpacing: -0.8 }}>
              {formatMmSs(timer.secondsLeft)}
            </Text>
            <Muted numberOfLines={1}>
              {focusTask ? `On: ${focusTask.title}` : 'Pick a task to focus on'} · {timer.completedWorkBlocks}{' '}
              {timer.completedWorkBlocks === 1 ? 'session' : 'sessions'} today
            </Muted>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={running ? 'Pause focus' : 'Start focus'}
            onPress={() => {
              if (running) timer.onPause();
              else {
                timer.onStart();
                setFocusOpen(true);
              }
            }}
            className="h-16 w-16 items-center justify-center rounded-full bg-ng-emerald active:opacity-80"
          >
            <Svg width={26} height={26} viewBox="0 0 24 24" fill={ng.bg}>
              {running ? (
                <>
                  <Rect x={6} y={5} width={4} height={14} rx={1.5} />
                  <Rect x={14} y={5} width={4} height={14} rx={1.5} />
                </>
              ) : (
                <Path d="M8 5.5v13a1 1 0 0 0 1.5.9l10-6.5a1 1 0 0 0 0-1.8l-10-6.5A1 1 0 0 0 8 5.5z" />
              )}
            </Svg>
          </Pressable>
        </Card>

        {/* Segmented control */}
        <View accessibilityRole="tablist" className="flex-row gap-1 rounded-[14px] border border-ng-line bg-ng-card p-1">
          {(['Tasks', 'Habits', 'Goals'] as Tab[]).map((t) => (
            <Pressable
              key={t}
              accessibilityRole="tab"
              accessibilityState={{ selected: tab === t }}
              onPress={() => setTab(t)}
              className={`h-10 flex-1 items-center justify-center rounded-[10px] ${tab === t ? 'bg-ng-line' : ''}`}
            >
              <Text className={`font-inter-semibold text-sm ${tab === t ? 'text-ng-ink' : 'text-ng-muted'}`}>{t}</Text>
            </Pressable>
          ))}
        </View>

        {tab === 'Tasks' ? (
          <View className="gap-2.5">
            {allClear ? <AllClear onAdd={() => setAdding(true)} onAsk={() => navigation.navigate('Main', { screen: 'Ask' })} /> : null}
            {groups
              .filter((g) => !(allClear && g.name === 'Today'))
              .map((g) => (
                <View key={g.name} className="gap-2.5">
                  <Text accessibilityRole="header" className="mt-1.5 font-inter-semibold text-[13px] uppercase tracking-[0.8px] text-ng-muted">
                    {g.name}
                  </Text>
                  {g.items.map((t) => (
                    <TaskRowView
                      key={t.id}
                      task={t}
                      onToggle={() => void toggleTask(t)}
                      onOpen={() => navigation.navigate('TaskDetail', { taskId: t.id })}
                    />
                  ))}
                </View>
              ))}
            {allClear && tomorrowTasks.length ? (
              <View className="flex-row items-center justify-between rounded-2xl border border-ng-line bg-ng-card px-3.5 py-3">
                <Muted>Tomorrow</Muted>
                <Text numberOfLines={1} className="ml-3 flex-shrink font-inter text-[13px] text-ng-ink">
                  {tomorrowTasks.length} {tomorrowTasks.length === 1 ? 'task' : 'tasks'} · {tomorrowTasks[0]!.title}
                </Text>
              </View>
            ) : null}
          </View>
        ) : null}

        {tab === 'Habits' ? (
          <View className="gap-2.5">
            {missed && shield ? (
              <View className="gap-3.5 rounded-3xl bg-ng-card p-[18px]" style={{ borderWidth: 1.5, borderColor: ng.amber }}>
                <View className="flex-row items-center gap-3">
                  <View className="h-12 w-12 items-center justify-center rounded-2xl" style={{ backgroundColor: '#2A2412' }}>
                    <Svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke={ng.amber} strokeWidth={1.8} strokeLinejoin="round">
                      <Path d="M12 3l8 3v6c0 4.5-3.4 8.2-8 9-4.6-.8-8-4.5-8-9V6z" />
                    </Svg>
                  </View>
                  <View className="flex-1 gap-0.5">
                    <Text className="font-inter-semibold text-base text-ng-ink">You missed &quot;{missed.habit.title}&quot; yesterday</Text>
                    <Muted>Your {missedStreak}-day streak can still be saved.</Muted>
                  </View>
                </View>
                {missed.habit.description ? (
                  <View className="rounded-[14px] border border-ng-line bg-ng-bg px-3.5 py-3">
                    <Text className="font-inter text-sm leading-5 text-ng-ink">
                      <Text className="text-ng-muted">Your niyyah: </Text>
                      {missed.habit.description}
                    </Text>
                  </View>
                ) : null}
                {shield.left > 0 ? (
                  <Button
                    label={`Use streak shield (${shield.left} left this week)`}
                    variant="amber"
                    className="h-[50px]"
                    onPress={() => void applyShield(missed.habit.id)}
                  />
                ) : (
                  <Muted className="text-center">No shields left this week. They reset on Monday.</Muted>
                )}
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void restart(missed.habit.id)}
                  className="h-[50px] items-center justify-center rounded-[14px] border border-ng-line"
                >
                  <Text className="font-inter-semibold text-[15px] text-ng-ink">Start again from day 1</Text>
                </Pressable>
              </View>
            ) : null}

            <HabitCard
              name="Fajr on time"
              why="Logged from your prayers"
              streak={fajrOnTimeStreak(prayerLogs)}
              color={ng.amber}
              cells={weekDays.map((d) => ({ ...d, state: d.day > today ? 'future' : fajrOnTime.has(d.day) ? 'done' : 'empty' }))}
            />
            {habits.map(({ habit, logs, streak }) => {
              const done = new Set(logs.map((l) => l.day));
              const startDay = dayKey(new Date(habit.current_streak_started_at ?? habit.created_at));
              const isQuit = habit.mode === 'break_bad';
              return (
                <HabitCard
                  key={habit.id}
                  name={isQuit ? `Quit: ${habit.title}` : habit.title}
                  why={habit.description ? `Why: ${habit.description}` : isQuit ? 'Clean days since last slip' : 'Tap today to log it'}
                  streak={streak}
                  color={ng.emerald}
                  onPressCell={isQuit ? undefined : (day) => void toggleHabitDay(habit.id, day)}
                  cells={weekDays.map((d) => ({
                    ...d,
                    state:
                      d.day > today
                        ? 'future'
                        : isQuit
                          ? d.day >= startDay
                            ? 'done'
                            : 'empty'
                          : shield?.isShielded(habit.id, d.day) && done.has(d.day)
                            ? 'shield'
                            : done.has(d.day)
                              ? 'done'
                              : 'empty',
                  }))}
                />
              );
            })}
            <Muted className="text-xs">One free skip a week keeps a long streak going.</Muted>
            <Button label="Manage habits" variant="subtle" onPress={() => navigation.navigate('Streaks')} />
          </View>
        ) : null}

        {tab === 'Goals' ? (
          <View className="gap-2.5">
            {goals.length === 0 ? <Muted>No goals yet. Set one for the next month, quarter or year.</Muted> : null}
            {goals.map((g) => (
              <Pressable
                key={g.id}
                accessibilityRole="button"
                onPress={() => navigation.navigate('GoalDetail', { goalId: g.id })}
                className="gap-2 rounded-[18px] border border-ng-line bg-ng-card p-3.5 active:opacity-80"
              >
                <View className="flex-row justify-between">
                  <Text numberOfLines={1} className="flex-1 font-inter-semibold text-[15px] text-ng-ink">
                    {g.title}
                  </Text>
                  <Text className="font-inter-semibold text-[15px] text-ng-emerald">{Math.round(g.progress)}%</Text>
                </View>
                <ProgressBar value={g.progress / 100} height={6} />
                <Muted className="text-xs">
                  {g.target_date ? `Target: ${format(new Date(g.target_date), 'MMM yyyy')}` : 'No target date'}
                  {g.description ? ` · ${g.description}` : ''}
                </Muted>
              </Pressable>
            ))}
            <Button label="New goal" variant="subtle" onPress={() => navigation.navigate('GoalEdit', {})} />
          </View>
        ) : null}
      </Screen>

      <AddTaskSheet visible={adding} onClose={() => setAdding(false)} />
      <FocusSessionModal
        visible={focusOpen}
        timer={timer}
        taskTitle={focusTask?.title ?? null}
        nextPrayer={nextPrayer}
        onClose={() => setFocusOpen(false)}
      />
    </>
  );
}

function TaskRowView({ task, onToggle, onOpen }: { task: TaskRow; onToggle: () => void; onOpen: () => void }) {
  const done = isTaskDoneToday(task);
  const color = PRIORITY_COLOR[task.priority];
  const overdue = !done && isTaskOverdue(task.due_at);
  const repeat = repeatLine(task);
  const meta = [PRIORITY_LABEL[task.priority], repeat ?? formatTaskDueLine(task)?.replace('Due · ', '')]
    .filter(Boolean)
    .join(' · ');
  return (
    <View className="flex-row items-center gap-3 rounded-2xl border border-ng-line bg-ng-card px-3.5 py-3">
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
      <Pressable className="flex-1 gap-0.5" accessibilityRole="button" onPress={onOpen}>
        <Text numberOfLines={1} className={`font-inter-medium text-[15px] ${done ? 'text-ng-faint line-through' : 'text-ng-ink'}`}>
          {task.title}
        </Text>
        <Muted className="text-xs">{meta}</Muted>
      </Pressable>
      {overdue ? <Tag label="Overdue" color={ng.danger} /> : <Ionicons name="chevron-forward" size={16} color="#5D6B64" />}
    </View>
  );
}

type CellState = 'done' | 'shield' | 'empty' | 'future';

function HabitCard({
  name,
  why,
  streak,
  color,
  cells,
  onPressCell,
  onPressCard,
}: {
  name: string;
  why: string;
  streak: number;
  color: string;
  cells: { l: string; day: string; state: CellState }[];
  onPressCell?: (day: string) => void;
  onPressCard?: () => void;
}) {
  const body = (
    <>
      <View className="flex-row items-center justify-between">
        <View className="flex-1 gap-0.5 pr-2">
          <Text numberOfLines={1} className="font-inter-semibold text-[15px] text-ng-ink">
            {name}
          </Text>
          <Muted numberOfLines={1} className="text-xs">
            {why}
          </Muted>
        </View>
        <Tag label={`${streak} ${streak === 1 ? 'day' : 'days'}`} color={color} />
      </View>
      <View className="flex-row gap-1.5">
        {cells.map((c) => {
          const style =
            c.state === 'done'
              ? { backgroundColor: color }
              : c.state === 'shield'
                ? { borderWidth: 1.5, borderStyle: 'dashed' as const, borderColor: color }
                : c.state === 'future'
                  ? { borderWidth: 1, borderColor: ng.raised }
                  : { backgroundColor: ng.bg, borderWidth: 1, borderColor: ng.line };
          const cell = <View className="h-7 self-stretch rounded-lg" style={style} />;
          return (
            <View key={c.day} className="flex-1 items-center gap-1">
              {onPressCell && c.state !== 'future' ? (
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: c.state === 'done' || c.state === 'shield' }}
                  accessibilityLabel={`${name}, ${format(new Date(`${c.day}T12:00:00`), 'EEEE')}`}
                  onPress={() => onPressCell(c.day)}
                  className="self-stretch"
                >
                  {cell}
                </Pressable>
              ) : (
                cell
              )}
              <Text className="font-inter text-[10px] text-ng-muted">{c.l}</Text>
            </View>
          );
        })}
      </View>
    </>
  );
  if (onPressCard) {
    return (
      <Pressable accessibilityRole="button" onPress={onPressCard} className="gap-2.5 rounded-[18px] border border-ng-line bg-ng-card p-3.5 active:opacity-80">
        {body}
      </Pressable>
    );
  }
  return <View className="gap-2.5 rounded-[18px] border border-ng-line bg-ng-card p-3.5">{body}</View>;
}

function AllClear({ onAdd, onAsk }: { onAdd: () => void; onAsk: () => void }) {
  return (
    <View className="items-center gap-3.5 px-4 py-6">
      <Svg width={120} height={96} viewBox="0 0 120 96" fill="none">
        <Rect x={18} y={14} width={84} height={68} rx={16} stroke={ng.line} strokeWidth={2} />
        <Path d="M40 48l12 12 28-28" stroke={ng.emerald} strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" />
        <Circle cx={100} cy={16} r={5} fill={ng.amber} />
        <Circle cx={14} cy={76} r={3} fill={ng.emerald} />
      </Svg>
      <Text className="font-display text-[22px] text-ng-ink">All clear for today</Text>
      <Muted className="text-center text-[15px] leading-[22px]">Nothing due. Enjoy it, or get a head start on tomorrow.</Muted>
      <View className="mt-2 gap-2 self-stretch">
        <Button label="Add a task" className="h-[50px]" onPress={onAdd} />
        <Pressable
          accessibilityRole="button"
          onPress={onAsk}
          className="h-[50px] items-center justify-center rounded-[14px] border border-ng-line bg-ng-card"
        >
          <Text className="font-inter-semibold text-[15px] text-ng-ink">Brain-dump to the AI</Text>
        </Pressable>
      </View>
    </View>
  );
}
