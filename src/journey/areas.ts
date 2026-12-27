import type { AreaKey } from './types';

/**
 * Display order, colours and the mountain bead's letter for each area. Learning and People are kept
 * for old data but aren't in Journey any more (see REMOVED_AREAS).
 */
export const AREA_META: Record<AreaKey, { name: string; short: string; color: string; letter: string }> = {
  deen: { name: 'Deen', short: 'Deen', color: '#3DD68C', letter: 'D' },
  habits: { name: 'Habits', short: 'Habit', color: '#B794F6', letter: 'H' },
  selfcare: { name: 'Self-care', short: 'Care', color: '#C3E86B', letter: 'S' },
  body: { name: 'Body', short: 'Body', color: '#FF8A6B', letter: 'Bo' },
  money: { name: 'Money', short: 'Money', color: '#F2B544', letter: 'M' },
  work: { name: 'Career', short: 'Career', color: '#6FA8FF', letter: 'C' },
  business: { name: 'Business', short: 'Biz', color: '#E58BF2', letter: 'Bu' },
  learning: { name: 'Learning', short: 'Learn', color: '#5EC8F2', letter: 'L' },
  people: { name: 'People', short: 'People', color: '#F28AB5', letter: 'P' },
};

export const areaColor = (a: AreaKey) => AREA_META[a]?.color ?? '#9AA8A1';
export const areaName = (a: AreaKey) => AREA_META[a]?.name ?? a;
export const areaLetter = (a: AreaKey) => AREA_META[a]?.letter ?? areaName(a)[0] ?? '?';
