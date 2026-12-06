import React from 'react';
import { Pressable, Text, View } from 'react-native';

import { ng } from '../theme/nightGarden';
import { describeRepeat, formatRepeat, parseRepeat, repeatOfKind, type RepeatKind } from '../utils/taskRepeat';

const KINDS: { kind: RepeatKind; label: string }[] = [
  { kind: 'none', label: 'Never' },
  { kind: 'daily', label: 'Daily' },
  { kind: 'weekdays', label: 'Weekdays' },
  { kind: 'weekend', label: 'Weekends' },
  { kind: 'weekly', label: 'Weekly' },
  { kind: 'monthly', label: 'Monthly' },
  { kind: 'yearly', label: 'Yearly' },
];
/** Monday-first; values are JS weekdays (0 = Sunday). */
const WEEK = [
  { day: 1, label: 'M' },
  { day: 2, label: 'T' },
  { day: 3, label: 'W' },
  { day: 4, label: 'T' },
  { day: 5, label: 'F' },
  { day: 6, label: 'S' },
  { day: 0, label: 'S' },
];
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Repeat rule for a task: a kind, plus the weekdays when weekly. `start` is the task's first day. */
export function RepeatPicker({ value, onChange, start }: { value: string; onChange: (v: string) => void; start: Date }) {
  const rule = parseRepeat(value, start);
  const toggleDay = (day: number) => {
    if (rule.kind !== 'weekly') return;
    const days = rule.days.includes(day) ? rule.days.filter((d) => d !== day) : [...rule.days, day];
    if (days.length) onChange(formatRepeat({ kind: 'weekly', days: days.sort() }));
  };

  return (
    <View className="gap-2">
      <View className="flex-row flex-wrap gap-2">
        {KINDS.map((k) => {
          const on = rule.kind === k.kind;
          return (
            <Pressable
              key={k.kind}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              onPress={() => onChange(formatRepeat(repeatOfKind(k.kind, start)))}
              className={`h-[38px] justify-center rounded-xl px-3.5 ${on ? 'bg-ng-emerald' : 'border border-ng-line bg-ng-bg'}`}
            >
              <Text className={`text-[13px] ${on ? 'font-inter-semibold text-ng-bg' : 'font-inter-medium text-ng-ink'}`}>{k.label}</Text>
            </Pressable>
          );
        })}
      </View>
      {rule.kind === 'weekly' ? (
        <View className="flex-row justify-between">
          {WEEK.map((w) => {
            const on = rule.days.includes(w.day);
            return (
              <Pressable
                key={w.day}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                accessibilityLabel={DAY_NAMES[w.day]}
                onPress={() => toggleDay(w.day)}
                className="h-10 w-10 items-center justify-center rounded-full"
                style={on ? { backgroundColor: ng.emerald } : { borderWidth: 1, borderColor: ng.line }}
              >
                <Text className={`font-inter-semibold text-[13px] ${on ? 'text-ng-bg' : 'text-ng-muted'}`}>{w.label}</Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}
      {rule.kind !== 'none' ? (
        <Text className="font-inter text-xs text-ng-muted">{describeRepeat(rule)} · comes back after you tick it off</Text>
      ) : null}
    </View>
  );
}
