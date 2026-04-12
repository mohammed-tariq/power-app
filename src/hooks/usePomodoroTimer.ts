import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Vibration } from 'react-native';

export type PomodoroPhase = 'work' | 'shortBreak' | 'longBreak';
export type PomodoroTimerMode = 'idle' | 'running' | 'paused';

export type PomodoroPresetId = 'pomodoro' | 'short' | 'deep';

export const POMODORO_PRESETS: Record<
  PomodoroPresetId,
  { label: string; work: number; shortBreak: number; longBreak: number }
> = {
  pomodoro: { label: 'Classic', work: 25, shortBreak: 5, longBreak: 15 },
  short: { label: 'Short', work: 15, shortBreak: 3, longBreak: 15 },
  deep: { label: 'Deep', work: 50, shortBreak: 10, longBreak: 30 },
};

export function formatMmSs(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

export function splitMinutesSeconds(totalSeconds: number): { minutes: number; seconds: number } {
  const s = Math.max(0, Math.floor(totalSeconds));
  return { minutes: Math.floor(s / 60), seconds: s % 60 };
}

export function phaseLabel(p: PomodoroPhase): string {
  switch (p) {
    case 'work':
      return 'Focus';
    case 'shortBreak':
      return 'Short break';
    case 'longBreak':
      return 'Long break';
    default:
      return '';
  }
}

export function usePomodoroTimer() {
  const [presetId, setPresetId] = useState<PomodoroPresetId>('pomodoro');
  const preset = POMODORO_PRESETS[presetId];

  const [phase, setPhase] = useState<PomodoroPhase>('work');
  const [mode, setMode] = useState<PomodoroTimerMode>('idle');
  const [secondsLeft, setSecondsLeft] = useState(preset.work * 60);
  const [completedWorkBlocks, setCompletedWorkBlocks] = useState(0);

  const modeRef = useRef(mode);
  modeRef.current = mode;

  useEffect(() => {
    if (mode !== 'idle') return;
    const p = preset;
    if (phase === 'work') setSecondsLeft(p.work * 60);
    else if (phase === 'shortBreak') setSecondsLeft(p.shortBreak * 60);
    else setSecondsLeft(p.longBreak * 60);
  }, [presetId, preset, phase, mode]);

  useEffect(() => {
    if (mode !== 'running') return;
    const id = setInterval(() => {
      setSecondsLeft((prev) => (prev <= 0 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(id);
  }, [mode]);

  const advanceAfterZero = useCallback(() => {
    Vibration.vibrate([0, 120, 80, 120]);
    const p = preset;

    if (phase === 'work') {
      const next = completedWorkBlocks + 1;
      setCompletedWorkBlocks(next);
      const useLong = next > 0 && next % 4 === 0;
      if (useLong) {
        setPhase('longBreak');
        setSecondsLeft(p.longBreak * 60);
      } else {
        setPhase('shortBreak');
        setSecondsLeft(p.shortBreak * 60);
      }
    } else {
      setPhase('work');
      setSecondsLeft(p.work * 60);
    }
    setMode('idle');
  }, [phase, completedWorkBlocks, preset]);

  useEffect(() => {
    if (mode !== 'running' || secondsLeft > 0) return;
    advanceAfterZero();
  }, [secondsLeft, mode, advanceAfterZero]);

  const onStart = useCallback(() => {
    setSecondsLeft((cur) => {
      if (cur > 0) return cur;
      const p = preset;
      if (phase === 'work') return p.work * 60;
      if (phase === 'shortBreak') return p.shortBreak * 60;
      return p.longBreak * 60;
    });
    setMode('running');
  }, [phase, preset]);

  const onPause = useCallback(() => setMode('paused'), []);

  const onReset = useCallback(() => {
    setMode('idle');
    setPhase('work');
    const p = preset;
    setSecondsLeft(p.work * 60);
  }, [preset]);

  const onSkipPhase = useCallback(() => {
    if (modeRef.current === 'running') {
      setSecondsLeft(0);
    } else {
      advanceAfterZero();
    }
  }, [advanceAfterZero]);

  const selectPreset = useCallback((id: PomodoroPresetId) => {
    setPresetId(id);
    setPhase('work');
    setSecondsLeft(POMODORO_PRESETS[id].work * 60);
  }, []);

  const totalForBar = useMemo(() => {
    const p = preset;
    if (phase === 'work') return p.work * 60;
    if (phase === 'shortBreak') return p.shortBreak * 60;
    return p.longBreak * 60;
  }, [preset, phase]);

  const progress = totalForBar > 0 ? Math.min(1, Math.max(0, secondsLeft / totalForBar)) : 0;

  return {
    presetId,
    preset,
    presets: POMODORO_PRESETS,
    phase,
    mode,
    secondsLeft,
    completedWorkBlocks,
    progress,
    totalForBar,
    onStart,
    onPause,
    onReset,
    onSkipPhase,
    selectPreset,
  };
}
