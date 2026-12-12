import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import { Muted, Screen } from '../../components/ui';
import { StackHeader } from '../../components/ui/kit';
import { areaColor, areaName } from '../../journey/areas';
import { closestCamps, lowestArea, type AreaState } from '../../journey/engine';
import { useJourney } from '../../journey/useJourney';
import type { RootStackParamList } from '../../navigation/RootNavigator';
import { ng } from '../../theme/nightGarden';

type Nav = NativeStackNavigationProp<RootStackParamList>;

function whatsLeft(s: AreaState): string {
  const parts: string[] = [];
  if (s.left) parts.push(`${s.left} more ${s.progress.unit === 'nights' ? (s.left === 1 ? 'night' : 'nights') : s.left === 1 ? 'week' : 'weeks'}`);
  const open = s.milestones.filter((m) => !m.done_at);
  if (open.length) parts.push(open.map((m) => m.text).join(', '));
  return parts.join(' + ') || 'Ready: climbs on the next check';
}

/** "What gets me to the next Journey Level": the closest camps across all areas. */
export function JourneyNextScreen() {
  const navigation = useNavigation<Nav>();
  const { journey } = useJourney();
  if (!journey) return <Screen withNav={false}>{null}</Screen>;
  const { level, states } = journey;
  const low = lowestArea(states);
  const list = closestCamps(states);
  const waiting = list.filter((s) => s.waiting);
  const active = list.filter((s) => !s.waiting);

  return (
    <Screen withNav={false}>
      <StackHeader title={`${level.toNext} camp${level.toNext === 1 ? '' : 's'} to Level ${level.level + 1}`} subtitle="Any camps get you there. Closest first." />
      <View className="gap-2">
        {active.map((s) => {
          const isLow = low?.area.area === s.area.area;
          return (
            <Pressable
              key={s.area.area}
              accessibilityRole="button"
              onPress={() => navigation.navigate('JourneyArea', { area: s.area.area })}
              className="flex-row items-center gap-3 rounded-2xl border bg-ng-card px-3.5 py-3"
              style={{ borderColor: isLow ? '#4A2A20' : ng.line }}
            >
              <View className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: areaColor(s.area.area) }} />
              <View className="flex-1">
                <Text className="font-inter text-[14px] text-ng-ink">
                  <Text className="font-inter-semibold" style={{ color: areaColor(s.area.area) }}>
                    {areaName(s.area.area)}
                  </Text>{' '}
                  → camp {s.area.camp + 1}
                </Text>
                <Muted className="text-xs">{whatsLeft(s)}</Muted>
              </View>
              {isLow ? <Text className="font-inter-semibold text-[11px] uppercase text-ng-danger">needs you</Text> : null}
            </Pressable>
          );
        })}
      </View>
      {waiting.length ? (
        <>
          <Muted className="mt-2 text-xs uppercase tracking-[1px]">Waiting</Muted>
          {waiting.map((s) => (
            <View key={s.area.area} className="gap-0.5 rounded-2xl border border-dashed border-ng-amber-line px-3.5 py-3">
              <Text className="font-inter text-[14px] text-ng-ink">
                <Text className="font-inter-semibold" style={{ color: areaColor(s.area.area) }}>
                  {areaName(s.area.area)}
                </Text>{' '}
                → camp {s.area.camp + 1}
              </Text>
              <Muted className="text-xs">
                {s.waiting!.item.text} · opens when: {s.waiting!.wait.why}
              </Muted>
            </View>
          ))}
          <Muted className="text-xs">Waiting isn't failing: those lines still count, and nothing else waits for them.</Muted>
        </>
      ) : null}
    </Screen>
  );
}
