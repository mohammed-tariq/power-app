import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, Share, Text, View } from 'react-native';

import { SimplePrompt } from '../../components/SimplePrompt';
import { useDatabase } from '../../context/DatabaseContext';
import {
  deleteHadithBookmark,
  getHadithBookmarks,
  hadithKey,
  saveHadithBookmark,
  setHadithNote,
} from '../../db/hadithRepos';
import { collectionName, isSahihGrade, type Hadith } from '../../services/hadith';
import { ng } from '../../theme/nightGarden';

export type ReadMode = 'both' | 'translation';

/** Saved keys + notes, refreshed on DB revision. */
export function useHadithBookmarks() {
  const { db, revision, bump } = useDatabase();
  const [notes, setNotes] = useState<Map<string, string | null>>(new Map());

  useEffect(() => {
    if (!db) return;
    void getHadithBookmarks(db).then((rows) => setNotes(new Map(rows.map((r) => [r.key, r.note]))));
  }, [db, revision]);

  const toggleSave = useCallback(
    async (h: Hadith) => {
      if (!db) return;
      const key = hadithKey(h.collection, h.number);
      if (notes.has(key)) await deleteHadithBookmark(db, key);
      else await saveHadithBookmark(db, { collection: h.collection, number: h.number, text_en: h.text, text_ar: h.arabic, grade: h.grade });
      bump();
    },
    [db, notes, bump],
  );

  const saveNote = useCallback(
    async (h: Hadith, note: string) => {
      if (!db) return;
      const key = hadithKey(h.collection, h.number);
      if (!notes.has(key)) {
        await saveHadithBookmark(db, { collection: h.collection, number: h.number, text_en: h.text, text_ar: h.arabic, grade: h.grade, note });
      } else {
        await setHadithNote(db, key, note.trim() || null);
      }
      bump();
    },
    [db, notes, bump],
  );

  return { notes, isSaved: (h: Hadith) => notes.has(hadithKey(h.collection, h.number)), toggleSave, saveNote };
}

export const hadithRef = (h: Pick<Hadith, 'collection' | 'number'>) => `${collectionName(h.collection)} ${h.number}`;

export function shareHadith(h: Hadith) {
  void Share.share({ message: `${h.text}\n\n— ${hadithRef(h)}` });
}

export function GradeTag({ grade }: { grade: string | null }) {
  if (!grade) return null;
  const sahih = isSahihGrade(grade);
  return (
    <Text numberOfLines={1} className="max-w-[160px] font-inter-semibold text-xs" style={{ color: sahih ? ng.emerald : ng.amber }}>
      {grade}
    </Text>
  );
}

/** Reader / search card: label, grade, Arabic, translation, note, actions. */
export function HadithCard({
  hadith,
  label,
  mode = 'both',
  textScale = 1,
  highlight = false,
  bookmarks,
  onOpen,
}: {
  hadith: Hadith;
  label?: string;
  mode?: ReadMode;
  textScale?: number;
  highlight?: boolean;
  bookmarks: ReturnType<typeof useHadithBookmarks>;
  onOpen?: () => void;
}) {
  const [noteOpen, setNoteOpen] = useState(false);
  const key = hadithKey(hadith.collection, hadith.number);
  const note = bookmarks.notes.get(key);
  const saved = bookmarks.isSaved(hadith);

  return (
    <View
      className="gap-2.5 rounded-[20px] p-4"
      style={
        highlight
          ? { backgroundColor: '#1A170D', borderWidth: 1.5, borderColor: ng.amber }
          : { backgroundColor: ng.card, borderWidth: 1, borderColor: ng.line }
      }
    >
      <View className="flex-row items-center justify-between">
        <Text className="font-inter-semibold text-xs text-ng-amber">{label ?? `Hadith ${hadith.number}`}</Text>
        <GradeTag grade={hadith.grade} />
      </View>
      {mode === 'both' && hadith.arabic ? (
        <Text
          accessibilityLanguage="ar"
          className="text-right font-arabic text-ng-ink"
          style={{ fontSize: 20 * textScale, lineHeight: 38 * textScale, writingDirection: 'rtl' }}
        >
          {hadith.arabic}
        </Text>
      ) : null}
      <Pressable disabled={!onOpen} onPress={onOpen} accessibilityRole={onOpen ? 'button' : undefined}>
        <Text className="font-inter text-ng-ink" style={{ fontSize: 15 * textScale, lineHeight: 23 * textScale }}>
          {hadith.text}
        </Text>
      </Pressable>
      {note ? (
        <View className="rounded-xl bg-ng-bg px-3 py-2.5">
          <Text className="font-inter text-[13px] text-[#C5D0CA]">
            <Text className="text-ng-muted">Your note: </Text>
            {note}
          </Text>
        </View>
      ) : null}
      <View className="flex-row gap-1">
        <Action label={saved ? 'Saved' : 'Save'} active={saved} onPress={() => void bookmarks.toggleSave(hadith)} />
        <Action label={note ? 'Edit note' : 'Note'} onPress={() => setNoteOpen(true)} />
        <Action label="Share" onPress={() => shareHadith(hadith)} />
        {onOpen ? <Action label="Open" onPress={onOpen} /> : null}
      </View>
      <SimplePrompt
        visible={noteOpen}
        title="Your note"
        placeholder="What does this mean for you?"
        initialValue={note ?? ''}
        onCancel={() => setNoteOpen(false)}
        onSubmit={(v) => {
          setNoteOpen(false);
          void bookmarks.saveNote(hadith, v);
        }}
      />
    </View>
  );
}

function Action({ label, active, onPress }: { label: string; active?: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} hitSlop={6} className="h-9 justify-center px-2">
      <Text className={`font-inter-medium text-xs ${active ? 'text-ng-emerald' : 'text-ng-muted'}`}>{label}</Text>
    </Pressable>
  );
}
