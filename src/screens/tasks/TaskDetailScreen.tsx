import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RouteProp } from '@react-navigation/native';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { SketchPad, type SketchData } from '../../components/SketchPad';
import { useDatabase } from '../../context/DatabaseContext';
import { useTheme } from '../../context/ThemeContext';
import { deleteTask, getTask, setTaskCompleted, updateTask } from '../../db/repos';
import type { TaskPriority, TaskRecurrence, TaskRow } from '../../db/types';
import type { GoalsTasksStackParamList } from '../../navigation/RootNavigator';
import { formatTaskDueLine, isTaskDoneToday, isTaskOverdue } from '../../utils/taskExpiry';
import { showAlert } from '../../components/Dialog';
import { ng } from '../../theme/nightGarden';
import { describeRepeat, parseRepeat } from '../../utils/taskRepeat';

type Route = RouteProp<GoalsTasksStackParamList, 'TaskDetail'>;
type Nav = NativeStackNavigationProp<GoalsTasksStackParamList>;

const PRIORITIES: { id: TaskPriority; label: string; color: string }[] = [
  { id: 'low', label: 'Low', color: '#5D6B64' },
  { id: 'med', label: 'Medium', color: ng.emerald },
  { id: 'high', label: 'High', color: ng.amber },
];

export function TaskDetailScreen() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<Nav>();
  const route = useRoute<Route>();
  const { taskId } = route.params;
  const { db, revision, bump } = useDatabase();
  const { isDark } = useTheme();

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState<string | null>(null);
  const [recurrence, setRecurrence] = useState<TaskRecurrence>('daily');
  const [imageUri, setImageUri] = useState<string | null>(null);
  const [sketch, setSketch] = useState<SketchData | null>(null);
  const [dueLine, setDueLine] = useState<string | null>(null);
  const [overdue, setOverdue] = useState(false);
  const [row, setRow] = useState<TaskRow | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [missing, setMissing] = useState(false);

  const load = useCallback(async () => {
    if (!db) return;
    const row = await getTask(db, taskId);
    setRow(row);
    if (row) {
      setMissing(false);
      setTitle(row.title);
      setDescription(row.description);
      setRecurrence(row.recurrence as TaskRecurrence);
      setImageUri(row.image_uri);
      if (row.sketch_json) {
        try {
          setSketch(JSON.parse(row.sketch_json) as SketchData);
        } catch {
          setSketch(null);
        }
      } else {
        setSketch(null);
      }
      setDueLine(formatTaskDueLine(row));
      setOverdue(row.due_at != null && isTaskOverdue(row.due_at));
    } else {
      setMissing(true);
    }
    setLoaded(true);
  }, [db, taskId]);

  useEffect(() => {
    void load();
  }, [load, revision]);

  const openEdit = () => {
    navigation.navigate('TaskEdit', { taskId });
  };

  const done = row ? isTaskDoneToday(row) : false;

  const toggleDone = async () => {
    if (!db || !row) return;
    await setTaskCompleted(db, row.id, !done);
    bump();
  };

  const setPriority = async (p: TaskPriority) => {
    if (!db || !row) return;
    await updateTask(db, row.id, { priority: p });
    bump();
  };

  const confirmDelete = () => {
    showAlert('Delete task?', title, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          if (!db) return;
          await deleteTask(db, taskId);
          bump();
          navigation.goBack();
        },
      },
    ]);
  };

  const ink = isDark ? '#ECF2EE' : '#ECF2EE';
  const muted = isDark ? '#9AA8A1' : '#6F7D76';

  return (
    <View className={`flex-1 ${isDark ? 'bg-dsurface' : 'bg-surface'}`} style={{ paddingTop: insets.top }}>
      <View className="flex-row items-center justify-between border-b border-ink-faint/15 px-4 py-3 dark:border-dink-muted/20">
        <Pressable onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel="Back" hitSlop={6} className="h-11 w-11 items-center justify-center rounded-[14px] border border-ng-line bg-ng-card">
          <Ionicons name="chevron-back" size={20} color="#ECF2EE" />
        </Pressable>
        <Text className="text-lg font-semibold text-ink dark:text-dink">Task</Text>
        {loaded && !missing ? (
          <Pressable onPress={openEdit} hitSlop={12} className="flex-row items-center gap-1">
            <Text className="text-base font-semibold text-accent-dark dark:text-accent">Edit</Text>
            <Ionicons name="create-outline" size={18} color={isDark ? '#3DD68C' : '#3DD68C'} />
          </Pressable>
        ) : (
          <View className="w-[72px]" />
        )}
      </View>

      <ScrollView
        className="flex-1 px-5"
        contentContainerStyle={{ paddingBottom: insets.bottom + 32 }}
      >
        {!loaded ? (
          <Text className="mt-8 text-center text-ink-muted dark:text-dink-muted">Loading…</Text>
        ) : missing ? (
          <Text className="mt-8 text-center text-ink-muted dark:text-dink-muted">This task was deleted or is unavailable.</Text>
        ) : (
          <>
            <Text style={{ color: ink }} className="mt-5 text-2xl font-semibold leading-8">
              {title || 'Untitled'}
            </Text>

            <View className="mt-4 flex-row flex-wrap gap-2">
              <View className="rounded-full bg-accent/12 px-3 py-1.5 dark:bg-accent/25">
                <Text className="text-xs font-semibold text-accent-dark dark:text-accent">
                  {describeRepeat(parseRepeat(recurrence, new Date())) ?? 'Once'}
                </Text>
              </View>
              {dueLine ? (
                <View className="rounded-full border border-ink-faint/20 px-3 py-1.5 dark:border-dink-muted/30">
                  <Text className="text-xs font-medium text-ink-muted dark:text-dink-muted">{dueLine}</Text>
                </View>
              ) : null}
              {overdue ? (
                <View className="rounded-full bg-danger-soft px-3 py-1.5">
                  <Text className="text-xs font-semibold text-danger">Past due</Text>
                </View>
              ) : null}
            </View>

            <Text className="mb-2 mt-6 text-xs font-semibold uppercase text-ink-muted">Priority</Text>
            <View className="flex-row gap-2">
              {PRIORITIES.map((p) => {
                const on = row?.priority === p.id;
                return (
                  <Pressable
                    key={p.id}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    onPress={() => void setPriority(p.id)}
                    className="h-10 flex-1 items-center justify-center rounded-xl"
                    style={on ? { backgroundColor: p.color } : { borderWidth: 1, borderColor: ng.line, backgroundColor: ng.bg }}
                  >
                    <Text className="font-inter-semibold text-[13px]" style={{ color: on ? ng.bg : ng.ink }}>
                      {p.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {description ? (
              <View className="mt-6">
                <Text className="mb-2 text-xs font-semibold uppercase text-ink-muted dark:text-dink-muted">
                  Description
                </Text>
                <Text style={{ color: ink }} className="text-base leading-6">
                  {description}
                </Text>
              </View>
            ) : null}

            {imageUri ? (
              <View className="mt-6">
                <Text className="mb-2 text-xs font-semibold uppercase text-ink-muted dark:text-dink-muted">
                  Image
                </Text>
                <Image source={{ uri: imageUri }} style={{ width: '100%', height: 200, borderRadius: 16 }} contentFit="cover" />
              </View>
            ) : null}

            {sketch?.strokes?.length ? (
              <View className="mt-6">
                <Text className="mb-2 text-xs font-semibold uppercase text-ink-muted dark:text-dink-muted">
                  Sketch
                </Text>
                <SketchPad initial={sketch} onChange={() => {}} readOnly />
              </View>
            ) : null}
          </>
        )}
      </ScrollView>

      {loaded && !missing ? (
        <View className="flex-row gap-2 border-t border-ng-nav-line px-5 pt-3" style={{ paddingBottom: Math.max(insets.bottom, 12) + 4 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Delete task"
            onPress={confirmDelete}
            className="h-12 w-12 items-center justify-center rounded-[14px] border border-ng-line"
          >
            <Ionicons name="trash-outline" size={20} color={ng.danger} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => void toggleDone()}
            className={`h-12 flex-1 flex-row items-center justify-center gap-2 rounded-[14px] ${done ? 'border border-ng-line' : 'bg-ng-emerald'}`}
          >
            <Ionicons name={done ? 'arrow-undo-outline' : 'checkmark'} size={18} color={done ? ng.ink : ng.bg} />
            <Text className="font-inter-semibold text-[15px]" style={{ color: done ? ng.ink : ng.bg }}>
              {done ? 'Mark not done' : 'Mark done'}
            </Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}
