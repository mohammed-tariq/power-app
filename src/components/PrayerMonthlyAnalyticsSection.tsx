import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { addMonths, format, getDaysInMonth, parseISO, subMonths } from 'date-fns';
import { Ionicons } from '@expo/vector-icons';

import { useDatabaseConnection } from '../context/DatabaseContext';
import { useTheme } from '../context/ThemeContext';
import {
  getFardMonthlyDaysWithLogs,
  getFardMonthlyStats,
  getTahajjudMonthlyCompletion,
  type FardMonthlyStatRow,
} from '../db/prayerRepos';
import type { FardPrayerKey } from '../db/types';

const PRAYER_LABEL: Record<FardPrayerKey, string> = {
  fajr: 'Fajr',
  dhuhr: 'Dhuhr',
  asr: 'Asr',
  maghrib: 'Maghrib',
  isha: 'Isha',
};

type Props = {
  focusTick: number;
};

export function PrayerMonthlyAnalyticsSection({ focusTick }: Props) {
  const { db, ready } = useDatabaseConnection();
  const { isDark } = useTheme();

  const [monthKey, setMonthKey] = useState(() => format(new Date(), 'yyyy-MM'));
  const [rows, setRows] = useState<FardMonthlyStatRow[] | null>(null);
  const [daysWithLogs, setDaysWithLogs] = useState(0);
  const [tahajjud, setTahajjud] = useState<{ completed: number; total: number } | null>(null);
  const [loading, setLoading] = useState(true);

  const card = `${isDark ? 'border-dink-muted/30 bg-dsurface-card' : 'border-ink-faint/15 bg-white'} rounded-3xl border p-5 shadow-sm`;
  const muted = isDark ? 'text-dink-muted' : 'text-ink-muted';
  const main = isDark ? 'text-dink' : 'text-ink';
  const accentLabel = isDark ? 'text-accent-soft' : 'text-accent';

  const load = useCallback(async () => {
    if (!db || !ready) return;
    setLoading(true);
    try {
      const [stats, days, tj] = await Promise.all([
        getFardMonthlyStats(db, monthKey),
        getFardMonthlyDaysWithLogs(db, monthKey),
        getTahajjudMonthlyCompletion(db, monthKey),
      ]);
      setRows(stats);
      setDaysWithLogs(days);
      setTahajjud(tj);
    } finally {
      setLoading(false);
    }
  }, [db, ready, monthKey]);

  useEffect(() => {
    setRows(null);
    setTahajjud(null);
  }, [monthKey]);

  useEffect(() => {
    void load();
  }, [load, focusTick]);

  const monthLabel = format(parseISO(`${monthKey}-01T12:00:00`), 'MMMM yyyy');
  const daysInMonth = getDaysInMonth(parseISO(`${monthKey}-01T12:00:00`));

  const goPrev = () => setMonthKey((k) => format(subMonths(parseISO(`${k}-01T12:00:00`), 1), 'yyyy-MM'));
  const goNext = () => setMonthKey((k) => format(addMonths(parseISO(`${k}-01T12:00:00`), 1), 'yyyy-MM'));

  return (
    <View className={card}>
      <Text className={`text-xs font-semibold uppercase tracking-wider ${accentLabel}`}>
        Prayer analytics
      </Text>
      <Text className={`mt-1 text-sm ${muted}`}>Fard salah by month — on time, late, and missed.</Text>

      <View className="mt-4 flex-row items-center justify-between">
        <Pressable
          onPress={goPrev}
          accessibilityRole="button"
          accessibilityLabel="Previous month"
          hitSlop={12}
          className="rounded-xl p-2 active:opacity-70"
        >
          <Ionicons name="chevron-back" size={22} color={isDark ? '#A39E97' : '#6B6560'} />
        </Pressable>
        <Text className={`text-base font-semibold ${main}`}>{monthLabel}</Text>
        <Pressable
          onPress={goNext}
          accessibilityRole="button"
          accessibilityLabel="Next month"
          hitSlop={12}
          className="rounded-xl p-2 active:opacity-70"
        >
          <Ionicons name="chevron-forward" size={22} color={isDark ? '#A39E97' : '#6B6560'} />
        </Pressable>
      </View>

      {loading && !rows ? (
        <View className="mt-6 items-center py-4">
          <ActivityIndicator color="#2D6A4F" />
        </View>
      ) : rows ? (
        <>
          <Text className={`mt-3 text-sm ${muted}`}>
            Logged on {daysWithLogs} of {daysInMonth} days this month.
          </Text>

          <View className="mt-4 overflow-hidden rounded-2xl border border-ink-faint/15 dark:border-dink-muted/25">
            <View
              className={`flex-row border-b border-ink-faint/15 py-2.5 pl-3 pr-2 dark:border-dink-muted/25 ${
                isDark ? 'bg-dsurface-muted' : 'bg-surface-muted'
              }`}
            >
              <Text className={`w-[26%] text-xs font-semibold ${muted}`}>Salah</Text>
              <Text className={`w-[18%] text-center text-xs font-semibold ${muted}`}>On time</Text>
              <Text className={`w-[18%] text-center text-xs font-semibold ${muted}`}>Late</Text>
              <Text className={`w-[18%] text-center text-xs font-semibold ${muted}`}>Missed</Text>
              <Text className={`w-[20%] text-right text-xs font-semibold ${muted}`}>Total</Text>
            </View>
            {rows.map((r) => {
              const total = r.on_time + r.late + r.missed;
              return (
                <View
                  key={r.prayer}
                  className="flex-row border-b border-ink-faint/10 py-2.5 pl-3 pr-2 last:border-b-0 dark:border-dink-muted/15"
                >
                  <Text className={`w-[26%] text-sm font-medium ${main}`}>{PRAYER_LABEL[r.prayer]}</Text>
                  <Text className={`w-[18%] text-center text-sm ${main}`}>{r.on_time}</Text>
                  <Text className={`w-[18%] text-center text-sm ${main}`}>{r.late}</Text>
                  <Text className={`w-[18%] text-center text-sm ${main}`}>{r.missed}</Text>
                  <Text className={`w-[20%] text-right text-sm ${muted}`}>{total}</Text>
                </View>
              );
            })}
          </View>

          {tahajjud && tahajjud.total > 0 ? (
            <Text className={`mt-4 text-sm ${muted}`}>
              Tahajjud slots: {tahajjud.completed} / {tahajjud.total} completed this month.
            </Text>
          ) : (
            <Text className={`mt-4 text-sm ${muted}`}>
              Tahajjud: set a monthly target in Daily prayers above to track slots here.
            </Text>
          )}
        </>
      ) : null}
    </View>
  );
}
