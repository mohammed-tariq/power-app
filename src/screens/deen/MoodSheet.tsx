import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { Button, Chip, Eyebrow, Muted } from '../../components/ui';
import { MOODS, type MoodId } from '../../data/spiritualMoods';
import { setTodayMood } from '../../services/dailyVerse';
import { loadMoodContent, type MoodContentPayload } from '../../services/spiritualContent';
import { ng } from '../../theme/nightGarden';

/** Bottom sheet: pick a mood → a verse (Asad) + hadith for it. Also sets Today's verse mood. */
export function MoodSheet({
  mood,
  onChangeMood,
  onClose,
}: {
  mood: MoodId | null;
  onChangeMood: (m: MoodId) => void;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [content, setContent] = useState<MoodContentPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [shuffle, setShuffle] = useState(0);

  useEffect(() => {
    if (!mood) return;
    let cancelled = false;
    setLoading(true);
    void setTodayMood(mood);
    void loadMoodContent(mood)
      .then((c) => !cancelled && setContent(c))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [mood, shuffle]);

  return (
    <Modal visible={mood != null} animationType="slide" transparent onRequestClose={onClose}>
      <View className="flex-1 justify-end">
        <Pressable className="absolute inset-0 bg-black/60" onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" />
        <View
          className="max-h-[90%] gap-4 rounded-t-[28px] border-t border-ng-line bg-ng-card px-5 pt-4"
          style={{ paddingBottom: Math.max(insets.bottom, 16) + 8 }}
        >
          <View className="flex-row items-center justify-between">
            <Text accessibilityRole="header" className="font-display text-xl text-ng-ink">
              How are you feeling?
            </Text>
            <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button" accessibilityLabel="Close">
              <Ionicons name="close" size={24} color={ng.muted} />
            </Pressable>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2">
            {MOODS.map((m) => (
              <Chip key={m.id} label={m.label} tone="amber" selected={m.id === mood} onPress={() => onChangeMood(m.id)} />
            ))}
          </ScrollView>
          <ScrollView className="max-h-[520px]" contentContainerClassName="gap-3 pb-2">
            {loading || !content ? (
              <View className="items-center py-10">
                <ActivityIndicator color={ng.amber} />
              </View>
            ) : (
              <>
                <View className="gap-2 rounded-2xl border border-ng-amber-line bg-ng-bg p-4">
                  <Eyebrow>Qur&apos;an</Eyebrow>
                  <Text className="font-inter text-base leading-6 text-ng-ink">{content.ayah.text}</Text>
                  <Muted className="text-xs">
                    {content.ayah.ayahInSurah > 0 ? `${content.ayah.surah} ${content.ayah.ref}` : content.ayah.surah}
                  </Muted>
                </View>
                <View className="gap-2 rounded-2xl border border-ng-line bg-ng-bg p-4">
                  <Eyebrow className="text-ng-emerald">Hadith</Eyebrow>
                  <Text className="font-inter text-base leading-6 text-ng-ink">{content.hadith.text}</Text>
                  <Muted className="text-xs">{content.hadith.source}</Muted>
                </View>
                {content.usedFallback ? <Muted className="text-xs">Offline: showing saved text.</Muted> : null}
                <Button label="Show another" variant="outline" onPress={() => setShuffle((n) => n + 1)} />
              </>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
