import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';

import { showToast } from '../../components/Dialog';
import { Button, Card, Muted, ProgressBar, SectionTitle } from '../../components/ui';
import { Sheet } from '../../components/ui/kit';
import { useDatabase } from '../../context/DatabaseContext';
import {
  getCourses,
  getModules,
  parseChecklist,
  setCourseStatus,
  updateModule,
  type ChecklistItem,
  type CourseModuleRow,
  type CourseWithProgress,
} from '../../db/learningRepos';
import { usePomodoroTimer } from '../../hooks/usePomodoroTimer';
import type { RootStackParamList } from '../../navigation/RootNavigator';
import { ng } from '../../theme/nightGarden';
import { FocusSessionModal } from '../plan/FocusSessionModal';

type Ongoing = { course: CourseWithProgress; next: CourseModuleRow | null; modules: CourseModuleRow[] };

/** Progress as a share: checklist steps when the course has them, else modules done. */
const pctOf = (c: Pick<CourseWithProgress, 'items' | 'ticked' | 'modules' | 'done'>) =>
  c.items > 0 ? c.ticked / c.items : c.modules > 0 ? c.done / c.modules : 0;

const hoursText = (min: number) => (min >= 60 ? `${Math.floor(min / 60)}h${min % 60 ? ` ${min % 60}m` : ''}` : `${min}m`);

/** Today's "Learning": ongoing courses with progress, a 25-minute study button, and ticking off what got done. */
export function LearningCard() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { db, ready, revision } = useDatabase();
  const [ongoing, setOngoing] = useState<Ongoing[]>([]);
  const timer = usePomodoroTimer();
  const [focus, setFocus] = useState<Ongoing | null>(null);
  const [finish, setFinish] = useState<{ item: Ongoing; minutes: number } | null>(null);
  const started = useRef(0);
  const blocks = useRef(timer.completedWorkBlocks);
  /** The course being studied; outlives the focus screen ("Done early" closes it before the block counts). */
  const active = useRef<Ongoing | null>(null);

  const load = useCallback(async () => {
    if (!db) return;
    const courses = (await getCourses(db)).filter((c) => c.status === 'ongoing' && c.modules > 0);
    setOngoing(
      await Promise.all(
        courses.slice(0, 3).map(async (course) => {
          const modules = await getModules(db, course.id);
          return { course, modules, next: modules.find((m) => m.status !== 'done') ?? null };
        }),
      ),
    );
  }, [db]);

  useEffect(() => {
    if (ready) void load();
  }, [ready, revision, load]);

  // A finished work block (on time or "Done early") opens the "what did you get through?" sheet.
  useEffect(() => {
    if (timer.completedWorkBlocks > blocks.current && active.current) {
      const minutes = Math.max(1, Math.min(timer.preset.work, Math.round((Date.now() - started.current) / 60_000)));
      setFinish({ item: active.current, minutes });
      active.current = null;
      setFocus(null);
    }
    blocks.current = timer.completedWorkBlocks;
  }, [timer.completedWorkBlocks, timer.preset.work]);

  const study = (item: Ongoing) => {
    timer.selectPreset('pomodoro');
    timer.onStart();
    started.current = Date.now();
    active.current = item;
    setFinish(null);
    setFocus(item);
  };

  if (!ongoing.length) return null;
  const [first, ...rest] = ongoing;

  return (
    <View className="gap-2.5" accessibilityLabel="Learning">
      <SectionTitle action="All" onAction={() => navigation.navigate('Courses')}>
        Learning
      </SectionTitle>
      <Card style={{ gap: 8 }}>
        <Pressable accessibilityRole="button" onPress={() => navigation.navigate('Course', { id: first!.course.id })} className="gap-2 active:opacity-80">
          <View className="flex-row items-center justify-between gap-2">
            <Text className="flex-1 font-inter-semibold text-[15px] text-ng-ink" numberOfLines={1}>
              {first!.course.title}
            </Text>
            <Muted className="text-[13px]">{Math.round(pctOf(first!.course) * 100)}%</Muted>
          </View>
          <ProgressBar value={pctOf(first!.course)} height={5} />
          {first!.next ? (
            <View className="gap-0.5">
              <Text className="font-inter text-[13px] text-ng-ink" numberOfLines={1}>
                Next · {first!.next.title}
              </Text>
              <Muted className="text-xs">
                {stepsText(first!.next)}
                {first!.course.minutes > 0 ? ` · ${hoursText(first!.course.minutes)} studied` : ''}
              </Muted>
            </View>
          ) : null}
        </Pressable>
        <View className="flex-row gap-2 pt-1">
          <Button label="▶  Study 25 min" size="sm" className="flex-1" onPress={() => study(first!)} />
          <Button label="Mark done" size="sm" variant="subtle" onPress={() => setFinish({ item: first!, minutes: 0 })} />
        </View>
      </Card>
      {rest.map((o) => (
        <Pressable
          key={o.course.id}
          accessibilityRole="button"
          onPress={() => navigation.navigate('Course', { id: o.course.id })}
          className="flex-row items-center gap-3 rounded-2xl border border-ng-line bg-ng-card px-4 py-3 active:opacity-80"
        >
          <View className="flex-1 gap-0.5">
            <Text className="font-inter-semibold text-[14px] text-ng-ink" numberOfLines={1}>
              {o.course.title}
            </Text>
            <Muted className="text-xs" numberOfLines={1}>
              {o.next ? `${o.next.title} · ` : ''}
              {Math.round(pctOf(o.course) * 100)}%
            </Muted>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Study ${o.course.title} for 25 minutes`}
            onPress={() => study(o)}
            hitSlop={6}
            className="flex-row items-center gap-1 rounded-xl border border-ng-emerald-line px-3 py-1.5 active:opacity-70"
          >
            <Ionicons name="play" size={11} color={ng.emerald} />
            <Text className="font-inter-semibold text-[12.5px] text-ng-emerald">25</Text>
          </Pressable>
        </Pressable>
      ))}

      <FocusSessionModal
        visible={!!focus}
        timer={timer}
        taskTitle={focus ? `${focus.course.title}${focus.next ? ` · ${focus.next.title}` : ''}` : null}
        nextPrayer={null}
        onClose={() => setFocus(null)}
      />
      <FinishSheet
        state={finish}
        onClose={() => setFinish(null)}
        onAgain={(item) => study(ongoing.find((o) => o.course.id === item.course.id) ?? item)}
      />
    </View>
  );
}

const stepsText = (m: CourseModuleRow) => {
  const items = parseChecklist(m);
  return items.length ? `${items.filter((i) => i.done).length} of ${items.length} steps` : m.status === 'doing' ? 'In progress' : 'Not started';
};

/** After studying (or "Mark done"): tick the steps you got through; minutes and progress update the course. */
function FinishSheet({
  state,
  onClose,
  onAgain,
}: {
  state: { item: Ongoing; minutes: number } | null;
  onClose: () => void;
  onAgain: (item: Ongoing) => void;
}) {
  const { db, bump } = useDatabase();
  const mod = state?.item.next ?? null;
  const [steps, setSteps] = useState<ChecklistItem[]>([]);
  const [moduleDone, setModuleDone] = useState(false);

  useEffect(() => {
    if (!mod) return;
    setSteps(parseChecklist(mod));
    setModuleDone(false);
  }, [mod]);

  if (!state || !mod) return null;
  const c = state.item.course;
  const before = pctOf(c);
  const was = parseChecklist(mod);
  const finalSteps = moduleDone ? steps.map((s) => ({ ...s, done: true })) : steps;
  const gained = finalSteps.filter((s) => s.done).length - was.filter((s) => s.done).length;
  const doneNow = moduleDone || (finalSteps.length > 0 && finalSteps.every((s) => s.done));
  const after = pctOf({
    items: c.items,
    ticked: c.ticked + gained,
    modules: c.modules,
    done: c.done + (doneNow && mod.status !== 'done' ? 1 : 0),
  });

  const save = async () => {
    if (!db) return;
    const anyDone = finalSteps.some((s) => s.done);
    await updateModule(db, mod.id, {
      checklist_json: finalSteps.length ? JSON.stringify(finalSteps) : mod.checklist_json,
      status: doneNow ? 'done' : anyDone || state.minutes > 0 ? 'doing' : mod.status,
      minutes: mod.minutes + state.minutes,
    });
    const allDone = doneNow && state.item.modules.every((m) => m.id === mod.id || m.status === 'done');
    if (allDone) await setCourseStatus(db, c.id, 'completed');
    bump();
    onClose();
    showToast(allDone ? `${c.title} complete. Mabrook!` : state.minutes ? `${state.minutes} min logged` : 'Progress saved');
  };

  return (
    <Sheet visible onClose={onClose}>
      <Text className="font-display text-xl text-ng-ink">{state.minutes ? `Nice, ${state.minutes} minutes in` : mod.title}</Text>
      <Muted>{state.minutes ? `What did you get through in ${mod.title}?` : 'Tick what you finished.'}</Muted>
      {steps.map((s, k) => (
        <Pressable
          key={`${k}-${s.text}`}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: s.done || moduleDone }}
          onPress={() => setSteps(steps.map((x, j) => (j === k ? { ...x, done: !x.done } : x)))}
          className="flex-row items-center gap-3 py-1.5 active:opacity-70"
        >
          <View
            className="h-5 w-5 items-center justify-center rounded-md border"
            style={{ borderColor: s.done || moduleDone ? ng.emerald : ng.lineStrong, backgroundColor: s.done || moduleDone ? ng.emerald : 'transparent' }}
          >
            {s.done || moduleDone ? <Ionicons name="checkmark" size={14} color={ng.bg} /> : null}
          </View>
          <Text className="flex-1 font-inter text-[14.5px]" style={{ color: s.done || moduleDone ? ng.muted : ng.ink }}>
            {s.text}
          </Text>
        </Pressable>
      ))}
      <Pressable
        accessibilityRole="switch"
        accessibilityState={{ checked: moduleDone }}
        onPress={() => setModuleDone(!moduleDone)}
        className="flex-row items-center justify-between border-t border-ng-line pt-3 active:opacity-70"
      >
        <Text className="font-inter text-[14.5px] text-ng-ink">Module finished</Text>
        <View className="rounded-full px-2.5 py-1" style={{ backgroundColor: moduleDone ? ng.emerald : ng.raised }}>
          <Text className="font-inter-semibold text-[12px]" style={{ color: moduleDone ? ng.bg : ng.muted }}>
            {moduleDone ? 'Yes' : 'No'}
          </Text>
        </View>
      </Pressable>
      <Muted className="text-[13px]">
        {c.title} {Math.round(before * 100)}%{after > before ? <Text style={{ color: ng.emerald }}>{` → ${Math.round(after * 100)}%`}</Text> : null}
      </Muted>
      <View className="flex-row gap-2">
        {state.minutes ? (
          <Button
            label="Another 25"
            variant="subtle"
            className="flex-1"
            onPress={async () => {
              await save();
              onAgain(state.item);
            }}
          />
        ) : null}
        <Button label="Save" className="flex-1" onPress={() => void save()} />
      </View>
    </Sheet>
  );
}
