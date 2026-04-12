import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
} from 'react-native';
import type { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { DailyPrayerSection } from '../../components/DailyPrayerSection';
import { PrayerMonthlyAnalyticsSection } from '../../components/PrayerMonthlyAnalyticsSection';
import { SpiritualDailyRoutinesSection } from '../../components/SpiritualDailyRoutinesSection';
import { useDatabaseConnection } from '../../context/DatabaseContext';
import { useTheme } from '../../context/ThemeContext';
import type { MoodId } from '../../data/spiritualMoods';
import { MOODS } from '../../data/spiritualMoods';
import type { MainTabParamList } from '../../navigation/RootNavigator';
import {
  loadDailyHadith,
  loadMoodContent,
  type DailyHadithPayload,
  type MoodContentPayload,
} from '../../services/spiritualContent';

type Props = BottomTabScreenProps<MainTabParamList, 'Spiritual'>;

/**
 * Spiritual: mood check-in (modal), daily hadith, then salah & habits.
 * Uses `navigation` from screen props (not `useNavigation`) to avoid context issues with RN 19 / new arch.
 */
export function SpiritualScreen({ navigation }: Props) {
  const insets = useSafeAreaInsets();
  const { db, ready } = useDatabaseConnection();
  const { isDark } = useTheme();

  const [dailyHadith, setDailyHadith] = useState<DailyHadithPayload | null>(null);
  const [dailyLoading, setDailyLoading] = useState(true);

  const [moodModalVisible, setMoodModalVisible] = useState(false);
  const [modalMood, setModalMood] = useState<MoodId | null>(null);
  const [modalContent, setModalContent] = useState<MoodContentPayload | null>(null);
  const [modalLoading, setModalLoading] = useState(false);

  const [refreshing, setRefreshing] = useState(false);
  /** Bumped when this tab gains focus so DailyPrayerSection can reload (useFocusEffect was unstable with RN new-arch / context). */
  const [prayerFocusTick, setPrayerFocusTick] = useState(0);

  useEffect(() => {
    const sub = navigation.addListener('focus', () => {
      setPrayerFocusTick((n) => n + 1);
    });
    return sub;
  }, [navigation]);

  const card = `${isDark ? 'border-dink-muted/30 bg-dsurface-card' : 'border-ink-faint/15 bg-white'} rounded-3xl border p-5 shadow-sm`;
  const muted = isDark ? 'text-dink-muted' : 'text-ink-muted';
  const main = isDark ? 'text-dink' : 'text-ink';
  const accentLabel = isDark ? 'text-accent-soft' : 'text-accent';

  const loadDaily = useCallback(async () => {
    if (!db) return;
    setDailyLoading(true);
    try {
      setDailyHadith(await loadDailyHadith(db, false));
    } finally {
      setDailyLoading(false);
    }
  }, [db]);

  useEffect(() => {
    if (ready && db) void loadDaily();
  }, [ready, db, loadDaily]);

  const openMoodModal = () => {
    setModalMood(null);
    setModalContent(null);
    setMoodModalVisible(true);
  };

  const closeMoodModal = () => {
    setMoodModalVisible(false);
    setModalMood(null);
    setModalContent(null);
    setModalLoading(false);
  };

  const runMoodLoad = async (mood: MoodId) => {
    setModalMood(mood);
    setModalLoading(true);
    setModalContent(null);
    try {
      setModalContent(await loadMoodContent(mood));
    } finally {
      setModalLoading(false);
    }
  };

  const onShuffle = () => {
    if (modalMood) void runMoodLoad(modalMood);
  };

  const onRefresh = async () => {
    if (!db) return;
    setRefreshing(true);
    try {
      setDailyHadith(await loadDailyHadith(db, true));
      if (modalMood && moodModalVisible) {
        setModalContent(await loadMoodContent(modalMood));
      }
    } finally {
      setRefreshing(false);
      setPrayerFocusTick((n) => n + 1);
    }
  };

  return (
    <>
      <ScrollView
        className={`flex-1 px-5 ${isDark ? 'bg-dsurface' : 'bg-surface'}`}
        style={{ paddingTop: insets.top + 12 }}
        contentContainerStyle={{ paddingBottom: insets.bottom + 32 }}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#2D6A4F" />
        }
      >
        <View className="flex-row items-center justify-between pb-4">
          <View className="min-w-0 flex-1 pr-2">
            <Text className={`text-xs font-semibold uppercase tracking-wider ${accentLabel}`}>
              Spiritual
            </Text>
            <Text className={`mt-1 text-2xl font-semibold ${main}`}>Reflection</Text>
            <Text className={`mt-1 text-sm ${muted}`}>
              Mood, today&apos;s hadith, salah, and daily habits.
            </Text>
          </View>
          <View className="h-12 w-12 items-center justify-center rounded-2xl bg-accent/15">
            <Ionicons name="sparkles-outline" size={26} color="#2D6A4F" />
          </View>
        </View>

        <View className="gap-5">
          <Pressable
            onPress={openMoodModal}
            className={`${card} active:opacity-90`}
          >
            <View className="flex-row items-start justify-between gap-3">
              <View className="min-w-0 flex-1">
                <Text className={`text-xs font-semibold uppercase tracking-wider ${accentLabel}`}>
                  How are you feeling?
                </Text>
                <Text className={`mt-2 text-base font-medium leading-6 ${main}`}>
                  Tap to open — choose a mood for a Qur&apos;an verse &amp; hadith
                </Text>
                <Text className={`mt-2 text-sm leading-5 ${muted}`}>
                  Each time picks different verses from a pool for that mood.
                </Text>
              </View>
              <View className="mt-1 rounded-full bg-accent/15 p-2">
                <Ionicons name="chevron-forward" size={22} color="#2D6A4F" />
              </View>
            </View>
          </Pressable>

          <View className={card}>
            <Text className={`text-xs font-semibold uppercase tracking-wider ${accentLabel}`}>
              Daily hadith
            </Text>
            {dailyLoading && !dailyHadith ? (
              <View className="mt-6 items-center py-4">
                <ActivityIndicator color="#2D6A4F" />
              </View>
            ) : (
              <>
                <Text className={`mt-3 text-lg leading-7 ${main}`}>
                  {dailyHadith?.text ?? '…'}
                </Text>
                <Text className={`mt-3 text-sm ${muted}`}>— {dailyHadith?.source ?? ''}</Text>
              </>
            )}
          </View>

          <DailyPrayerSection focusTick={prayerFocusTick} />

          <PrayerMonthlyAnalyticsSection focusTick={prayerFocusTick} />

          <SpiritualDailyRoutinesSection focusTick={prayerFocusTick} />
        </View>
      </ScrollView>

      <Modal
        visible={moodModalVisible}
        animationType="slide"
        transparent
        onRequestClose={closeMoodModal}
      >
        <View className="flex-1 justify-end">
          <Pressable
            className="absolute inset-0 bg-black/50"
            onPress={closeMoodModal}
            accessibilityRole="button"
            accessibilityLabel="Close"
          />
          <View
            className={`max-h-[92%] rounded-t-3xl border-t border-ink-faint/15 px-5 pt-4 ${
              isDark ? 'bg-dsurface-card' : 'bg-white'
            }`}
            style={{ paddingBottom: Math.max(insets.bottom, 16) }}
          >
            <View className="mb-3 flex-row items-center justify-between">
              <Text className={`text-lg font-semibold ${main}`}>How are you feeling?</Text>
              <Pressable onPress={closeMoodModal} hitSlop={12} className="p-1">
                <Ionicons name="close" size={26} color={isDark ? '#A39E97' : '#6B6560'} />
              </Pressable>
            </View>

            <Text className={`mb-3 text-sm ${muted}`}>Choose a mood — content is randomized each time.</Text>

            <View className="mb-4 flex-row flex-wrap gap-2">
              {MOODS.map((m) => {
                const on = modalMood === m.id;
                return (
                  <Pressable
                    key={m.id}
                    onPress={() => void runMoodLoad(m.id)}
                    className={`rounded-full px-4 py-2.5 ${
                      on
                        ? 'bg-accent'
                        : isDark
                          ? 'border border-dink-muted/40 bg-dsurface-muted'
                          : 'border border-ink-faint/25 bg-surface-muted'
                    }`}
                  >
                    <Text className={`text-sm font-medium ${on ? 'text-white' : muted}`}>
                      {m.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <ScrollView
              className="max-h-[520px]"
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator
            >
              {modalLoading ? (
                <View className="items-center py-10">
                  <ActivityIndicator color="#2D6A4F" />
                  <Text className={`mt-3 ${muted}`}>Loading verse &amp; hadith…</Text>
                </View>
              ) : modalContent ? (
                <View className="gap-4 pb-2">
                  <View
                    className={`rounded-2xl border p-4 ${
                      isDark ? 'border-accent/30 bg-dsurface' : 'border-accent-soft bg-emerald-50/60'
                    }`}
                  >
                    <Text
                      className={`text-xs font-semibold uppercase tracking-wider ${isDark ? 'text-accent-soft' : 'text-accent-dark'}`}
                    >
                      Qur&apos;an (Muhammad Asad)
                    </Text>
                    <Text className={`mt-2 text-base leading-7 ${main}`}>{modalContent.ayah.text}</Text>
                    <Text className={`mt-3 text-sm ${muted}`}>
                      {modalContent.ayah.ayahInSurah > 0
                        ? `${modalContent.ayah.surah} · Ayah ${modalContent.ayah.ayahInSurah}`
                        : modalContent.ayah.surah}
                    </Text>
                    {modalContent.usedFallback ? (
                      <Text className={`mt-2 text-xs ${muted}`}>
                        Some text used backup because the network response was incomplete.
                      </Text>
                    ) : null}
                  </View>

                  <View
                    className={`rounded-2xl border p-4 ${isDark ? 'border-dink-muted/30 bg-dsurface' : 'border-ink-faint/20 bg-surface-muted'}`}
                  >
                    <Text className={`text-xs font-semibold uppercase tracking-wider ${accentLabel}`}>
                      Hadith
                    </Text>
                    <Text className={`mt-2 text-base leading-7 ${main}`}>{modalContent.hadith.text}</Text>
                    <Text className={`mt-3 text-sm ${muted}`}>— {modalContent.hadith.source}</Text>
                  </View>

                  <Pressable
                    onPress={onShuffle}
                    disabled={modalLoading || !modalMood}
                    className="mb-2 flex-row items-center justify-center rounded-2xl border border-accent/40 bg-accent/10 py-3 active:opacity-80 dark:bg-accent/20"
                  >
                    <Ionicons name="shuffle-outline" size={20} color="#2D6A4F" />
                    <Text className="ml-2 text-sm font-semibold text-accent-dark dark:text-accent-soft">
                      Show different verse &amp; hadith
                    </Text>
                  </Pressable>
                </View>
              ) : (
                <Text className={`py-6 text-center text-sm ${muted}`}>
                  Select a mood above to load content.
                </Text>
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </>
  );
}
