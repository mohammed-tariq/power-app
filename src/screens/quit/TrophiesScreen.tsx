import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { format } from 'date-fns';

import { Card, IconButton, Muted, Screen } from '../../components/ui';
import { useDatabase } from '../../context/DatabaseContext';
import { TIER_STYLE, type AwardTier } from '../../data/quitAwards';
import { computeTrophies, HABIT_MILESTONES, levelFor, PRAYER_MILESTONES, type Trophy } from '../../services/trophies';
import { fonts, ng } from '../../theme/nightGarden';

const TIERS: AwardTier[] = ['Bronze', 'Silver', 'Gold', 'Emerald'];
type Area = 'Deen' | 'Habits' | 'Money';
const AREAS: Area[] = ['Deen', 'Habits', 'Money'];

/** Older quit-habit awards are shown with Habits now that Break a habit has no screen of its own. */
const inArea = (t: Trophy, area: Area) => t.area === area || (area === 'Habits' && t.area === 'Break a habit');

/** The run lengths already earned, read back from trophy names like "7-day prayer streak" or "14 days in a row". */
const earnedDays = (list: Trophy[]) => new Set(list.map((t) => Number(/^(\d+)/.exec(t.name)?.[1])).filter(Boolean));

/** What to aim for next in an area. */
function nextGoal(area: Area, list: Trophy[]): string {
  if (area === 'Money') return 'Next: finish this month under budget';
  const earned = earnedDays(list);
  const ladder = area === 'Deen' ? PRAYER_MILESTONES : HABIT_MILESTONES;
  const next = ladder.find((d) => !earned.has(d));
  if (!next) return 'Every milestone earned. MashaAllah';
  return area === 'Deen' ? `Next: ${next}-day streak of all five prayers` : `Next: any habit ${next} days in a row`;
}

/** Trophy cabinet: every milestone across Deen, habits and money. */
export function TrophiesScreen() {
  const navigation = useNavigation();
  const { db, revision } = useDatabase();
  const [trophies, setTrophies] = useState<Trophy[] | null>(null);

  useEffect(() => {
    if (db) void computeTrophies(db).then(setTrophies);
  }, [db, revision]);

  const { level } = levelFor(trophies ?? []);
  const newest = trophies?.[0];

  return (
    <Screen withNav={false} contentClassName="gap-3.5">
      <View className="flex-row items-center justify-between">
        <View className="flex-row items-center gap-3">
          <IconButton accessibilityLabel="Back" onPress={() => navigation.goBack()}>
            <Ionicons name="chevron-back" size={20} color={ng.ink} />
          </IconButton>
          <View>
            <Text accessibilityRole="header" className="font-display text-2xl text-ng-ink">
              Trophy cabinet
            </Text>
            <Muted className="text-xs">Every milestone across the app</Muted>
          </View>
        </View>
        <View className="h-14 w-14 items-center justify-center rounded-2xl bg-ng-amber" accessibilityLabel={`Level ${level}`}>
          <Text style={{ fontFamily: fonts.displayBold, fontSize: 20, lineHeight: 22, color: ng.amberInk }}>L{level}</Text>
          <Text className="font-inter-semibold text-[9px] text-ng-amber-ink">LEVEL</Text>
        </View>
      </View>

      {!trophies ? (
        <ActivityIndicator color={ng.amber} />
      ) : (
        <>
          <View className="flex-row gap-2">
            {TIERS.map((t) => (
              <View key={t} className="flex-1 items-center gap-0.5 rounded-2xl border border-ng-line bg-ng-card py-3">
                <Text style={{ fontFamily: fonts.displayBold, fontSize: 22, color: TIER_STYLE[t].color }}>
                  {trophies.filter((x) => x.tier === t).length}
                </Text>
                <Text className="font-inter text-[11px] text-ng-muted">{t}</Text>
              </View>
            ))}
          </View>

          {newest ? (
            <Card tone="deen" style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
              <View
                className="h-14 w-14 items-center justify-center rounded-full"
                style={{ backgroundColor: TIER_STYLE[newest.tier].color, borderWidth: 4, borderColor: TIER_STYLE[newest.tier].bg }}
              >
                <Ionicons name="trophy" size={24} color={ng.bg} />
              </View>
              <View className="flex-1 gap-0.5">
                <Text className="font-inter text-xs text-ng-amber">Newest · {format(new Date(newest.at), 'd MMM')}</Text>
                <Text className="font-display text-lg text-ng-ink">{newest.name}</Text>
                <Muted className="text-xs">
                  {newest.area} · {newest.detail}
                </Muted>
              </View>
            </Card>
          ) : (
            <Muted className="text-center">Keep praying, logging habits and staying on budget. Trophies show up here.</Muted>
          )}

          <Text className="font-inter-semibold text-xs uppercase tracking-[0.7px] text-ng-muted">By area</Text>
          <View className="gap-2.5">
            {AREAS.map((area) => {
              const list = trophies.filter((t) => inArea(t, area));
              return (
                <View key={area} className="gap-1.5 rounded-[18px] border border-ng-line bg-ng-card px-4 py-3.5">
                  <View className="flex-row items-center justify-between">
                    <Text className="font-inter-semibold text-[15px] text-ng-ink">{area}</Text>
                    <Text className="font-inter-semibold text-[13px]" style={{ color: list.length ? ng.amber : ng.faint }}>
                      {list.length} {list.length === 1 ? 'trophy' : 'trophies'}
                    </Text>
                  </View>
                  {list.length ? (
                    <View className="flex-row flex-wrap gap-1">
                      {list.slice(0, 16).map((t, i) => (
                        <View key={i} className="h-3 w-3 rounded-full" style={{ backgroundColor: TIER_STYLE[t.tier].color }} />
                      ))}
                    </View>
                  ) : null}
                  {list[0] ? <Muted className="text-xs">Latest: {list[0].name}</Muted> : null}
                  <Text className="font-inter text-xs text-ng-emerald">{nextGoal(area, list)}</Text>
                </View>
              );
            })}
          </View>
        </>
      )}
    </Screen>
  );
}
