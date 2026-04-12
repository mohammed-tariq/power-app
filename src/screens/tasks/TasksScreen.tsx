import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import DraggableFlatList, { ScaleDecorator } from 'react-native-draggable-flatlist';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { useDatabase } from '../../context/DatabaseContext';
import { useTheme } from '../../context/ThemeContext';
import { deleteTask, getTasks, reorderTasks } from '../../db/repos';
import type { TaskRow } from '../../db/types';
import { formatTaskDueLine, isTaskOverdue } from '../../utils/taskExpiry';
import type { GoalsTasksStackParamList } from '../../navigation/RootNavigator';

type Nav = NativeStackNavigationProp<GoalsTasksStackParamList>;

const recurrenceLabel: Record<string, string> = {
  daily: 'Daily',
  weekly: 'Weekly',
  weekend: 'Weekend',
  monthly: 'Monthly',
  none: 'Once',
};

function TaskRowCard({
  item,
  isDark,
  onOpen,
  onDelete,
  drag,
  isActive,
}: {
  item: TaskRow;
  isDark: boolean;
  onOpen: () => void;
  onDelete: () => void;
  drag: () => void;
  isActive: boolean;
}) {
  const dueLine = formatTaskDueLine(item);
  const overdue = item.due_at != null && isTaskOverdue(item.due_at);

  const shadow = useMemo(
    () => ({
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 3 },
      shadowOpacity: isDark ? 0.35 : 0.07,
      shadowRadius: 10,
      elevation: isActive ? 6 : 3,
      opacity: isActive ? 0.96 : 1,
    }),
    [isDark, isActive],
  );

  return (
    <View
      className="mb-3 overflow-hidden rounded-2xl border border-ink-faint/14 bg-white dark:border-dink-muted/22 dark:bg-dsurface-card"
      style={shadow}
    >
      <View className="flex-row">
        <View
          className="w-[3px] self-stretch"
          style={{ backgroundColor: overdue ? '#C1121F' : isDark ? '#52B788' : '#2D6A4F' }}
        />
        <View className="min-w-0 flex-1 flex-row items-stretch py-1 pl-1 pr-2">
          <Pressable
            onLongPress={drag}
            disabled={isActive}
            className="justify-center px-1.5 opacity-50 active:opacity-100"
            hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
          >
            <Ionicons name="reorder-three" size={26} color={isDark ? '#6B6560' : '#A39E97'} />
          </Pressable>
          <Pressable
            onPress={onOpen}
            disabled={isActive}
            className="min-w-0 flex-1 justify-center py-3 pr-1"
          >
            <Text className="text-base font-semibold leading-snug text-ink dark:text-dink" numberOfLines={2}>
              {item.title}
            </Text>
            <View className="mt-2 flex-row flex-wrap items-center gap-2">
              <View className="rounded-full bg-accent/10 px-2.5 py-1 dark:bg-accent/18">
                <Text className="text-[11px] font-semibold uppercase tracking-wide text-accent-dark dark:text-accent-soft">
                  {recurrenceLabel[item.recurrence] ?? item.recurrence}
                </Text>
              </View>
              {dueLine ? (
                <View className="flex-row items-center gap-1 rounded-full bg-ink-faint/8 px-2.5 py-1 dark:bg-white/8">
                  <Ionicons name="calendar-outline" size={12} color={isDark ? '#A39E97' : '#6B6560'} />
                  <Text
                    className={`text-[11px] font-medium ${overdue ? 'text-danger' : 'text-ink-muted dark:text-dink-muted'}`}
                  >
                    {dueLine}
                  </Text>
                </View>
              ) : null}
              {overdue ? (
                <View className="rounded-full bg-danger/12 px-2 py-0.5">
                  <Text className="text-[10px] font-bold uppercase tracking-wide text-danger">Overdue</Text>
                </View>
              ) : null}
            </View>
          </Pressable>
          <View className="justify-center px-0.5">
            <Pressable
              onPress={onDelete}
              className="h-10 w-10 items-center justify-center rounded-xl bg-ink-faint/8 active:opacity-80 dark:bg-white/6"
              hitSlop={8}
            >
              <Ionicons name="trash-outline" size={20} color="#C1121F" />
            </Pressable>
          </View>
        </View>
      </View>
    </View>
  );
}

export function TasksScreen({ embedded = false }: { embedded?: boolean }) {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<Nav>();
  const { db, ready, revision, bump } = useDatabase();
  const { isDark } = useTheme();
  const [tasks, setTasks] = useState<TaskRow[]>([]);

  const refresh = useCallback(async () => {
    if (!db) return;
    const rows = await getTasks(db);
    setTasks(rows);
  }, [db]);

  useEffect(() => {
    if (ready && db) void refresh();
  }, [ready, db, revision, refresh]);

  const onDragEnd = async ({ data }: { data: TaskRow[] }) => {
    setTasks(data);
    if (!db) return;
    await reorderTasks(
      db,
      data.map((t) => t.id),
    );
    bump();
  };

  return (
    <View
      className="flex-1 bg-surface dark:bg-dsurface"
      style={{ paddingTop: embedded ? 0 : insets.top + 8 }}
    >
      {embedded ? (
        <View className="flex-row items-center justify-between px-5 pb-2">
          <Text className="flex-1 pr-3 text-xs leading-5 text-ink-muted dark:text-dink-muted">
            Long-press the grip to reorder · tap a task to open
          </Text>
          <Pressable
            onPress={() => navigation.navigate('TaskEdit', {})}
            className="h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-accent shadow-lg shadow-black/30 active:opacity-90"
            style={{ elevation: 4 }}
          >
            <Ionicons name="add" size={26} color="#fff" />
          </Pressable>
        </View>
      ) : (
        <View className="flex-row items-center justify-between px-5 pb-3">
          <View>
            <Text className="text-2xl font-semibold text-ink dark:text-dink">Tasks</Text>
            <Text className="mt-0.5 text-sm text-ink-muted dark:text-dink-muted">Drag to reorder · tap to open</Text>
          </View>
          <Pressable
            onPress={() => navigation.navigate('TaskEdit', {})}
            className="h-11 w-11 items-center justify-center rounded-2xl bg-accent shadow-lg shadow-black/30 active:opacity-90"
            style={{ elevation: 4 }}
          >
            <Ionicons name="add" size={26} color="#fff" />
          </Pressable>
        </View>
      )}

      <DraggableFlatList
        data={tasks}
        keyExtractor={(item) => item.id}
        onDragEnd={onDragEnd}
        containerStyle={{ flex: 1, paddingHorizontal: 20 }}
        contentContainerStyle={{ paddingBottom: insets.bottom + 80, paddingTop: 4 }}
        ListEmptyComponent={
          <View className="items-center rounded-2xl border border-dashed border-ink-faint/25 bg-white/60 px-6 py-10 dark:border-dink-muted/30 dark:bg-dsurface-card/60">
            <View className="h-14 w-14 items-center justify-center rounded-2xl bg-accent/12 dark:bg-accent/20">
              <Ionicons name="checkbox-outline" size={32} color={isDark ? '#52B788' : '#1B4332'} />
            </View>
            <Text className="mt-4 text-center text-base font-semibold text-ink dark:text-dink">No tasks yet</Text>
            <Text className="mt-1 text-center text-sm text-ink-muted dark:text-dink-muted">
              Tap + to add your first task
            </Text>
          </View>
        }
        renderItem={({ item, drag, isActive }) => {
          return (
            <ScaleDecorator>
              <TaskRowCard
                item={item}
                isDark={isDark}
                isActive={isActive}
                drag={drag}
                onOpen={() => navigation.navigate('TaskDetail', { taskId: item.id })}
                onDelete={async () => {
                  if (!db) return;
                  await deleteTask(db, item.id);
                  bump();
                }}
              />
            </ScaleDecorator>
          );
        }}
      />
    </View>
  );
}
