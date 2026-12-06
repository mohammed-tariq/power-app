import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import Svg, { Circle } from 'react-native-svg';

import { Card, Chip, Eyebrow, IconButton, Muted, Screen, ScreenTitle } from '../../components/ui';
import { useDatabase } from '../../context/DatabaseContext';
import { MOOD_REF_POOLS, MOODS, type MoodId } from '../../data/spiritualMoods';
import type { RootStackParamList } from '../../navigation/RootNavigator';
import { COLLECTIONS, loadHadith, type CollectionId, type Hadith } from '../../services/hadith';
import { getReadingProgress, type ReadingPosition } from '../../services/hadithProgress';
import { loadDailyHadith } from '../../services/spiritualContent';
import { fonts, ng } from '../../theme/nightGarden';
import { hadithRef, useHadithBookmarks } from './HadithCard';

type Nav = NativeStackNavigationProp<RootStackParamList>;

/** Moods offered on this screen (subset that reads well as "for when you feel…"). */
const HADITH_MOODS: MoodId[] = ['tired', 'angry', 'anxious', 'grateful', 'sad', 'stressed', 'lonely', 'guilty'];
const GRID: CollectionId[] = ['bukhari', 'muslim', 'abudawud', 'tirmidhi'];
const NAWAWI_TOTAL = 42;

const pick = <T,>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)]!;

/** v2 Hadith home: featured hadith (daily / by mood / next), Nawawi progress, collections. */
export function HadithScreen() {
  const navigation = useNavigation<Nav>();
  const { db, ready } = useDatabase();
  const bookmarks = useHadithBookmarks();

  const [featured, setFeatured] = useState<{ label: string; hadith: Hadith } | null>(null);
  const [loading, setLoading] = useState(false);
  const [mood, setMood] = useState<MoodId | null>(null);
  const [progress, setProgress] = useState<Partial<Record<CollectionId, ReadingPosition>>>({});

  const show = useCallback(
    async (label: string, collection: CollectionId, number: number) => {
      setLoading(true);
      try {
        const h = await loadHadith(db, collection, number);
        if (h) setFeatured({ label, hadith: h });
      } finally {
        setLoading(false);
      }
    },
    [db],
  );

  useEffect(() => {
    if (!ready || !db) return;
    void loadDailyHadith(db).then((d) => show('Hadith of the day', 'bukhari', d.hadithNumber));
  }, [ready, db, show]);

  useFocusEffect(
    useCallback(() => {
      void getReadingProgress().then(setProgress);
    }, []),
  );

  const pickMood = (m: MoodId) => {
    setMood(m);
    const ref = pick(MOOD_REF_POOLS[m]);
    const label = MOODS.find((x) => x.id === m)?.label.toLowerCase() ?? m;
    void show(`For when you feel ${label}`, ref.hadith.edition.replace('eng-', '') as CollectionId, ref.hadith.num);
  };

  const next = () => {
    if (mood) return pickMood(mood);
    void show('Another from Bukhari', 'bukhari', Math.floor(Math.random() * 7500) + 1);
  };

  const h = featured?.hadith;
  const saved = h ? bookmarks.isSaved(h) : false;
  const nawawiRead = progress.nawawi?.number ?? 0;
  const circ = 2 * Math.PI * 23;

  return (
    <Screen withNav={false} contentClassName="gap-3.5">
      <View className="flex-row items-center justify-between">
        <View className="flex-row items-center gap-3">
          <IconButton accessibilityLabel="Back" onPress={() => navigation.goBack()}>
            <Ionicons name="chevron-back" size={20} color={ng.ink} />
          </IconButton>
          <View className="gap-0.5">
            <ScreenTitle>Hadith</ScreenTitle>
            <Text className="font-inter text-[13px] text-ng-amber">{COLLECTIONS.length} collections · offline once read</Text>
          </View>
        </View>
        <IconButton accessibilityLabel="Search hadith" onPress={() => navigation.navigate('HadithSearch')}>
          <Ionicons name="search" size={20} color={ng.ink} />
        </IconButton>
      </View>

      <Card tone="deen" style={{ gap: 12 }}>
        {!h ? (
          <View className="items-center py-10">
            <ActivityIndicator color={ng.amber} />
          </View>
        ) : (
          <>
            <View className="flex-row items-center justify-between">
              <Eyebrow className="flex-1">{featured.label}</Eyebrow>
              {h.grade ? (
                <Text className="rounded-[7px] bg-ng-emerald-soft px-2 py-1 font-inter-semibold text-[11px] text-ng-emerald">{h.grade}</Text>
              ) : null}
            </View>
            {h.arabic ? (
              <Text
                accessibilityLanguage="ar"
                numberOfLines={6}
                className="text-right font-arabic text-2xl leading-[42px] text-ng-ink"
                style={{ writingDirection: 'rtl' }}
              >
                {h.arabic}
              </Text>
            ) : null}
            <Text numberOfLines={10} className="font-inter text-base leading-6 text-ng-ink">
              {h.text}
            </Text>
            <Text className="font-inter text-xs" style={{ color: ng.amberMuted }}>
              {hadithRef(h)}
            </Text>
            <View className="flex-row gap-2">
              <Pressable
                accessibilityRole="button"
                onPress={() => void bookmarks.toggleSave(h)}
                className="h-[38px] justify-center rounded-xl px-3"
                style={saved ? { backgroundColor: ng.emeraldSoft, borderWidth: 1, borderColor: ng.emeraldLine } : { borderWidth: 1, borderColor: ng.amberLine }}
              >
                <Text className={`font-inter-semibold text-[13px] ${saved ? 'text-ng-emerald' : 'text-ng-amber-soft'}`}>{saved ? 'Saved' : 'Save'}</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => navigation.navigate('HadithDetail', { collection: h.collection, number: h.number })}
                className="h-[38px] justify-center rounded-xl border border-ng-amber-line px-3"
              >
                <Text className="font-inter-semibold text-[13px] text-ng-amber-soft">Live it</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={next}
                disabled={loading}
                className="ml-auto h-[38px] justify-center rounded-xl bg-ng-amber px-3"
              >
                <Text className="font-inter-semibold text-[13px] text-ng-amber-ink">{loading ? '…' : 'Next'}</Text>
              </Pressable>
            </View>
          </>
        )}
      </Card>

      <View className="gap-2">
        <Muted>How are you feeling?</Muted>
        <View className="flex-row flex-wrap gap-2">
          {HADITH_MOODS.map((m) => (
            <Chip key={m} tone="amber" label={MOODS.find((x) => x.id === m)!.label} selected={mood === m} onPress={() => pickMood(m)} />
          ))}
        </View>
      </View>

      <View className="flex-row items-center gap-3.5 rounded-[20px] border border-ng-line bg-ng-card px-4 py-3.5">
        <View style={{ width: 56, height: 56 }}>
          <Svg width={56} height={56} viewBox="0 0 56 56">
            <Circle cx={28} cy={28} r={23} fill="none" stroke={ng.line} strokeWidth={6} />
            {nawawiRead > 0 ? (
            <Circle
              cx={28}
              cy={28}
              r={23}
              fill="none"
              stroke={ng.amber}
              strokeWidth={6}
              strokeLinecap="round"
              strokeDasharray={`${(circ * nawawiRead) / NAWAWI_TOTAL} ${circ}`}
              transform="rotate(-90 28 28)"
            />
            ) : null}
          </Svg>
          <Text className="absolute inset-0 text-center" style={{ fontFamily: fonts.displayBold, fontSize: 13, color: ng.ink, lineHeight: 56 }}>
            {nawawiRead}/{NAWAWI_TOTAL}
          </Text>
        </View>
        <View className="flex-1 gap-0.5">
          <Text className="font-inter-semibold text-[15px] text-ng-ink">40 Hadith of Nawawi</Text>
          <Muted className="text-xs">Read one a day</Muted>
        </View>
        <Pressable
          accessibilityRole="button"
          onPress={() => navigation.navigate('HadithReader', { collection: 'nawawi', section: 1, focus: Math.min(NAWAWI_TOTAL, nawawiRead + 1) })}
          className="h-[38px] justify-center rounded-xl bg-ng-line px-3"
        >
          <Text className="font-inter-semibold text-[13px] text-ng-ink">{nawawiRead ? 'Continue' : 'Start'}</Text>
        </Pressable>
      </View>

      <Text className="font-inter-semibold text-xs uppercase tracking-[0.7px] text-ng-muted">Collections</Text>
      <View className="flex-row flex-wrap" style={{ gap: 10 }}>
        {GRID.map((c) => {
          const p = progress[c];
          return (
            <Pressable
              key={c}
              accessibilityRole="button"
              onPress={() => navigation.navigate('HadithBooks', { collection: c })}
              className="gap-0.5 rounded-2xl border border-ng-line bg-ng-card p-3 active:opacity-80"
              style={{ width: '48.5%' }}
            >
              <Text className="font-inter-semibold text-sm text-ng-ink">{COLLECTIONS.find((x) => x.id === c)!.name}</Text>
              <Muted className="text-xs">{p ? `Reading book ${p.section}` : 'Start reading'}</Muted>
            </Pressable>
          );
        })}
        <Pressable
          accessibilityRole="button"
          onPress={() => navigation.navigate('HadithBooks', {})}
          className="gap-0.5 rounded-2xl border border-ng-line bg-ng-card p-3 active:opacity-80"
          style={{ width: '48.5%' }}
        >
          <Text className="font-inter-semibold text-sm text-ng-ink">More collections</Text>
          <Muted className="text-xs">Nasa&apos;i, Ibn Majah, Malik, Qudsi</Muted>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={() => navigation.navigate('HadithSaved')}
          className="gap-0.5 rounded-2xl border border-ng-line bg-ng-card p-3 active:opacity-80"
          style={{ width: '48.5%' }}
        >
          <Text className="font-inter-semibold text-sm text-ng-ink">Saved</Text>
          <Text className="font-inter text-xs text-ng-amber">{bookmarks.notes.size} hadith</Text>
        </Pressable>
      </View>
    </Screen>
  );
}
