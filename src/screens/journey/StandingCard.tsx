import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { differenceInCalendarDays, format, parseISO } from 'date-fns';

import { Card, Muted } from '../../components/ui';
import { useDatabase } from '../../context/DatabaseContext';
import { areaName } from '../../journey/areas';
import { loadStandingLogs, standingOf, type StandingLogs } from '../../journey/standing';
import { useJourney } from '../../journey/useJourney';
import type { RootStackParamList } from '../../navigation/RootNavigator';
import { ng } from '../../theme/nightGarden';
import { WeighInSheet } from '../today/WeighInSheet';
import { JourneyMountain } from './JourneyMountain';
import { stageOf } from './JourneyToday';

type Nav = NativeStackNavigationProp<RootStackParamList>;

const fmt = (n: number) => (Math.round(n * 10) / 10).toString();

/** Home's "where you stand": the mountain, your level, and six honest numbers with the slips shown. */
export function StandingCard() {
  const { journey } = useJourney();
  const { db, revision } = useDatabase();
  const navigation = useNavigation<Nav>();
  const [logs, setLogs] = useState<StandingLogs | null>(null);
  const [weighing, setWeighing] = useState(false);

  useEffect(() => {
    if (!db) return;
    loadStandingLogs(db)
      .then(setLogs)
      .catch((e) => console.warn('[standing]', e));
  }, [db, revision]);

  const st = useMemo(() => (journey && logs ? standingOf(journey, logs) : null), [journey, logs]);
  if (!journey || !journey.data.areas.length) return null;
  const { states, level } = journey;
  const day = differenceInCalendarDays(new Date(), parseISO(journey.firstDay)) + 1;
  const openJourney = () => navigation.navigate('Main', { screen: 'Journey' });

  return (
    <Card className="overflow-hidden" style={{ gap: 0, padding: 0 }}>
      <Pressable accessibilityRole="button" accessibilityLabel={`Journey level ${level.level}. Open Journey`} onPress={openJourney}>
        <JourneyMountain
          camps={states.map((s) => ({ area: s.area.area, camp: s.area.camp }))}
          level={level.level}
          onArea={(area) => navigation.navigate('JourneyArea', { area })}
        />
        <View className="flex-row items-end gap-2.5 px-4 pt-3">
          <View className="flex-1">
            <Text className="font-inter text-[11.5px] text-ng-faint">
              {journey.startDay ? 'Where you stand' : `Where you stand · day ${day}`}
            </Text>
            <Text className="font-display text-xl text-ng-ink">
              Level {level.level} <Text className="font-inter text-[13px] text-ng-muted">· {stageOf(level.level)}</Text>
            </Text>
          </View>
          <Text className="pb-1 font-inter-semibold text-[13px] text-ng-emerald">Journey ›</Text>
        </View>
        <Muted className="px-4 pb-3 pt-0.5 text-xs">
          {journey.startDay
            ? `Camps start counting on ${format(parseISO(journey.startDay), 'd MMM')}`
            : `${level.toNext} camp${level.toNext === 1 ? '' : 's'} to Level ${level.level + 1}`}
        </Muted>
      </Pressable>

      {st ? (
        <>
          <View className="flex-row flex-wrap gap-2 px-3 pb-3">
            <Tile
              label="Weight"
              onPress={() => setWeighing(true)}
              value={st.weight ? `${fmt(st.weight.now)} kg` : 'Weigh in'}
              sub={
                st.weight ? (
                  <>
                    {st.weight.change != null ? (
                      <Text style={{ color: st.weight.change <= 0 ? ng.emerald : ng.amber }}>
                        {st.weight.change > 0 ? '+' : st.weight.change < 0 ? '−' : '±'}
                        {fmt(Math.abs(st.weight.change))} this week
                      </Text>
                    ) : (
                      'first weigh-in'
                    )}
                    {st.weight.goal != null ? ` · goal ${fmt(st.weight.goal)}` : ''}
                  </>
                ) : (
                  'tap to log today'
                )
              }
            />
            <Tile
              label="Cigarettes"
              value={st.cigs ? fmt(st.cigs.avg) : '—'}
              unit={st.cigs ? 'a day' : undefined}
              sub={
                st.cigs ? (
                  <>
                    {st.cigs.limit ? `limit ${st.cigs.limit}` : 'smoke-free camp'}
                    {st.cigs.over ? <Text style={{ color: ng.amber }}>{` · over on ${st.cigs.over} of ${st.cigs.nights}`}</Text> : ' · within it'}
                  </>
                ) : (
                  'from Journey · Daily'
                )
              }
            />
            <Tile
              label="PMO-free"
              value={st.pmo ? `${st.pmo.streak} day${st.pmo.streak === 1 ? '' : 's'}` : '—'}
              sub={
                st.pmo ? (
                  <>
                    {`best ${st.pmo.best}`}
                    {st.pmo.slips ? <Text style={{ color: ng.amber }}>{` · ${st.pmo.slips} slip${st.pmo.slips === 1 ? '' : 's'} this camp`}</Text> : ' · no slips this camp'}
                  </>
                ) : (
                  'from Journey · Daily'
                )
              }
            />
            <Tile
              label="Prayers"
              value={`${st.prayers.prayed}`}
              unit={`of ${st.prayers.of}`}
              sub={
                <>
                  this week
                  {st.prayers.missed ? <Text style={{ color: ng.amber }}>{` · ${st.prayers.missed} missed`}</Text> : null}
                  {st.prayers.notLogged ? ` · ${st.prayers.notLogged} not logged` : null}
                </>
              }
            />
            <Tile
              label="Upskill"
              value={st.upskill ? `${st.upskill.done}` : '—'}
              unit={st.upskill ? `of ${st.upskill.total}` : undefined}
              sub={st.upskill ? 'modules done' : 'add the course in Learn'}
            />
            <Tile
              label={st.nights ? `Nights kept · ${areaName(st.nights.area)}` : 'Nights kept'}
              value={st.nights ? `${st.nights.kept}` : '—'}
              unit={st.nights ? 'kept' : undefined}
              sub={
                st.nights
                  ? st.nights.kept >= st.nights.need
                    ? 'enough for this camp ✓'
                    : `${st.nights.need - st.nights.kept} more to the next camp`
                  : 'starts with day 1'
              }
            />
          </View>
          {!journey.startDay ? <Falls falls={st.falls} /> : null}
          <WeighInSheet visible={weighing} onClose={() => setWeighing(false)} last={st.weight?.now ?? null} goal={logs?.goal ?? null} />
        </>
      ) : null}
    </Card>
  );
}

function Tile({ label, value, unit, sub, onPress }: { label: string; value: string; unit?: string; sub: React.ReactNode; onPress?: () => void }) {
  const body = (
    <>
      <View className="flex-row items-center justify-between">
        <Text className="flex-1 font-inter text-[11px] text-ng-muted" numberOfLines={1}>
          {label}
        </Text>
        {onPress ? <Text className="font-inter-semibold text-[11px] text-ng-emerald">+ log</Text> : null}
      </View>
      <Text className="font-display text-lg text-ng-ink">
        {value}
        {unit ? <Text className="font-inter text-xs text-ng-muted">{` ${unit}`}</Text> : null}
      </Text>
      <Text className="font-inter text-[11px] leading-[15px] text-ng-faint">{sub}</Text>
    </>
  );
  const box = 'gap-0.5 rounded-2xl bg-ng-raised px-3 py-2.5';
  return onPress ? (
    <Pressable accessibilityRole="button" accessibilityHint={`Log ${label.toLowerCase()}`} onPress={onPress} className={box} style={{ width: '48.6%' }}>
      {body}
    </Pressable>
  ) : (
    <View className={box} style={{ width: '48.6%' }}>
      {body}
    </View>
  );
}

/** Slips shown next to the comebacks: honest, and the way back is always the next night. */
function Falls({ falls: f }: { falls: { falls: number; comebacks: number; twiceInARow: boolean; lastWasFall: boolean } }) {
  let text: React.ReactNode;
  if (!f.falls) text = 'No falls in the last two weeks. Keep the chain going tonight.';
  else
    text = (
      <>
        Last two weeks: <Text style={{ color: ng.amber }}>{`${f.falls} fall${f.falls === 1 ? '' : 's'}`}</Text>,{' '}
        <Text style={{ color: ng.emerald }}>{`${f.comebacks} comeback${f.comebacks === 1 ? '' : 's'}`}</Text>.{' '}
        {f.lastWasFall
          ? 'Last night slipped, so tonight is your comeback. The basics are enough.'
          : f.twiceInARow
            ? 'Two nights in a row slipped once. Tonight is a fresh start.'
            : 'You never missed twice in a row.'}
      </>
    );
  return (
    <View className="mx-3 mb-3.5 rounded-2xl border border-ng-amber-line px-3 py-2.5" style={{ backgroundColor: '#1E1B12' }}>
      <Text className="font-inter text-xs leading-[18px] text-ng-ink">{text}</Text>
    </View>
  );
}
