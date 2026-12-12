import React, { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import { Button, Muted, ProgressBar } from '../../components/ui';
import { Sheet, ToggleRow } from '../../components/ui/kit';
import { useDatabase } from '../../context/DatabaseContext';
import { setWeekTaps, upsertNight } from '../../db/journeyRepos';
import { clearFardPrayer, upsertFardPrayer } from '../../db/prayerRepos';
import type { FardPrayerKey } from '../../db/types';
import { areaColor } from '../../journey/areas';
import { ALL_PRAYERS, deenTonight, type DeenTonight } from '../../journey/autoTicks';
import { needOf, nightKey, weekKey, type AreaState } from '../../journey/engine';
import type { JourneyNightRow, NightStatus } from '../../journey/types';
import type { RootStackParamList } from '../../navigation/RootNavigator';
import { fonts, ng } from '../../theme/nightGarden';

const PRAYER_LABEL: Record<string, string> = { fajr: 'Fajr', dhuhr: 'Dhuhr', asr: 'Asr', maghrib: 'Maghrib', isha: 'Isha' };

type Answers = { rest: boolean; cigs: number; pmo: boolean | null; routine: boolean; hard: boolean };

/**
 * Tonight in one screen: Deen (prayers from the salah log + one tick), Habits (cigarettes, PMO)
 * and the Self-care routine switch. A hard day keeps the night with just the minimum.
 */
export function NightCheckinSheet({
  visible,
  onClose,
  states,
  nights,
  onSaved,
}: {
  visible: boolean;
  onClose: () => void;
  states: AreaState[];
  nights: JourneyNightRow[];
  onSaved: (summary: string) => void;
}) {
  const { db, bump } = useDatabase();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  // After midnight (until 4 AM) the check-in still belongs to last night.
  const today = nightKey(new Date());
  const deen = states.find((s) => s.area.area === 'deen');
  const habits = states.find((s) => s.area.area === 'habits');
  const selfcare = states.find((s) => s.area.area === 'selfcare');
  const deenNeed = deen?.season?.need ?? needOf(deen?.line);
  const habitNeed = needOf(habits?.line);
  const maxCigs = habitNeed.maxCigs ?? 0;

  const [auto, setAuto] = useState<DeenTonight | null>(null);
  const [a, setA] = useState<Answers>({ rest: false, cigs: 0, pmo: null, routine: false, hard: false });

  // Only camps 1–2 are fully automatic (tasbih from After-salah, dhikr from the counter); later camps add
  // adhkar and Quran you tick yourself, and Ramadan's line adds Quran.
  const restIsAuto = !!deen && deen.area.camp <= 2 && !deen.season;

  const refreshDeen = async () => {
    if (!db) return null;
    const t = await deenTonight(db, today, deenNeed);
    setAuto(t);
    return t;
  };

  /** Tap a prayer to log it here too: not logged → on time → late → not logged. Same salah log as Today. */
  const cyclePrayer = async (p: FardPrayerKey) => {
    if (!db) return;
    const st = auto?.logged[p]?.status;
    if (!st || st === 'missed') await upsertFardPrayer(db, today, p, 'on_time');
    else if (st === 'on_time') await upsertFardPrayer(db, today, p, 'late');
    else await clearFardPrayer(db, today, p);
    await refreshDeen();
  };

  useEffect(() => {
    if (!visible || !db) return;
    void (async () => {
      const t = await refreshDeen();
      if (!t) return;
      const prev = (area: string) => nights.find((n) => n.area === area && n.day === today);
      const parse = (n?: JourneyNightRow) => (n?.answers_json ? (JSON.parse(n.answers_json) as Partial<Answers>) : {});
      const pd = parse(prev('deen'));
      const ph = parse(prev('habits'));
      const ps = parse(prev('selfcare'));
      setA({
        rest: pd.rest ?? (restIsAuto && t.restAuto),
        cigs: ph.cigs ?? 0,
        pmo: ph.pmo ?? null,
        routine: ps.routine ?? false,
        hard: pd.hard ?? false,
      });
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, db, today]);

  const set = (p: Partial<Answers>) => setA((x) => ({ ...x, ...p }));

  const deenStatus = (): NightStatus => {
    if (!auto?.prayersOk) return 'miss';
    if (a.rest) return 'full';
    return a.hard ? 'hard' : 'miss';
  };
  const habitStatus = (): NightStatus => {
    if (a.cigs > maxCigs || a.pmo === false || a.pmo === null) return 'miss';
    return a.hard ? 'hard' : 'full';
  };

  const save = async () => {
    if (!db) return;
    const ds = deenStatus();
    const hs = habitStatus();
    if (deen) await upsertNight(db, 'deen', today, ds, { rest: a.rest, hard: a.hard });
    if (habits) await upsertNight(db, 'habits', today, hs, { cigs: a.cigs, pmo: a.pmo, hard: a.hard });
    if (selfcare) {
      await upsertNight(db, 'selfcare', today, a.routine ? 'full' : 'miss', { routine: a.routine });
      const week = weekKey(today);
      const nightsThisWeek = nights.filter((n) => n.area === 'selfcare' && n.day >= week && n.day !== today && n.status !== 'miss').length + (a.routine ? 1 : 0);
      await setWeekTaps(db, 'selfcare', week, nightsThisWeek);
    }
    bump();
    const parts = [
      ds === 'miss' ? 'Deen not counted tonight' : `Deen ${ds === 'hard' ? 'counted (hard day)' : 'counted'}`,
      hs === 'miss' ? 'Habits not counted tonight. Tomorrow opens on the hard-day version.' : 'Habits counted',
    ];
    const under = Math.max(0, maxCigs - a.cigs);
    if (habits && under > 0 && maxCigs > 0) parts.push(`${under} under your cigarette limit`);
    onSaved(parts.join(' · '));
    onClose();
  };

  return (
    <Sheet visible={visible} onClose={onClose}>
      <Text className="font-display text-2xl text-ng-ink">Night check-in</Text>
      <Muted>{deen?.season ? `${deen.season.name} · ` : ''}About 30 seconds. What the app already knows is filled in.</Muted>

      {deen ? (
        <View className="gap-2 rounded-2xl border border-ng-line bg-ng-bg p-3.5">
          <Text className="font-inter-semibold text-[11px] uppercase tracking-[1px]" style={{ color: areaColor('deen') }}>
            Deen · camp {deen.area.camp}
          </Text>
          <Text className="font-inter text-[14px] text-ng-ink">{deen.season?.line ?? deen.lineText}</Text>
          <View className="flex-row flex-wrap gap-1.5">
            {ALL_PRAYERS.map((p) => {
              const st = auto?.logged[p]?.status;
              const req = auto?.required.includes(p);
              const ok = st === 'on_time' || st === 'late';
              return (
                <Pressable
                  key={p}
                  accessibilityRole="button"
                  accessibilityLabel={`${PRAYER_LABEL[p]}: ${st ? st.replace('_', ' ') : 'not logged'}`}
                  onPress={() => void cyclePrayer(p)}
                  className="rounded-lg border px-2.5 py-1.5"
                  style={{ borderColor: ok ? ng.emerald : req ? ng.lineStrong : ng.line, backgroundColor: ok ? ng.emeraldSoft : 'transparent' }}
                >
                  <Text style={{ fontSize: 12, fontFamily: fonts.interMedium, color: ok ? ng.ink : req ? ng.muted : ng.faint }}>
                    {PRAYER_LABEL[p]}
                    {st === 'late' ? ' · late' : ''}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <Muted className="text-xs">
            {auto?.prayersOk ? 'Prayers for this camp are logged.' : 'From your salah log. Tap a prayer to log it here.'}
          </Muted>
          {auto?.dhikr ? (
            <View className="gap-1">
              <View className="flex-row justify-between">
                <Text className="font-inter text-[13px] text-ng-ink">{auto.dhikr.label}</Text>
                <Text className="font-inter text-[13px] text-ng-muted">
                  {auto.dhikr.count}/{auto.dhikr.target}
                </Text>
              </View>
              <ProgressBar value={auto.dhikr.count / auto.dhikr.target} color={areaColor('deen')} />
              <Pressable onPress={() => {
                  onClose();
                  navigation.navigate('Main', { screen: 'Spiritual' });
                }} hitSlop={8}>
                <Text className="font-inter-medium text-[13px] text-ng-emerald">Count it in the Deen tab ›</Text>
              </Pressable>
            </View>
          ) : null}
          {a.hard ? (
            <Muted className="text-xs">Hard day: the prayers alone count tonight.</Muted>
          ) : (
            <ToggleRow
              label="The rest of tonight's line"
              hint={auto?.restAuto ? 'Tasbih and dhikr already done in the Deen tab' : 'Tasbih, adhkar, Quran as this camp asks'}
              value={a.rest}
              onChange={(v) => set({ rest: v })}
            />
          )}
        </View>
      ) : null}

      {habits ? (
        <View className="gap-2 rounded-2xl border border-ng-line bg-ng-bg p-3.5">
          <Text className="font-inter-semibold text-[11px] uppercase tracking-[1px]" style={{ color: areaColor('habits') }}>
            Habits · camp {habits.area.camp}
          </Text>
          <View className="flex-row items-center justify-between">
            <View>
              <Text className="font-inter text-[14px] text-ng-ink">Cigarettes today</Text>
              <Muted className="text-xs">{maxCigs ? `Limit at this camp: ${maxCigs}` : 'Smoke-free at this camp'}</Muted>
            </View>
            <View className="flex-row items-center gap-2.5">
              <StepButton label="−" onPress={() => set({ cigs: Math.max(0, a.cigs - 1) })} />
              <Text className="min-w-[22px] text-center font-display text-xl text-ng-ink">{a.cigs}</Text>
              <StepButton label="+" onPress={() => set({ cigs: a.cigs + 1 })} />
            </View>
          </View>
          <View className="flex-row items-center justify-between">
            <Text className="font-inter text-[14px] text-ng-ink">PMO-free today</Text>
            <View className="flex-row gap-1.5">
              <Choice label="Yes" on={a.pmo === true} onPress={() => set({ pmo: true })} />
              <Choice label="No" on={a.pmo === false} onPress={() => set({ pmo: false })} />
            </View>
          </View>
          <Muted className="text-xs">Sleep, wake time and water will tick from your Fitbit and phone once those are connected.</Muted>
        </View>
      ) : null}

      {selfcare ? (
        <View className="rounded-2xl border border-ng-line bg-ng-bg px-3.5 py-2">
          <ToggleRow
            label="Night routine done"
            hint="Cleanse, moisturiser, minoxidil · counts toward Self-care's week"
            value={a.routine}
            onChange={(v) => set({ routine: v })}
          />
        </View>
      ) : null}

      <Pressable onPress={() => set({ hard: !a.hard })} className="items-center py-1" hitSlop={8}>
        <Text className="font-inter-semibold text-[13px]" style={{ color: a.hard ? ng.muted : ng.amber }}>
          {a.hard ? 'Undo hard day' : 'Hard day? Keep it to the minimum'}
        </Text>
      </Pressable>
      <Button label="Save tonight" onPress={() => void save()} />
    </Sheet>
  );
}

function StepButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label === '+' ? 'One more' : 'One fewer'}
      onPress={onPress}
      className="h-9 w-9 items-center justify-center rounded-xl border border-ng-line"
    >
      <Text className="font-inter-semibold text-lg text-ng-ink">{label}</Text>
    </Pressable>
  );
}

function Choice({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      onPress={onPress}
      className={`h-9 justify-center rounded-xl px-3.5 ${on ? 'bg-ng-ink' : 'border border-ng-line'}`}
    >
      <Text className={`font-inter-semibold text-[13px] ${on ? 'text-ng-bg' : 'text-ng-muted'}`}>{label}</Text>
    </Pressable>
  );
}
