import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { addDays, differenceInCalendarDays, format, parseISO, subDays } from 'date-fns';

import { areaColor, areaName } from '../../journey/areas';
import { CAMPS, dayKey, isCounted, needOf, parseJson, weekCounts, weekKey, type AreaState } from '../../journey/engine';
import type { JourneyNightRow, JourneyWeekRow } from '../../journey/types';
import { fonts, ng } from '../../theme/nightGarden';

type Cell = 'counted' | 'hard' | 'missed' | 'today' | 'todayDone' | 'future';

/** The 14 days that matter for a night area: the camp's first two weeks, then the last 14 days. */
function nightCells(s: AreaState, nights: JourneyNightRow[], today: string): Cell[] {
  const elapsed = differenceInCalendarDays(parseISO(today), parseISO(s.area.camp_started)) + 1;
  const first = elapsed <= 14 ? parseISO(s.area.camp_started) : subDays(parseISO(today), 13);
  return Array.from({ length: 14 }, (_, i) => {
    const day = dayKey(addDays(first, i));
    const n = nights.find((x) => x.area === s.area.area && x.day === day);
    if (day > today) return 'future';
    if (day === today) return n && isCounted(n) ? 'todayDone' : 'today';
    if (n?.status === 'full') return 'counted';
    if (n?.status === 'hard') return 'hard';
    return 'missed';
  });
}

/** Two weeks, Monday to Sunday: last week and this one (or this and next while the camp's first week runs). */
function weekCells(s: AreaState, weeks: JourneyWeekRow[], nights: JourneyNightRow[], today: string): { cells: Cell[]; mondays: string[] } {
  const thisWeek = weekKey(today);
  const firstWeek = s.progress.elapsed === 0 ? thisWeek : weekKey(dayKey(subDays(parseISO(today), 7)));
  const mondays = [firstWeek, dayKey(addDays(parseISO(firstWeek), 7))];
  const cells = mondays.flatMap((monday) => {
    const days = parseJson<Record<string, number>>(weeks.find((w) => w.area === s.area.area && w.week === monday)?.day_taps) ?? {};
    return Array.from({ length: 7 }, (_, i): Cell => {
      const day = dayKey(addDays(parseISO(monday), i));
      // Self-care's days come from its night routine; the others from the + taps on Today.
      const did = s.area.area === 'selfcare' ? nights.some((n) => n.area === 'selfcare' && n.day === day && isCounted(n)) : (days[day] ?? 0) > 0;
      if (day > today || day < s.area.camp_started) return 'future';
      if (day === today) return did ? 'todayDone' : 'today';
      return did ? 'counted' : 'missed';
    });
  });
  return { cells, mondays };
}

/** One area on the Journey tab: its camp, the 14 days that decide it, and what's left. Tap for its mountain. */
export function AreaRow({
  s,
  nights,
  weeks,
  today,
  night: tonight,
  onPress,
  first,
}: {
  s: AreaState;
  nights: JourneyNightRow[];
  weeks: JourneyWeekRow[];
  today: string;
  /** Tonight's night (before 4 AM it's still yesterday), so night areas ring the same day the check-in fills. */
  night: string;
  onPress: () => void;
  first?: boolean;
}) {
  const color = areaColor(s.area.area);
  const night = s.area.cadence === 'night';
  const started = today >= s.area.camp_started;
  const tasksLeft = s.milestones.filter((m) => !m.done_at).length;
  const legend = s.area.camp >= CAMPS;
  const cells = night ? nightCells(s, nights, tonight) : weekCells(s, weeks, nights, today).cells;
  const elapsed = differenceInCalendarDays(parseISO(night ? tonight : today), parseISO(s.area.camp_started)) + 1;

  const right = night ? `${s.progress.counted}/${s.progress.need} days` : `${s.progress.counted}/${s.progress.need} weeks`;
  const tasks = tasksLeft ? ` · ${tasksLeft} task${tasksLeft > 1 ? 's' : ''} left` : '';
  let sub: string;
  if (!started) sub = `Starts ${format(parseISO(s.area.camp_started), 'd MMM')}${tasks}`;
  else if (legend) sub = 'Legend camp · keep it all';
  else if (s.waiting) sub = `${night ? 'Days' : 'Weeks'} done · waiting: ${s.waiting.wait.why}`;
  else if (s.gateMet) sub = tasksLeft ? `${night ? 'Days' : 'Weeks'} done · finish ${tasksLeft === 1 ? 'the task' : 'the tasks'} to climb` : `Climbs to camp ${s.area.camp + 1} tonight`;
  else if (night) sub = `${elapsed <= 14 ? `Day ${elapsed} of 14` : 'Last 14 days'} · ${s.left} more day${s.left === 1 ? '' : 's'} to camp ${s.area.camp + 1}${tasks}`;
  else {
    const lastWeek = weekKey(dayKey(subDays(parseISO(today), 7)));
    const lastKept = weekCounts(weeks.find((w) => w.area === s.area.area && w.week === lastWeek), needOf(s.line));
    const where = s.progress.elapsed === 0 ? 'Week 1 of 2' : lastKept ? 'Last week kept ✓' : 'Last week short';
    sub = `${where} · ${s.left} more week${s.left === 1 ? '' : 's'} to camp ${s.area.camp + 1}${tasks}`;
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${areaName(s.area.area)}, camp ${s.area.camp}. ${right}. ${sub}`}
      onPress={onPress}
      className="gap-2 py-3"
      style={{ borderTopWidth: first ? 0 : 1, borderTopColor: ng.line }}
    >
      <View className="flex-row items-center gap-2">
        <View className="h-[9px] w-[9px] rounded-full" style={{ backgroundColor: color }} />
        <Text className="flex-1 font-inter-semibold text-[14px] text-ng-ink">
          {areaName(s.area.area)} <Text className="font-inter text-[12px] text-ng-faint">· camp {s.area.camp}</Text>
        </Text>
        <Text style={{ fontFamily: fonts.interSemibold, fontSize: 12.5, color }}>{right}</Text>
        <Text className="text-[15px] text-ng-faint">›</Text>
      </View>
      <View className="flex-row gap-[3px]">
        {cells.map((c, i) => (
          <View
            key={i}
            className="aspect-square flex-1 rounded-[3px]"
            style={{
              marginLeft: !night && i === 7 ? 5 : 0,
              backgroundColor: c === 'counted' || c === 'todayDone' || c === 'hard' ? color : c === 'missed' ? ng.line : 'transparent',
              opacity: c === 'hard' ? 0.45 : 1,
              borderWidth: c === 'today' || c === 'todayDone' ? 1.5 : c === 'future' ? 1 : 0,
              borderColor: c === 'future' ? ng.line : color,
              borderStyle: c === 'future' ? 'dashed' : 'solid',
            }}
          />
        ))}
      </View>
      <Text className="font-inter text-[11.5px] text-ng-faint">{sub}</Text>
    </Pressable>
  );
}
