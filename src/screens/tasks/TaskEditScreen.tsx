import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { addDays, format, startOfDay } from 'date-fns';
import { useNavigation, useRoute } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import * as ImagePicker from 'expo-image-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { SketchPad, type SketchData } from '../../components/SketchPad';
import { useDatabase } from '../../context/DatabaseContext';
import {
  getTask,
  insertTask,
  updateTask,
} from '../../db/repos';
import type { TaskExpiryKind, TaskRecurrence } from '../../db/types';
import { computeDueAt, EXPIRY_KIND_LABEL } from '../../utils/taskExpiry';
import type { GoalsTasksStackParamList } from '../../navigation/RootNavigator';

type Route = RouteProp<GoalsTasksStackParamList, 'TaskEdit'>;

const recurrences: { key: TaskRecurrence; label: string }[] = [
  { key: 'daily', label: 'Daily' },
  { key: 'weekly', label: 'Weekly' },
  { key: 'weekend', label: 'Weekend' },
  { key: 'monthly', label: 'Monthly' },
  { key: 'none', label: 'One-off' },
];

const expiryOptions: { key: TaskExpiryKind; label: string }[] = [
  { key: null, label: 'No deadline' },
  { key: 'today', label: EXPIRY_KIND_LABEL.today },
  { key: 'tomorrow', label: EXPIRY_KIND_LABEL.tomorrow },
  { key: 'before_weekend', label: EXPIRY_KIND_LABEL.before_weekend },
  { key: 'weekend', label: EXPIRY_KIND_LABEL.weekend },
  { key: 'custom', label: EXPIRY_KIND_LABEL.custom },
];

async function persistImage(uri: string, taskId: string): Promise<string> {
  const base = FileSystem.documentDirectory;
  if (!base) return uri;
  const dir = `${base}task-images`;
  const info = await FileSystem.getInfoAsync(dir);
  if (!info.exists) {
    await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
  }
  const dest = `${dir}/${taskId}.jpg`;
  await FileSystem.copyAsync({ from: uri, to: dest });
  return dest;
}

export function TaskEditScreen() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const route = useRoute<Route>();
  const { db, bump } = useDatabase();
  const taskId = route.params?.taskId;

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [recurrence, setRecurrence] = useState<TaskRecurrence>('daily');
  const [expiryKind, setExpiryKind] = useState<TaskExpiryKind>(null);
  const [customDate, setCustomDate] = useState(() => startOfDay(addDays(new Date(), 1)));
  const [showAndroidDate, setShowAndroidDate] = useState(false);
  const [imageUri, setImageUri] = useState<string | null>(null);
  const [sketch, setSketch] = useState<SketchData | null>(null);

  const load = useCallback(async () => {
    if (!db || !taskId) return;
    const row = await getTask(db, taskId);
    if (row) {
      setTitle(row.title);
      setDescription(row.description ?? '');
      setRecurrence(row.recurrence as TaskRecurrence);
      setExpiryKind(row.expiry_kind ?? null);
      if (row.expiry_kind === 'custom' && row.due_at != null) {
        setCustomDate(startOfDay(new Date(row.due_at)));
      }
      setImageUri(row.image_uri);
      if (row.sketch_json) {
        try {
          setSketch(JSON.parse(row.sketch_json) as SketchData);
        } catch {
          setSketch(null);
        }
      }
    }
  }, [db, taskId]);

  useEffect(() => {
    void load();
  }, [load]);

  const pickImage = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permission', 'Photo access is needed to attach images.');
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.7,
    });
    if (!res.canceled && res.assets[0]) {
      setImageUri(res.assets[0].uri);
    }
  };

  const save = async () => {
    if (!db || !title.trim()) {
      Alert.alert('Missing title', 'Please enter a task title.');
      return;
    }
    const sketchJson = sketch?.strokes?.length ? JSON.stringify(sketch) : null;
    const dueAt = computeDueAt(
      expiryKind,
      expiryKind === 'custom' ? customDate.getTime() : null,
    );

    if (taskId) {
      let finalImage = imageUri;
      if (imageUri?.startsWith('file') && !imageUri.includes('task-images')) {
        finalImage = await persistImage(imageUri, taskId);
      }
      await updateTask(db, taskId, {
        title: title.trim(),
        description: description.trim() || null,
        recurrence,
        image_uri: finalImage,
        sketch_json: sketchJson,
        expiry_kind: expiryKind,
        due_at: dueAt,
      });
    } else {
      const row = await insertTask(db, {
        title: title.trim(),
        description: description.trim() || null,
        recurrence,
        sketch_json: sketchJson,
        expiry_kind: expiryKind,
        due_at: dueAt,
      });
      let finalImage = imageUri;
      if (imageUri?.startsWith('file')) {
        finalImage = await persistImage(imageUri, row.id);
        await updateTask(db, row.id, { image_uri: finalImage });
      }
    }
    bump();
    navigation.goBack();
  };

  return (
    <View className="flex-1 bg-surface" style={{ paddingTop: insets.top }}>
      <View className="flex-row items-center justify-between border-b border-ink-faint/15 px-4 py-3">
        <Pressable onPress={() => navigation.goBack()} hitSlop={12}>
          <Text className="text-base text-accent-dark">Cancel</Text>
        </Pressable>
        <Text className="text-lg font-semibold text-ink">
          {taskId ? 'Edit task' : 'New task'}
        </Text>
        <Pressable onPress={save} hitSlop={12}>
          <Text className="text-base font-semibold text-accent-dark">Save</Text>
        </Pressable>
      </View>

      <ScrollView
        className="flex-1 px-5"
        contentContainerStyle={{ paddingBottom: insets.bottom + 32 }}
        keyboardShouldPersistTaps="handled"
      >
        <Text className="mb-2 mt-4 text-xs font-semibold uppercase text-ink-muted">Title</Text>
        <TextInput
          value={title}
          onChangeText={setTitle}
          placeholder="What needs doing?"
          placeholderTextColor="#A39E97"
          className="rounded-2xl border border-ink-faint/25 bg-white px-4 py-3 text-base text-ink"
        />

        <Text className="mb-2 mt-5 text-xs font-semibold uppercase text-ink-muted">
          Recurrence
        </Text>
        <View className="flex-row flex-wrap gap-2">
          {recurrences.map((r) => (
            <Pressable
              key={r.key}
              onPress={() => setRecurrence(r.key)}
              className={`rounded-full px-4 py-2 ${
                recurrence === r.key ? 'bg-accent' : 'bg-white border border-ink-faint/25'
              }`}
            >
              <Text
                className={`text-sm font-medium ${
                  recurrence === r.key ? 'text-white' : 'text-ink-muted'
                }`}
              >
                {r.label}
              </Text>
            </Pressable>
          ))}
        </View>

        <Text className="mb-2 mt-5 text-xs font-semibold uppercase text-ink-muted">
          Due by
        </Text>
        <Text className="mb-2 text-[13px] leading-5 text-ink-muted">
          Before weekend = by Friday. Weekend = by end of Sunday. Custom picks a calendar day.
        </Text>
        <View className="flex-row flex-wrap gap-2">
          {expiryOptions.map((o) => (
            <Pressable
              key={o.key === null ? 'none' : o.key}
              onPress={() => {
                setExpiryKind(o.key);
                if (o.key === 'custom' && Platform.OS === 'android') {
                  setShowAndroidDate(true);
                }
              }}
              className={`rounded-full px-4 py-2 ${
                expiryKind === o.key ? 'bg-accent' : 'bg-white border border-ink-faint/25'
              }`}
            >
              <Text
                className={`text-sm font-medium ${
                  expiryKind === o.key ? 'text-white' : 'text-ink-muted'
                }`}
              >
                {o.label}
              </Text>
            </Pressable>
          ))}
        </View>

        {expiryKind === 'custom' ? (
          <View className="mt-3">
            <Text className="mb-2 text-xs font-semibold uppercase text-ink-muted">
              Custom date
            </Text>
            <Text className="mb-2 text-sm text-ink">
              {format(customDate, 'EEEE, MMM d, yyyy')}
            </Text>
            {Platform.OS === 'android' ? (
              <>
                <Pressable
                  onPress={() => setShowAndroidDate(true)}
                  className="self-start rounded-full border border-ink-faint/25 bg-white px-4 py-2"
                >
                  <Text className="text-sm font-medium text-accent-dark">Change date</Text>
                </Pressable>
                {showAndroidDate ? (
                  <DateTimePicker
                    value={customDate}
                    mode="date"
                    display="default"
                    onChange={(event, date) => {
                      setShowAndroidDate(false);
                      if (event.type === 'dismissed') return;
                      if (date) setCustomDate(startOfDay(date));
                    }}
                  />
                ) : null}
              </>
            ) : (
              <DateTimePicker
                value={customDate}
                mode="date"
                display="spinner"
                onChange={(_, date) => {
                  if (date) setCustomDate(startOfDay(date));
                }}
              />
            )}
          </View>
        ) : null}

        <Text className="mb-2 mt-5 text-xs font-semibold uppercase text-ink-muted">
          Description
        </Text>
        <TextInput
          value={description}
          onChangeText={setDescription}
          placeholder="Notes, links, context…"
          placeholderTextColor="#A39E97"
          multiline
          className="min-h-[100px] rounded-2xl border border-ink-faint/25 bg-white px-4 py-3 text-base text-ink"
          textAlignVertical="top"
        />

        <Text className="mb-2 mt-6 text-xs font-semibold uppercase text-ink-muted">
          Image
        </Text>
        <Pressable
          onPress={pickImage}
          className="items-center justify-center overflow-hidden rounded-2xl border border-dashed border-ink-faint/40 bg-surface-muted py-8"
        >
          {imageUri ? (
            <Image
              source={{ uri: imageUri }}
              style={{ width: '100%', height: 192 }}
              contentFit="cover"
            />
          ) : (
            <View className="items-center">
              <Ionicons name="image-outline" size={32} color="#6B6560" />
              <Text className="mt-2 text-sm text-ink-muted">Tap to attach</Text>
            </View>
          )}
        </Pressable>

        <Text className="mb-2 mt-6 text-xs font-semibold uppercase text-ink-muted">
          Sketch
        </Text>
        <SketchPad
          initial={sketch}
          onChange={(d) => setSketch(d.strokes.length ? d : null)}
        />
      </ScrollView>
    </View>
  );
}
