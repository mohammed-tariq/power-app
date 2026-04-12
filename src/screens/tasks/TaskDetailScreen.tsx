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
import { getTask } from '../../db/repos';
import type { TaskRecurrence } from '../../db/types';
import type { GoalsTasksStackParamList } from '../../navigation/RootNavigator';
import { formatTaskDueLine, isTaskOverdue } from '../../utils/taskExpiry';

type Route = RouteProp<GoalsTasksStackParamList, 'TaskDetail'>;
type Nav = NativeStackNavigationProp<GoalsTasksStackParamList>;

const recurrenceLabel: Record<string, string> = {
  daily: 'Daily',
  weekly: 'Weekly',
  weekend: 'Weekend',
  monthly: 'Monthly',
  none: 'Once',
};

export function TaskDetailScreen() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<Nav>();
  const route = useRoute<Route>();
  const { taskId } = route.params;
  const { db, revision } = useDatabase();
  const { isDark } = useTheme();

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState<string | null>(null);
  const [recurrence, setRecurrence] = useState<TaskRecurrence>('daily');
  const [imageUri, setImageUri] = useState<string | null>(null);
  const [sketch, setSketch] = useState<SketchData | null>(null);
  const [dueLine, setDueLine] = useState<string | null>(null);
  const [overdue, setOverdue] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [missing, setMissing] = useState(false);

  const load = useCallback(async () => {
    if (!db) return;
    const row = await getTask(db, taskId);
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

  const ink = isDark ? '#F3F2EE' : '#1C1B19';
  const muted = isDark ? '#A39E97' : '#6B6560';

  return (
    <View className={`flex-1 ${isDark ? 'bg-dsurface' : 'bg-surface'}`} style={{ paddingTop: insets.top }}>
      <View className="flex-row items-center justify-between border-b border-ink-faint/15 px-4 py-3 dark:border-dink-muted/20">
        <Pressable onPress={() => navigation.goBack()} hitSlop={12} className="flex-row items-center gap-1">
          <Ionicons name="chevron-back" size={22} color={isDark ? '#F3F2EE' : '#1B4332'} />
          <Text className="text-base text-accent-dark dark:text-accent-soft">Back</Text>
        </Pressable>
        <Text className="text-lg font-semibold text-ink dark:text-dink">Task</Text>
        {loaded && !missing ? (
          <Pressable onPress={openEdit} hitSlop={12} className="flex-row items-center gap-1">
            <Text className="text-base font-semibold text-accent-dark dark:text-accent-soft">Edit</Text>
            <Ionicons name="create-outline" size={18} color={isDark ? '#52B788' : '#1B4332'} />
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
                <Text className="text-xs font-semibold text-accent-dark dark:text-accent-soft">
                  {recurrenceLabel[recurrence] ?? recurrence}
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
    </View>
  );
}
