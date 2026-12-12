import type { AreaKey } from './types';

/** Display order and colours for the 8 areas (matches the Journey design). */
export const AREA_META: Record<AreaKey, { name: string; short: string; color: string }> = {
  deen: { name: 'Deen', short: 'Deen', color: '#3DD68C' },
  habits: { name: 'Habits', short: 'Habit', color: '#B794F6' },
  selfcare: { name: 'Self-care', short: 'Care', color: '#C3E86B' },
  body: { name: 'Body', short: 'Body', color: '#FF8A6B' },
  money: { name: 'Money', short: 'Money', color: '#F2B544' },
  learning: { name: 'Learning', short: 'Learn', color: '#5EC8F2' },
  work: { name: 'Work', short: 'Work', color: '#6FA8FF' },
  people: { name: 'People', short: 'People', color: '#F28AB5' },
};

export const areaColor = (a: AreaKey) => AREA_META[a]?.color ?? '#9AA8A1';
export const areaName = (a: AreaKey) => AREA_META[a]?.name ?? a;
