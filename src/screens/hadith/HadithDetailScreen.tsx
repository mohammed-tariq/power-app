import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';

import { SimplePrompt } from '../../components/SimplePrompt';
import { Card, IconButton, Muted, Screen } from '../../components/ui';
import { useDatabase } from '../../context/DatabaseContext';
import { hadithKey } from '../../db/hadithRepos';
import { insertHabit } from '../../db/repos';
import type { RootStackParamList } from '../../navigation/RootNavigator';
import { loadHadith, sectionFor, type Hadith } from '../../services/hadith';
import { ng } from '../../theme/nightGarden';
import { hadithRef, shareHadith, useHadithBookmarks } from './HadithCard';
import { showToast } from '../../components/Dialog';

type Nav = NativeStackNavigationProp<RootStackParamList>;

/** One hadith in full, with "Live it": turn it into a daily habit whose niyyah is this hadith. */
export function HadithDetailScreen() {
  const navigation = useNavigation<Nav>();
  const { params } = useRoute<RouteProp<RootStackParamList, 'HadithDetail'>>();
  const { db, bump } = useDatabase();
  const bookmarks = useHadithBookmarks();
  const [h, setH] = useState<Hadith | null>(null);
  const [failed, setFailed] = useState(false);
  const [habitOpen, setHabitOpen] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);

  useEffect(() => {
    void loadHadith(db, params.collection, params.number).then((r) => {
      setH(r);
      setFailed(!r);
    });
  }, [db, params.collection, params.number]);

  const book = h ? sectionFor(h.collection, h.number) : null;
  const note = h ? bookmarks.notes.get(hadithKey(h.collection, h.number)) : null;
  const saved = h ? bookmarks.isSaved(h) : false;

  const addHabit = async (title: string) => {
    if (!db || !h || !title.trim()) return;
    // Drop the narrator chain ("Narrated X:") so the niyyah reads as the hadith's words.
    const words = h.text.replace(/^\(?\s*Narrated\s[^:]{1,120}:\s*/i, '').replace(/^["'\s]+/, '');
    const snippet = words.length > 110 ? `${words.slice(0, 107).trimEnd()}…` : words;
    await insertHabit(db, { title: title.trim(), description: `${snippet} (${hadithRef(h)})`, mode: 'streak' });
    bump();
    showToast(`"${title.trim()}" added to your Plan, with this hadith as its niyyah`);
  };

  return (
    <Screen withNav={false} contentClassName="gap-3.5">
      <View className="flex-row items-center gap-3">
        <IconButton accessibilityLabel="Back" onPress={() => navigation.goBack()}>
          <Ionicons name="chevron-back" size={20} color={ng.ink} />
        </IconButton>
        <View className="flex-1">
          <Text className="font-inter text-xs text-ng-amber">{h ? hadithRef(h) : ''}</Text>
          <Text numberOfLines={1} className="font-inter-semibold text-base text-ng-ink">
            {book?.title ?? 'Hadith'}
          </Text>
        </View>
      </View>

      {!h ? (
        <View className="items-center py-16">
          {failed ? <Muted>Couldn&apos;t load this hadith. Check your connection.</Muted> : <ActivityIndicator color={ng.amber} />}
        </View>
      ) : (
        <>
          <Card tone="deen" style={{ gap: 10 }}>
            {h.arabic ? (
              <Text accessibilityLanguage="ar" className="text-right font-arabic text-[22px] leading-10 text-ng-ink" style={{ writingDirection: 'rtl' }}>
                {h.arabic}
              </Text>
            ) : null}
            <Text className="font-inter text-[15px] leading-[23px] text-ng-ink">{h.text}</Text>
            <View className="flex-row flex-wrap gap-1.5">
              {h.grade ? <Pill text={h.grade} color={ng.emerald} bg={ng.emeraldSoft} /> : null}
              {book ? <Pill text={`Book ${book.number}: ${book.title}`} color={ng.amberMuted} bg={ng.raised} /> : null}
            </View>
          </Card>

          {note ? (
            <Card style={{ gap: 6, padding: 16 }}>
              <Text className="font-inter-semibold text-sm text-ng-ink">Your note</Text>
              <Text className="font-inter text-sm leading-5 text-[#C5D0CA]">{note}</Text>
            </Card>
          ) : null}

          <View className="gap-2.5 rounded-[20px] border border-ng-emerald-line bg-ng-emerald-soft px-4 py-3.5">
            <Text className="font-inter-semibold text-sm text-ng-emerald">Live it</Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => setHabitOpen(true)}
              className="h-[46px] justify-center rounded-xl bg-ng-emerald px-3.5"
            >
              <Text className="font-inter-semibold text-sm text-ng-bg">+ Make it a daily habit</Text>
            </Pressable>
            <Muted className="text-xs">The hadith becomes the habit&apos;s niyyah, shown when you need it.</Muted>
          </View>

          <View className="flex-row gap-2">
            <Bottom label={saved ? 'Saved' : 'Save'} active={saved} onPress={() => void bookmarks.toggleSave(h)} />
            <Bottom label={note ? 'Edit note' : 'Note'} onPress={() => setNoteOpen(true)} />
            <Bottom label="Share" onPress={() => shareHadith(h)} />
            {book ? (
              <Bottom
                label="Read book"
                onPress={() => navigation.navigate('HadithReader', { collection: h.collection, section: book.number, focus: h.number })}
              />
            ) : null}
          </View>
        </>
      )}

      <SimplePrompt
        visible={habitOpen}
        title="New daily habit"
        placeholder="e.g. 2 rakah duha"
        onCancel={() => setHabitOpen(false)}
        onSubmit={(v) => {
          setHabitOpen(false);
          void addHabit(v);
        }}
      />
      <SimplePrompt
        visible={noteOpen}
        title="Your note"
        placeholder="What does this mean for you?"
        initialValue={note ?? ''}
        onCancel={() => setNoteOpen(false)}
        onSubmit={(v) => {
          setNoteOpen(false);
          if (h) void bookmarks.saveNote(h, v);
        }}
      />
    </Screen>
  );
}

function Pill({ text, color, bg }: { text: string; color: string; bg: string }) {
  return (
    <Text numberOfLines={1} className="max-w-full rounded-[7px] px-2 py-1 font-inter-semibold text-[11px]" style={{ color, backgroundColor: bg }}>
      {text}
    </Text>
  );
}

function Bottom({ label, active, onPress }: { label: string; active?: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      className="h-12 flex-1 items-center justify-center rounded-xl border border-ng-line bg-ng-card active:opacity-80"
    >
      <Text className={`font-inter-semibold text-xs ${active ? 'text-ng-emerald' : 'text-ng-ink'}`}>{label}</Text>
    </Pressable>
  );
}
