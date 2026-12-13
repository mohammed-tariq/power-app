import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { format, parseISO } from 'date-fns';

import { showAlert } from '../../components/Dialog';
import { Card, IconButton, Muted, ProgressRing, Screen, Tag } from '../../components/ui';
import { Segmented, StackHeader } from '../../components/ui/kit';
import { useDatabase } from '../../context/DatabaseContext';
import {
  deleteCourse,
  getCourse,
  getModules,
  parseChecklist,
  setCourseStatus,
  updateModule,
  type CourseModuleRow,
  type CourseRow,
  type CourseStatus,
  type ModuleStatus,
} from '../../db/learningRepos';
import type { RootStackParamList } from '../../navigation/RootNavigator';
import { ng } from '../../theme/nightGarden';

const NEXT: Record<ModuleStatus, ModuleStatus> = { todo: 'doing', doing: 'done', done: 'todo' };
const STATUS: Record<ModuleStatus, { label: string; color: string; bg: string }> = {
  todo: { label: 'To do', color: ng.muted, bg: ng.raised },
  doing: { label: 'In progress', color: ng.amber, bg: ng.amberLine },
  done: { label: 'Done', color: ng.emerald, bg: ng.emeraldSoft },
};

type Filter = 'all' | ModuleStatus;
const FILTERS: { value: Filter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'todo', label: 'To do' },
  { value: 'doing', label: 'Active' },
  { value: 'done', label: 'Done' },
];

const COURSE_STATUS: { value: CourseStatus; label: string }[] = [
  { value: 'ongoing', label: 'Ongoing' },
  { value: 'upcoming', label: 'Upcoming' },
  { value: 'completed', label: 'Completed' },
];

const today = () => format(new Date(), 'yyyy-MM-dd');
const statusLabel = (s: CourseStatus) => COURSE_STATUS.find((o) => o.value === s)?.label ?? s;
const range = (a: string | null, b: string | null) =>
  a ? `${format(parseISO(a), 'd MMM')}${b && b !== a ? ` – ${format(parseISO(b), 'd MMM')}` : ''}` : null;

/** The module to open first: the one scheduled for today, else the first in progress, else the first to do. */
function currentModule(modules: CourseModuleRow[]): CourseModuleRow | undefined {
  const t = today();
  return (
    modules.find((m) => m.start_day && m.start_day <= t && (m.end_day ?? m.start_day) >= t) ??
    modules.find((m) => m.status === 'doing') ??
    modules.find((m) => m.status === 'todo')
  );
}

/** A course for tracking: overall progress, its status, and modules you open to tick off. */
export function CourseScreen() {
  const navigation = useNavigation();
  const { params } = useRoute<RouteProp<RootStackParamList, 'Course'>>();
  const { db, ready, revision, bump } = useDatabase();
  const [course, setCourse] = useState<CourseRow | null>(null);
  const [modules, setModules] = useState<CourseModuleRow[]>([]);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState<Filter>('all');
  const [opened, setOpened] = useState(false);

  const load = useCallback(async () => {
    if (!db) return;
    setCourse(await getCourse(db, params.id));
    setModules(await getModules(db, params.id));
  }, [db, params.id]);

  useEffect(() => {
    if (ready) void load();
  }, [ready, revision, load]);

  // Open the current module the first time the course loads.
  useEffect(() => {
    if (opened || !modules.length) return;
    const cur = currentModule(modules);
    if (cur) setOpen(new Set([cur.id]));
    setOpened(true);
  }, [modules, opened]);

  if (!course) {
    return (
      <Screen withNav={false}>
        <StackHeader title="Course" />
        <Muted>This course no longer exists.</Muted>
      </Screen>
    );
  }

  const all = modules.flatMap(parseChecklist);
  const ticked = all.filter((c) => c.done).length;
  const doneModules = modules.filter((m) => m.status === 'done').length;
  const progress = all.length ? ticked / all.length : modules.length ? doneModules / modules.length : 0;
  const current = currentModule(modules);
  const shown = filter === 'all' ? modules : modules.filter((m) => m.status === filter);
  const dates = range(course.start_day, course.end_day);

  const patch = async (m: CourseModuleRow, p: Parameters<typeof updateModule>[2]) => {
    if (!db) return;
    await updateModule(db, m.id, p);
    // The course follows its modules: all done moves it to Completed, reopening one moves it back.
    if (p.status) {
      const allDone = modules.every((x) => (x.id === m.id ? p.status : x.status) === 'done');
      if (allDone && course.status !== 'completed') await setCourseStatus(db, course.id, 'completed');
      else if (!allDone && course.status === 'completed') await setCourseStatus(db, course.id, 'ongoing');
    }
    bump();
  };

  const changeStatus = () =>
    showAlert('Move course to', course.title, [
      ...COURSE_STATUS.filter((o) => o.value !== course.status).map((o) => ({
        text: o.label,
        onPress: async () => {
          if (!db) return;
          await setCourseStatus(db, course.id, o.value);
          bump();
        },
      })),
      { text: 'Cancel', style: 'cancel' as const },
    ]);

  const toggle = (id: string) =>
    setOpen((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const remove = () =>
    showAlert('Delete this course?', 'All modules and progress are deleted.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          if (!db) return;
          await deleteCourse(db, course.id);
          bump();
          navigation.goBack();
        },
      },
    ]);

  return (
    <Screen withNav={false}>
      <StackHeader
        title={course.title}
        subtitle={dates ?? `${modules.length} modules`}
        right={
          <IconButton accessibilityLabel="Delete course" onPress={remove}>
            <Ionicons name="trash-outline" size={18} color={ng.muted} />
          </IconButton>
        }
      />

      <Card tone="prayer" style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
        <ProgressRing size={84} value={progress}>
          <Text className="font-display-bold text-lg text-ng-ink">
            {doneModules}/{modules.length}
          </Text>
        </ProgressRing>
        <View className="flex-1 gap-1">
          <Text className="font-inter-semibold text-[15px] text-ng-ink">
            {doneModules}/{modules.length} modules done
          </Text>
          {all.length ? (
            <Muted className="text-xs">
              {ticked}/{all.length} items ticked
            </Muted>
          ) : null}
          {current && course.status !== 'completed' ? (
            <Text numberOfLines={2} className="font-inter text-xs text-ng-amber">
              Now: {current.title}
            </Text>
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Course is ${statusLabel(course.status)}. Change`}
            onPress={changeStatus}
            className="mt-1 flex-row items-center gap-1 self-start rounded-full border border-ng-line px-2.5 py-1 active:opacity-80"
          >
            <Text className="font-inter-medium text-xs text-ng-ink">{statusLabel(course.status)}</Text>
            <Ionicons name="chevron-down" size={12} color={ng.muted} />
          </Pressable>
        </View>
      </Card>

      <Segmented<Filter>
        options={FILTERS.map((f) => ({
          ...f,
          label: f.value === 'all' ? f.label : `${f.label} ${modules.filter((m) => m.status === f.value).length}`,
        }))}
        value={filter}
        onChange={setFilter}
      />

      {shown.length ? null : <Muted className="py-3 text-center">No modules here.</Muted>}

      {shown.map((m) => {
        const items = parseChecklist(m);
        const done = items.filter((c) => c.done).length;
        const s = STATUS[m.status];
        const expanded = open.has(m.id);
        const isCurrent = current?.id === m.id && course.status !== 'completed';
        const when = range(m.start_day, m.end_day);
        return (
          <Card key={m.id} style={isCurrent ? { borderColor: ng.amberLine } : undefined}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded }}
              onPress={() => toggle(m.id)}
              className="flex-row items-center gap-3"
            >
              <Ionicons name={expanded ? 'chevron-down' : 'chevron-forward'} size={16} color={ng.faint} />
              <View className="flex-1 gap-0.5">
                <Text className={`font-inter-semibold text-[15px] ${m.status === 'done' ? 'text-ng-muted' : 'text-ng-ink'}`}>{m.title}</Text>
                <Muted className="text-xs">
                  {[when, items.length ? `${done}/${items.length}` : null, isCurrent ? 'now' : null].filter(Boolean).join(' · ')}
                </Muted>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel={`Status ${s.label}, tap to change`} onPress={() => void patch(m, { status: NEXT[m.status] })} hitSlop={8}>
                <Tag label={s.label} color={s.color} bg={s.bg} />
              </Pressable>
            </Pressable>
            {items.length ? (
              <View className="h-1 overflow-hidden rounded-full bg-ng-line">
                <View className="h-full rounded-full bg-ng-emerald" style={{ width: `${(done / items.length) * 100}%` }} />
              </View>
            ) : null}
            {expanded ? (
              <View className="gap-2.5">
                {m.summary ? <Muted className="leading-5">{m.summary}</Muted> : null}
                {items.map((c, k) => (
                  <Pressable
                    key={k}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: c.done }}
                    onPress={() => {
                      const next = items.map((x, j) => (j === k ? { ...x, done: !x.done } : x));
                      const nDone = next.filter((x) => x.done).length;
                      void patch(m, {
                        checklist_json: JSON.stringify(next),
                        status: nDone === next.length ? 'done' : nDone > 0 ? 'doing' : 'todo',
                      });
                    }}
                    className="flex-row items-start gap-2.5"
                  >
                    <Ionicons name={c.done ? 'checkbox' : 'square-outline'} size={20} color={c.done ? ng.emerald : ng.faint} />
                    <Text className={`flex-1 font-inter text-sm leading-5 ${c.done ? 'text-ng-muted line-through' : 'text-ng-ink'}`}>{c.text}</Text>
                  </Pressable>
                ))}
                <NotesBox value={m.notes ?? ''} onSave={(t) => void patch(m, { notes: t || null })} />
              </View>
            ) : null}
          </Card>
        );
      })}
    </Screen>
  );
}

function NotesBox({ value, onSave }: { value: string; onSave: (t: string) => void }) {
  const [t, setT] = useState(value);
  useEffect(() => setT(value), [value]);
  return (
    <TextInput
      value={t}
      onChangeText={setT}
      onBlur={() => t !== value && onSave(t.trim())}
      placeholder="Notes"
      placeholderTextColor={ng.faint}
      multiline
      accessibilityLabel="Module notes"
      className="min-h-[48px] rounded-[14px] border border-ng-line bg-ng-bg px-3.5 py-2.5 font-inter text-[14px] text-ng-ink"
      style={{ textAlignVertical: 'top' }}
    />
  );
}
