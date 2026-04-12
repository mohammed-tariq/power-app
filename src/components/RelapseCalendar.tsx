import React, { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import {
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isSameMonth,
  isToday,
  startOfMonth,
  startOfWeek,
} from 'date-fns';

import type { HabitRelapseRow } from '../db/types';

const WEEK = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

function relapseDayMap(relapses: HabitRelapseRow[]): Map<string, number[]> {
  const m = new Map<string, number[]>();
  for (const r of relapses) {
    const key = format(new Date(r.relapsed_at), 'yyyy-MM-dd');
    if (!m.has(key)) m.set(key, []);
    m.get(key)!.push(r.relapsed_at);
  }
  for (const [, arr] of m) {
    arr.sort((a, b) => a - b);
  }
  return m;
}

function chunkWeeks(days: Date[]): Date[][] {
  const rows: Date[][] = [];
  for (let i = 0; i < days.length; i += 7) {
    rows.push(days.slice(i, i + 7));
  }
  return rows;
}

type Props = {
  relapses: HabitRelapseRow[];
  isDark: boolean;
};

/**
 * Month grid: amber highlight on relapse days; tap for exact times (including seconds).
 */
export function RelapseCalendar({ relapses, isDark }: Props) {
  const [cursor, setCursor] = useState(() => startOfMonth(new Date()));
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  const map = useMemo(() => relapseDayMap(relapses), [relapses]);

  const monthStart = startOfMonth(cursor);
  const monthEnd = endOfMonth(cursor);
  const gridStart = startOfWeek(monthStart, { weekStartsOn: 0 });
  const gridEnd = endOfWeek(monthEnd, { weekStartsOn: 0 });
  const flatDays = eachDayOfInterval({ start: gridStart, end: gridEnd });
  const weeks = chunkWeeks(flatDays);

  const monthLabel = format(cursor, 'MMMM yyyy');
  const selectedTimes = selectedKey ? map.get(selectedKey) ?? [] : [];

  const textMuted = isDark ? 'text-dink-muted' : 'text-ink-muted';
  const textMain = isDark ? 'text-dink' : 'text-ink';

  return (
    <View>
      <View className="mb-3 flex-row items-center justify-between">
        <Pressable
          onPress={() => setCursor((d) => addMonths(d, -1))}
          className="rounded-full bg-black/5 p-2 dark:bg-white/10"
          hitSlop={8}
        >
          <Text className={`text-lg font-bold ${textMain}`}>‹</Text>
        </Pressable>
        <Text className={`text-base font-bold ${textMain}`}>{monthLabel}</Text>
        <Pressable
          onPress={() => setCursor((d) => addMonths(d, 1))}
          className="rounded-full bg-black/5 p-2 dark:bg-white/10"
          hitSlop={8}
        >
          <Text className={`text-lg font-bold ${textMain}`}>›</Text>
        </Pressable>
      </View>

      <View className="mb-1 flex-row">
        {WEEK.map((w, i) => (
          <View key={`w-${i}`} className="flex-1">
            <Text className={`text-center text-[10px] font-bold ${textMuted}`}>{w}</Text>
          </View>
        ))}
      </View>

      {weeks.map((week, wi) => (
        <View key={wi} className="mb-1 flex-row">
          {week.map((day) => {
            const key = format(day, 'yyyy-MM-dd');
            const inMonth = isSameMonth(day, cursor);
            const count = map.get(key)?.length ?? 0;
            const has = count > 0;
            const today = isToday(day);
            const sel = selectedKey === key;

            let bg = '';
            if (inMonth) {
              if (sel) bg = isDark ? 'bg-accent/40' : 'bg-accent/25';
              else if (has) bg = isDark ? 'bg-amber-500/30' : 'bg-amber-100';
              else if (today) bg = isDark ? 'bg-white/10' : 'bg-accent-soft/60';
              else bg = isDark ? 'bg-dsurface-muted/60' : 'bg-surface-muted/90';
            }

            return (
              <Pressable
                key={key}
                onPress={() => {
                  if (!inMonth) return;
                  setSelectedKey((s) => (s === key ? null : key));
                }}
                disabled={!inMonth}
                className={`flex-1 items-center rounded-xl py-2 ${bg} ${!inMonth ? 'opacity-35' : ''}`}
              >
                <Text
                  className={`text-[14px] font-bold ${inMonth ? textMain : textMuted}`}
                  style={{ opacity: inMonth ? 1 : 0.5 }}
                >
                  {format(day, 'd')}
                </Text>
                {has && inMonth ? (
                  <View className="mt-0.5 min-h-[14px] justify-center">
                    {count > 1 ? (
                      <View className="rounded-full bg-amber-600 px-1.5 dark:bg-amber-500">
                        <Text className="text-[9px] font-bold text-white">{count}</Text>
                      </View>
                    ) : (
                      <View className="h-2 w-2 self-center rounded-full bg-amber-600 dark:bg-amber-400" />
                    )}
                  </View>
                ) : (
                  <View className="h-[14px]" />
                )}
              </Pressable>
            );
          })}
        </View>
      ))}

      {selectedKey && selectedTimes.length > 0 ? (
        <View
          className={`mt-3 rounded-2xl border px-3 py-3 ${
            isDark ? 'border-amber-500/35 bg-amber-500/12' : 'border-amber-200 bg-amber-50'
          }`}
        >
          <Text className={`text-[10px] font-bold uppercase tracking-wide ${textMuted}`}>
            Relapses on this day
          </Text>
          <Text className={`mt-1 text-base font-bold ${textMain}`}>
            {format(new Date(selectedKey + 'T12:00:00'), 'EEEE, MMMM d')}
          </Text>
          {selectedTimes.map((ts, idx) => (
            <View key={`${ts}-${idx}`} className="mt-2 flex-row items-center gap-2">
              <View className="h-2 w-2 rounded-full bg-amber-600 dark:bg-amber-400" />
              <Text className={`text-base font-semibold ${isDark ? 'text-amber-100' : 'text-amber-950'}`}>
                {format(new Date(ts), 'h:mm:ss a')}
              </Text>
            </View>
          ))}
        </View>
      ) : null}

      <Text className={`mt-3 text-center text-[11px] leading-4 ${textMuted}`}>
        Amber = relapse day · tap for date &amp; exact times · number = multiple that day
      </Text>
    </View>
  );
}
