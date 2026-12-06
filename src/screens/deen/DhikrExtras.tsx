import React, { useEffect, useState } from 'react';
import { Pressable, Text, Vibration, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Crypto from 'expo-crypto';
import { addDays, format } from 'date-fns';

import { Card, Eyebrow, Muted } from '../../components/ui';
import { useDatabase } from '../../context/DatabaseContext';
import { nameOfTheDay } from '../../data/asmaUlHusna';
import type { FardPrayerKey, FardPrayerLogRow } from '../../db/types';
import {
  getAfterSalah,
  getDhikr,
  getDhikrList,
  getSalawat,
  saveAfterSalah,
  saveDhikr,
  saveDhikrList,
  saveSalawat,
  type AfterSalahState,
  type SalawatState,
} from '../../services/deenLocal';
import { FARD_ORDER, formatTime, prayerWindowEnd, type PrayerDay } from '../../services/prayerTimes';
import { fonts, ng } from '../../theme/nightGarden';

type Days = { today: PrayerDay; tomorrow: PrayerDay } | null;

const TASBEEH = [
  { label: 'SubhanAllah', arabic: 'سُبْحَانَ اللَّهِ', target: 33 },
  { label: 'Alhamdulillah', arabic: 'الْحَمْدُ لِلَّهِ', target: 33 },
  { label: 'Allahu Akbar', arabic: 'اللَّهُ أَكْبَرُ', target: 34 },
];
/** A run started by hand rather than from a ticked prayer. */
const FREE = 'free';
/** A ticked prayer keeps offering its tasbeeh this long after the tick, even once its window has closed. */
const RECENT_MS = 60 * 60_000;

const isPrayed = (r?: FardPrayerLogRow) => r?.status === 'on_time' || r?.status === 'late';

/**
 * 33 SubhanAllah, 33 Alhamdulillah, 34 Allahu Akbar after a prayer. It appears on its own once a prayer is
 * ticked, moves to the next phrase at each target, and can also be started by hand.
 */
export function AfterSalahCard({
  todayLogs,
  days,
  now,
}: {
  todayLogs: Partial<Record<FardPrayerKey, FardPrayerLogRow>>;
  days: Days;
  now: number;
}) {
  const [s, setS] = useState<AfterSalahState | null>(null);
  const [finished, setFinished] = useState<string | null>(null);

  useEffect(() => {
    void getAfterSalah().then(setS);
  }, []);

  useEffect(() => {
    if (!finished) return;
    const id = setTimeout(() => setFinished(null), 3000);
    return () => clearTimeout(id);
  }, [finished]);

  if (!s) return null;

  const update = (next: AfterSalahState) => {
    setS(next);
    void saveAfterSalah(next);
  };

  // The latest ticked prayer that still wants its tasbeeh.
  // Only once the prayer's time has come, so an early tick doesn't offer it ahead of time.
  const pending = FARD_ORDER.filter(
    (p) => isPrayed(todayLogs[p.key]) && !s.done.includes(p.key) && (!days || days.today.times[p.key] <= now),
  )
    .sort((a, b) => todayLogs[b.key]!.updated_at - todayLogs[a.key]!.updated_at)
    .find(
      (p) => now - todayLogs[p.key]!.updated_at < RECENT_MS || (days ? prayerWindowEnd(p.key, days.today, days.tomorrow) > now : false),
    );

  const run = s.run ?? (pending ? { prayer: pending.key, step: 0, count: 0 } : null);
  const nameOf = (key: string) => FARD_ORDER.find((p) => p.key === key)?.name;

  if (!run) {
    return (
      <View className="flex-row items-center justify-between rounded-[18px] border border-ng-line bg-ng-card px-4 py-3">
        <View className="flex-1 gap-0.5">
          <Text className="font-inter-semibold text-[15px] text-ng-ink">
            {finished ? `Tasbeeh after ${nameOf(finished) ?? 'salah'} done` : 'After-salah tasbeeh'}
          </Text>
          <Muted className="text-xs">{finished ? 'May Allah accept it' : '33 · 33 · 34, shows up when you tick a prayer'}</Muted>
        </View>
        {finished ? (
          <Ionicons name="checkmark-circle" size={24} color={ng.emerald} />
        ) : (
          <Pressable
            accessibilityRole="button"
            onPress={() => update({ ...s, run: { prayer: FREE, step: 0, count: 0 } })}
            className="h-9 justify-center rounded-xl border border-ng-amber-line px-3.5 active:opacity-80"
          >
            <Text className="font-inter-semibold text-[13px] text-ng-amber">Start</Text>
          </Pressable>
        )}
      </View>
    );
  }

  const cur = TASBEEH[run.step]!;
  const end = (prayer: string) => update({ ...s, done: prayer === FREE ? s.done : [...s.done, prayer], run: null });

  const tap = () => {
    const count = run.count + 1;
    if (count < cur.target) return update({ ...s, run: { ...run, count } });
    Vibration.vibrate(run.step === 2 ? [0, 60, 80, 60] : 60);
    if (run.step < 2) return update({ ...s, run: { ...run, step: run.step + 1, count: 0 } });
    setFinished(run.prayer);
    end(run.prayer);
  };

  return (
    <Card tone="deen" accessibilityLabel="After-salah tasbeeh" style={{ gap: 12 }}>
      <View className="flex-row items-center justify-between">
        <Eyebrow className="text-[11px]">{run.prayer === FREE ? 'After salah' : `After ${nameOf(run.prayer)}`}</Eyebrow>
        <Pressable accessibilityRole="button" hitSlop={10} onPress={() => end(run.prayer)}>
          <Text className="font-inter-medium text-[13px] text-ng-muted">{run.prayer === FREE ? 'Close' : 'Skip'}</Text>
        </Pressable>
      </View>
      <View className="flex-row gap-2">
        {TASBEEH.map((t, i) => {
          const done = i < run.step;
          const on = i === run.step;
          return (
            <View
              key={t.label}
              className="flex-1 items-center gap-0.5 rounded-xl py-2"
              style={{ borderWidth: 1, borderColor: done ? ng.emerald : on ? ng.amber : ng.line }}
            >
              <Text numberOfLines={1} className="font-inter text-[11px] text-ng-muted">
                {t.label}
              </Text>
              <Text className={`font-inter-semibold text-sm ${done ? 'text-ng-emerald' : on ? 'text-ng-amber' : 'text-ng-faint'}`}>
                {done ? `${t.target} ✓` : on ? `${run.count}/${t.target}` : `0/${t.target}`}
              </Text>
            </View>
          );
        })}
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Count one ${cur.label}. ${run.count} of ${cur.target}`}
        onPress={tap}
        className="items-center gap-1 rounded-2xl py-5 active:opacity-90"
        style={{ backgroundColor: ng.amber }}
      >
        <Text accessibilityLanguage="ar" style={{ fontFamily: fonts.arabic, fontSize: 24, lineHeight: 38, color: ng.amberInk }}>
          {cur.arabic}
        </Text>
        <Text style={{ fontFamily: fonts.interSemibold, fontSize: 13, color: ng.amberInk }}>Tap · {cur.target - run.count} to go</Text>
      </Pressable>
    </Card>
  );
}

const SALAWAT_GOALS = [100, 300, 500, 1000];

/** Salawat on the Prophet ﷺ from Thursday Maghrib to Friday Maghrib, with a goal. Teased on Thursday before Maghrib. */
export function SalawatCard({ days, now }: { days: Days; now: number }) {
  const [s, setS] = useState<SalawatState | null>(null);
  const date = new Date(now);
  const dow = date.getDay();
  const maghrib = days?.today.times.maghrib ?? 0;
  const active = !!days && ((dow === 4 && now >= maghrib) || (dow === 5 && now < maghrib));
  const teaser = !!days && dow === 4 && now < maghrib;
  const friday = format(dow === 4 ? addDays(date, 1) : date, 'yyyy-MM-dd');

  useEffect(() => {
    if (active) void getSalawat(friday).then(setS);
  }, [active, friday]);

  if (teaser) {
    return (
      <View className="flex-row items-center gap-3 rounded-[18px] border border-ng-amber-line bg-ng-card px-4 py-3">
        <Ionicons name="moon-outline" size={18} color={ng.amber} />
        <View className="flex-1 gap-0.5">
          <Text className="font-inter-semibold text-[15px] text-ng-ink">Jumu'ah salawat</Text>
          <Muted className="text-xs">Opens tonight after Maghrib · {formatTime(maghrib)}</Muted>
        </View>
      </View>
    );
  }
  if (!active || !s) return null;

  const update = (next: SalawatState) => {
    setS(next);
    void saveSalawat(next);
  };
  const tap = () => {
    const count = s.count + 1;
    if (count === s.goal) Vibration.vibrate([0, 60, 80, 60]);
    else if (count % 100 === 0) Vibration.vibrate(40);
    update({ ...s, count });
  };
  const nextGoal = () => update({ ...s, goal: SALAWAT_GOALS[(SALAWAT_GOALS.indexOf(s.goal) + 1) % SALAWAT_GOALS.length]! });
  const reached = s.count >= s.goal;

  return (
    <Card tone="deen" accessibilityLabel="Jumu'ah salawat" style={{ gap: 10 }}>
      <View className="flex-row items-baseline justify-between">
        <Text className="font-inter-semibold text-[15px] text-ng-ink">Jumu'ah salawat</Text>
        <Pressable accessibilityRole="button" accessibilityHint="Changes the goal" hitSlop={8} onPress={nextGoal}>
          <Text className="font-inter-semibold text-[15px] text-ng-amber">
            {s.count} / {s.goal}
          </Text>
        </Pressable>
      </View>
      <View className="h-1.5 overflow-hidden rounded-full bg-ng-line">
        <View
          className="h-full rounded-full"
          style={{ width: `${Math.min(100, (s.count / s.goal) * 100)}%`, backgroundColor: reached ? ng.emerald : ng.amber }}
        />
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Send salawat. ${s.count} so far`}
        onPress={tap}
        className="items-center gap-0.5 rounded-2xl border border-ng-amber-line py-3.5 active:opacity-80"
      >
        <Text accessibilityLanguage="ar" className="font-arabic text-[22px] leading-9 text-ng-ink">
          اللَّهُمَّ صَلِّ عَلَىٰ مُحَمَّدٍ
        </Text>
        <Muted className="text-xs">
          {reached ? 'Goal reached, keep going if you like' : 'Tap for each salawat · until Maghrib Friday'}
        </Muted>
      </Pressable>
    </Card>
  );
}

/** One of the 99 Names each day, with its meaning; can be added to the dhikr list. */
export function NameOfDayCard({ now }: { now: number }) {
  const { revision, bump } = useDatabase();
  const n = nameOfTheDay(new Date(now));
  const [inList, setInList] = useState(false);

  useEffect(() => {
    void getDhikrList().then((list) => setInList(list.some((d) => d.label === n.name)));
  }, [revision, n.name]);

  const use = async () => {
    const list = await getDhikrList();
    let item = list.find((d) => d.label === n.name);
    if (!item) {
      item = { id: Crypto.randomUUID(), label: n.name, arabic: n.arabic, target: 33 };
      await saveDhikrList([...list, item]);
    }
    await saveDhikr({ ...(await getDhikr()), selected: item.id, count: 0 });
    setInList(true);
    bump();
  };

  return (
    <Card accessibilityLabel="Name of the day" style={{ alignItems: 'center', gap: 4, paddingVertical: 18 }}>
      <Eyebrow className="text-[11px]">Name of the day · {n.number} / 99</Eyebrow>
      <Text accessibilityLanguage="ar" className="mt-1 text-center font-arabic text-[30px] leading-[52px] text-ng-amber">
        {n.arabic}
      </Text>
      <Text className="font-inter-semibold text-base text-ng-ink">{n.name}</Text>
      <Muted className="text-center">{n.meaning}</Muted>
      <Pressable
        accessibilityRole="button"
        disabled={inList}
        onPress={() => void use()}
        className={`mt-2 h-9 justify-center rounded-xl px-3.5 ${inList ? '' : 'border border-ng-amber-line active:opacity-80'}`}
      >
        <Text className={`font-inter-semibold text-[13px] ${inList ? 'text-ng-muted' : 'text-ng-amber'}`}>
          {inList ? 'In your dhikr list ✓' : 'Use as dhikr · 33'}
        </Text>
      </Pressable>
    </Card>
  );
}
