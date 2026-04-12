import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { addDays, format, parseISO } from 'date-fns';
import { Ionicons } from '@expo/vector-icons';

import { useDatabaseConnection } from '../context/DatabaseContext';
import { useTheme } from '../context/ThemeContext';
import {
  getFardPrayersForDay,
  getTahajjudMonth,
  getTahajjudSlotsForMonth,
  setTahajjudMonthTarget,
  toggleTahajjudSlot,
  upsertFardPrayer,
} from '../db/prayerRepos';
import type { FardPrayerKey, FardPrayerStatus } from '../db/types';

const FARD: { key: FardPrayerKey; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { key: 'fajr', label: 'Fajr', icon: 'sunny-outline' },
  { key: 'dhuhr', label: 'Dhuhr', icon: 'partly-sunny-outline' },
  { key: 'asr', label: 'Asr', icon: 'sunny-outline' },
  { key: 'maghrib', label: 'Maghrib', icon: 'moon-outline' },
  { key: 'isha', label: 'Isha', icon: 'moon-outline' },
];

const STATUS: { key: FardPrayerStatus; label: string; short: string }[] = [
  { key: 'on_time', label: 'On time', short: '✓' },
  { key: 'late', label: 'Late', short: 'L' },
  { key: 'missed', label: 'Missed', short: '—' },
];

function isSavedFardStatus(s: string): s is FardPrayerStatus {
  return s === 'on_time' || s === 'late' || s === 'missed';
}

function shiftDay(dayStr: string, delta: number): string {
  const d = parseISO(`${dayStr}T12:00:00`);
  return format(addDays(d, delta), 'yyyy-MM-dd');
}

/** Plain RN styles only — NativeWind `className` on Pressable breaks React context on press (NavigationStateContext error). */
function StatusChip({
  label,
  short,
  selected,
  onPress,
  isDark,
}: {
  label: string;
  short: string;
  selected: boolean;
  onPress: () => void;
  isDark: boolean;
}) {
  const borderColor = selected
    ? '#2D6A4F'
    : isDark
      ? 'rgba(163, 158, 151, 0.25)'
      : 'rgba(232, 230, 225, 0.15)';
  const bg = selected ? '#2D6A4F' : isDark ? '#1C1B19' : '#FFFFFF';
  const shortColor = selected ? '#FFFFFF' : isDark ? '#A39E97' : '#6B6560';
  const labelColor = selected ? '#FFFFFF' : isDark ? '#F3F2EE' : '#1C1B19';

  return (
    <View style={styles.chipSlot}>
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityState={{ selected }}
        hitSlop={{ top: 4, bottom: 4, left: 0, right: 0 }}
        style={({ pressed }) => [styles.chipPressableFill, pressed && styles.pressed]}
      >
        <View style={[styles.chipInner, { borderColor, backgroundColor: bg }, selected && styles.chipSelectedShadow]}>
          <Text style={[styles.chipShort, { color: shortColor }]}>{short}</Text>
          <Text style={[styles.chipLabel, { color: labelColor }]} numberOfLines={2}>
            {label}
          </Text>
        </View>
      </Pressable>
    </View>
  );
}

function TahajjudSlotChip({
  slotIndex,
  done,
  onToggle,
  isDark,
}: {
  slotIndex: number;
  done: boolean;
  onToggle: () => void;
  isDark: boolean;
}) {
  const borderColor = done ? '#2D6A4F' : isDark ? 'rgba(163, 158, 151, 0.35)' : 'rgba(232, 230, 225, 0.2)';
  const bg = done ? '#2D6A4F' : isDark ? '#1C1B19' : '#FFFFFF';
  const numColor = isDark ? '#A39E97' : '#6B6560';

  return (
    <Pressable onPress={onToggle} style={({ pressed }) => [pressed && styles.pressed]}>
      <View style={[styles.tjSlot, { borderColor, backgroundColor: bg }, done && styles.tjSlotDoneShadow]}>
        {done ? (
          <Ionicons name="checkmark" size={18} color="#fff" />
        ) : (
          <Text style={[styles.tjSlotNum, { color: numColor }]}>{slotIndex + 1}</Text>
        )}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  /** Row of three equal columns — tight spacing for compact layout. */
  statusRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 6,
    marginTop: 0,
  },
  /**
   * Flex lives on a plain `View` — `Pressable` with `flex:1` can still shrink to content on Android
   * (“Late” looked narrow). Slot takes 1/3; inner Pressable is forced to full width.
   */
  chipSlot: {
    flex: 1,
    flexBasis: 0,
    minWidth: 0,
    alignSelf: 'stretch',
  },
  chipPressableFill: {
    width: '100%',
    minHeight: 54,
  },
  pressed: {
    opacity: 0.92,
  },
  chipInner: {
    width: '100%',
    minHeight: 54,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    borderWidth: 1.5,
    paddingHorizontal: 2,
    paddingVertical: 6,
  },
  chipSelectedShadow: {
    shadowColor: '#2D6A4F',
    shadowOpacity: 0.15,
    shadowRadius: 2,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  chipShort: {
    fontSize: 12,
    fontWeight: '800',
    lineHeight: 14,
  },
  chipLabel: {
    marginTop: 2,
    textAlign: 'center',
    fontSize: 9,
    fontWeight: '600',
    lineHeight: 11,
    width: '100%',
  },
  tjSlot: {
    height: 34,
    width: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    borderWidth: 1.5,
  },
  tjSlotDoneShadow: {
    shadowColor: '#2D6A4F',
    shadowOpacity: 0.2,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
  tjSlotNum: {
    fontSize: 12,
    fontWeight: '700',
  },
  /** Compact section shell */
  card: {
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  dateNav: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  dateNavBtn: {
    padding: 4,
    borderRadius: 8,
  },
  prayerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  prayerNameCol: {
    width: 84,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  prayerChipsCol: {
    flex: 1,
    minWidth: 0,
    marginLeft: 4,
  },
  tjCard: {
    marginTop: 10,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  tjSlotsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 8,
  },
});

type DailyPrayerSectionProps = {
  /** Incremented when the host screen gains focus (from useFocusEffect on the screen). */
  focusTick?: number;
};

/** Inline salah tracker: five fard + Tahajjud. Tap = persist + local UI only (no full reload after each tap). */
export function DailyPrayerSection({ focusTick = 0 }: DailyPrayerSectionProps) {
  const { db, ready } = useDatabaseConnection();
  const { isDark } = useTheme();

  const [day, setDay] = useState(() => format(new Date(), 'yyyy-MM-dd'));
  const [fard, setFard] = useState<Partial<Record<FardPrayerKey, FardPrayerStatus>>>({});
  const [loading, setLoading] = useState(true);

  const monthKey = day.slice(0, 7);
  const [tjMonth, setTjMonth] = useState<Awaited<ReturnType<typeof getTahajjudMonth>>>(null);
  const [tjSlots, setTjSlots] = useState<Awaited<ReturnType<typeof getTahajjudSlotsForMonth>>>([]);

  const [monthPromptVisible, setMonthPromptVisible] = useState(false);
  const [monthTargetInput, setMonthTargetInput] = useState('5');
  const [increaseVisible, setIncreaseVisible] = useState(false);
  const [increaseInput, setIncreaseInput] = useState('');

  const monthPromptDismissed = useRef<string | null>(null);
  const dayRef = useRef(day);
  dayRef.current = day;
  const loadSeq = useRef(0);

  const todayStr = format(new Date(), 'yyyy-MM-dd');
  const isToday = day === todayStr;

  const muted = isDark ? 'text-dink-muted' : 'text-ink-muted';
  const main = isDark ? 'text-dink' : 'text-ink';

  const load = useCallback(async () => {
    if (!db) return;
    const seq = ++loadSeq.current;
    const forDay = day;
    const forMonthKey = monthKey;
    setLoading(true);
    try {
      const f = await getFardPrayersForDay(db, forDay);
      if (dayRef.current !== forDay) return;
      const next: Partial<Record<FardPrayerKey, FardPrayerStatus>> = {};
      for (const k of FARD) {
        const row = f[k.key];
        if (row && isSavedFardStatus(String(row.status))) {
          next[k.key] = row.status as FardPrayerStatus;
        }
      }
      setFard(next);

      const tm = await getTahajjudMonth(db, forMonthKey);
      const slots = await getTahajjudSlotsForMonth(db, forMonthKey);
      if (dayRef.current !== forDay) return;
      setTjMonth(tm);
      setTjSlots(slots);
    } finally {
      if (seq === loadSeq.current) {
        setLoading(false);
      }
    }
  }, [db, day, monthKey]);

  /** Tahajjud metadata only — used after goal changes, not after each slot tap. */
  const refreshTahajjudMonthState = useCallback(async () => {
    if (!db) return;
    const tm = await getTahajjudMonth(db, monthKey);
    setTjMonth(tm);
    setTjSlots(await getTahajjudSlotsForMonth(db, monthKey));
  }, [db, monthKey]);

  useEffect(() => {
    void load();
  }, [load, focusTick]);

  useEffect(() => {
    if (!db || !ready) return;
    const todayMonth = format(new Date(), 'yyyy-MM');
    void (async () => {
      const row = await getTahajjudMonth(db, todayMonth);
      if (!row && monthPromptDismissed.current !== todayMonth) {
        setMonthTargetInput('5');
        setMonthPromptVisible(true);
      }
    })();
  }, [db, ready, focusTick]);

  const saveMonthTarget = async (raw: string) => {
    if (!db) return;
    const n = Math.min(31, Math.max(1, parseInt(raw.replace(/[^0-9]/g, ''), 10) || 1));
    const m = format(new Date(), 'yyyy-MM');
    await setTahajjudMonthTarget(db, m, n);
    monthPromptDismissed.current = m;
    setMonthPromptVisible(false);
    if (m === monthKey) void refreshTahajjudMonthState();
  };

  const openIncrease = () => {
    setIncreaseInput(String(tjMonth?.target_count ?? 5));
    setIncreaseVisible(true);
  };

  const applyIncrease = async () => {
    if (!db) return;
    const n = Math.min(31, Math.max(1, parseInt(increaseInput.replace(/[^0-9]/g, ''), 10) || 1));
    await setTahajjudMonthTarget(db, monthKey, n);
    setIncreaseVisible(false);
    void refreshTahajjudMonthState();
  };

  const setSetupForSelectedMonth = async () => {
    if (!db) return;
    const n = Math.min(31, Math.max(1, parseInt(monthTargetInput.replace(/[^0-9]/g, ''), 10) || 1));
    await setTahajjudMonthTarget(db, monthKey, n);
    void refreshTahajjudMonthState();
  };

  const onFardStatus = (prayer: FardPrayerKey, status: FardPrayerStatus) => {
    if (!db) return;
    setFard((s) => ({ ...s, [prayer]: status }));
    void upsertFardPrayer(db, day, prayer, status);
  };

  const onToggleTahajjud = (slotId: string) => {
    if (!db) return;
    setTjSlots((slots) =>
      slots.map((s) =>
        s.id === slotId ? { ...s, completed_at: s.completed_at == null ? Date.now() : null } : s,
      ),
    );
    void toggleTahajjudSlot(db, slotId);
  };

  const completedTj = tjSlots.filter((s) => s.completed_at != null).length;
  const tjTarget = tjMonth?.target_count ?? 0;

  const mainColor = isDark ? '#F3F2EE' : '#1C1B19';
  const mutedColor = isDark ? '#A39E97' : '#6B6560';
  const accentGreen = '#2D6A4F';
  const cardBg = isDark ? '#162820' : '#ecfdf5';
  const cardBorder = isDark ? 'rgba(82, 183, 136, 0.22)' : 'rgba(45, 106, 79, 0.18)';
  const rowSep = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.07)';
  const tjBg = isDark ? '#1E1D1B' : '#FFFFFF';
  const tjBorder = isDark ? 'rgba(163, 158, 151, 0.28)' : 'rgba(232, 230, 225, 0.2)';
  const navIcon = isDark ? '#86efac' : '#14532d';
  const dateNavBg = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.55)';

  return (
    <View>
      <View
        style={[
          styles.card,
          {
            backgroundColor: cardBg,
            borderColor: cardBorder,
          },
        ]}
      >
        <View style={styles.headerRow}>
          <Text style={{ fontSize: 11, fontWeight: '800', letterSpacing: 0.6, color: navIcon }}>
            DAILY PRAYERS
          </Text>
          <View style={styles.dateNav}>
            <Pressable
              onPress={() => setDay((d) => shiftDay(d, -1))}
              hitSlop={8}
              style={[styles.dateNavBtn, { backgroundColor: dateNavBg }]}
            >
              <Ionicons name="chevron-back" size={18} color={navIcon} />
            </Pressable>
            <View style={{ alignItems: 'center', minWidth: 108 }}>
              <Text style={{ fontSize: 13, fontWeight: '700', color: mainColor }}>
                {format(parseISO(`${day}T12:00:00`), 'EEE, MMM d')}
              </Text>
              {isToday ? (
                <Text style={{ fontSize: 9, fontWeight: '700', color: accentGreen, marginTop: 1 }}>TODAY</Text>
              ) : (
                <Pressable onPress={() => setDay(todayStr)} hitSlop={6}>
                  <Text style={{ fontSize: 10, fontWeight: '700', color: accentGreen, marginTop: 2 }}>Today</Text>
                </Pressable>
              )}
            </View>
            <Pressable
              onPress={() => setDay((d) => shiftDay(d, 1))}
              hitSlop={8}
              style={[styles.dateNavBtn, { backgroundColor: dateNavBg }]}
            >
              <Ionicons name="chevron-forward" size={18} color={navIcon} />
            </Pressable>
          </View>
        </View>

        {loading ? (
          <View style={{ alignItems: 'center', paddingVertical: 20 }}>
            <ActivityIndicator color={accentGreen} />
          </View>
        ) : (
          <View>
            {FARD.map((p, i) => (
              <View
                key={p.key}
                style={[
                  styles.prayerRow,
                  {
                    borderBottomColor: rowSep,
                    borderBottomWidth: i < FARD.length - 1 ? StyleSheet.hairlineWidth : 0,
                  },
                ]}
              >
                <View style={styles.prayerNameCol}>
                  <Ionicons name={p.icon} size={15} color={accentGreen} />
                  <Text style={{ fontSize: 13, fontWeight: '700', color: mainColor }} numberOfLines={1}>
                    {p.label}
                  </Text>
                </View>
                <View style={styles.prayerChipsCol}>
                  <View style={styles.statusRow}>
                    {STATUS.map((s) => (
                      <StatusChip
                        key={s.key}
                        label={s.label}
                        short={s.short}
                        selected={fard[p.key] === s.key}
                        onPress={() => onFardStatus(p.key, s.key)}
                        isDark={isDark}
                      />
                    ))}
                  </View>
                </View>
              </View>
            ))}
          </View>
        )}
      </View>

      <View
        style={[
          styles.tjCard,
          {
            backgroundColor: tjBg,
            borderColor: tjBorder,
          },
        ]}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
          <Text style={{ fontSize: 10, fontWeight: '800', letterSpacing: 0.5, color: accentGreen }}>
            TAHAJJUD · {format(parseISO(`${monthKey}-01T12:00:00`), 'MMM yyyy').toUpperCase()}
          </Text>
          {tjMonth ? (
            <Text style={{ fontSize: 12, fontWeight: '700', color: mutedColor }}>
              {completedTj} / {tjTarget}
            </Text>
          ) : (
            <Text style={{ fontSize: 12, color: mutedColor }}>Set goal</Text>
          )}
        </View>

        {!tjMonth ? (
          <View>
            <Text style={{ fontSize: 12, color: mutedColor, marginBottom: 8, lineHeight: 18 }}>
              Nights this month → checkboxes.
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <TextInput
                value={monthTargetInput}
                onChangeText={setMonthTargetInput}
                keyboardType="number-pad"
                placeholder="5"
                placeholderTextColor="#A39E97"
                style={{
                  flex: 1,
                  borderRadius: 10,
                  borderWidth: 1,
                  borderColor: isDark ? 'rgba(163, 158, 151, 0.35)' : 'rgba(232, 230, 225, 0.35)',
                  paddingHorizontal: 10,
                  paddingVertical: 8,
                  fontSize: 15,
                  color: mainColor,
                  backgroundColor: isDark ? '#121211' : '#F3F2EE',
                }}
              />
              <Pressable
                onPress={() => void setSetupForSelectedMonth()}
                style={{ borderRadius: 10, backgroundColor: accentGreen, paddingHorizontal: 14, paddingVertical: 10 }}
              >
                <Text style={{ fontWeight: '700', color: '#fff' }}>Save</Text>
              </Pressable>
            </View>
          </View>
        ) : (
          <>
            <View
              style={{
                height: 6,
                borderRadius: 999,
                overflow: 'hidden',
                backgroundColor: isDark ? '#2A2926' : '#E8E6E1',
                marginTop: 4,
              }}
            >
              <View
                style={{
                  height: '100%',
                  borderRadius: 999,
                  backgroundColor: accentGreen,
                  width: `${tjTarget > 0 ? Math.min(100, (completedTj / tjTarget) * 100) : 0}%`,
                }}
              />
            </View>
            <View style={styles.tjSlotsRow}>
              {tjSlots.map((slot) => (
                <TahajjudSlotChip
                  key={slot.id}
                  slotIndex={slot.slot_index}
                  done={slot.completed_at != null}
                  onToggle={() => onToggleTahajjud(slot.id)}
                  isDark={isDark}
                />
              ))}
            </View>
            <Pressable
              onPress={openIncrease}
              style={{ flexDirection: 'row', alignItems: 'center', marginTop: 8, alignSelf: 'flex-start' }}
            >
              <Ionicons name="options-outline" size={16} color={accentGreen} />
              <Text style={{ marginLeft: 6, fontSize: 12, fontWeight: '600', color: accentGreen }}>Adjust goal</Text>
            </Pressable>
          </>
        )}
      </View>

      <Modal visible={monthPromptVisible} transparent animationType="fade">
        <View className="flex-1 items-center justify-center bg-black/50 px-6">
          <View className={`w-full max-w-sm rounded-2xl p-5 ${isDark ? 'bg-dsurface-card' : 'bg-white'}`}>
            <Text className={`text-lg font-semibold ${main}`}>New month — Tahajjud goal</Text>
            <Text className={`mt-2 text-sm leading-5 ${muted}`}>
              How many Tahajjud nights for {format(new Date(), 'MMMM yyyy')}?
            </Text>
            <TextInput
              value={monthTargetInput}
              onChangeText={setMonthTargetInput}
              keyboardType="number-pad"
              placeholder="5"
              placeholderTextColor="#A39E97"
              className={`mt-4 rounded-xl border px-3 py-3 text-base ${isDark ? 'border-dink-muted/40 bg-dsurface text-dink' : 'border-ink-faint/25 bg-surface-muted text-ink'}`}
            />
            <View className="mt-4 flex-row justify-end gap-3">
              <Pressable
                onPress={() => {
                  monthPromptDismissed.current = format(new Date(), 'yyyy-MM');
                  setMonthPromptVisible(false);
                }}
                className="px-3 py-2"
              >
                <Text className={`font-medium ${muted}`}>Later</Text>
              </Pressable>
              <Pressable
                onPress={() => void saveMonthTarget(monthTargetInput)}
                className="rounded-xl bg-accent px-5 py-2"
              >
                <Text className="font-semibold text-white">Save</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      <Modal visible={increaseVisible} transparent animationType="fade">
        <View className="flex-1 items-center justify-center bg-black/50 px-6">
          <View className={`w-full max-w-sm rounded-2xl p-5 ${isDark ? 'bg-dsurface-card' : 'bg-white'}`}>
            <Text className={`text-lg font-semibold ${main}`}>Tahajjud goal</Text>
            <Text className={`mt-2 text-sm ${muted}`}>
              Total checkboxes for {format(parseISO(`${monthKey}-01T12:00:00`), 'MMMM yyyy')}.
            </Text>
            <TextInput
              value={increaseInput}
              onChangeText={setIncreaseInput}
              keyboardType="number-pad"
              className={`mt-4 rounded-xl border px-3 py-3 text-base ${isDark ? 'border-dink-muted/40 bg-dsurface text-dink' : 'border-ink-faint/25 bg-surface-muted text-ink'}`}
            />
            <View className="mt-4 flex-row justify-end gap-3">
              <Pressable onPress={() => setIncreaseVisible(false)} className="px-3 py-2">
                <Text className={`font-medium ${muted}`}>Cancel</Text>
              </Pressable>
              <Pressable onPress={() => void applyIncrease()} className="rounded-xl bg-accent px-5 py-2">
                <Text className="font-semibold text-white">Apply</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}
