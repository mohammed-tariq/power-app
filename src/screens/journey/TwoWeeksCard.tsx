import React, { useEffect, useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { format, parseISO } from 'date-fns';

import { Card, Muted } from '../../components/ui';
import { useDatabase } from '../../context/DatabaseContext';
import { loadStandingLogs, standingOf, type Standing, type StandingLogs } from '../../journey/standing';
import type { Journey } from '../../journey/useJourney';
import { fonts, ng } from '../../theme/nightGarden';

/**
 * Journey's "last two weeks": one square per day (kept, slipped, or the comeback after a slip), what
 * the slips were, and one line on what today means. Slips sit next to the comebacks on purpose:
 * honest, and the way back is always the next night.
 */
export function TwoWeeksCard({ journey }: { journey: Journey }) {
  const { db, revision } = useDatabase();
  const [logs, setLogs] = useState<StandingLogs | null>(null);

  useEffect(() => {
    if (!db) return;
    loadStandingLogs(db)
      .then(setLogs)
      .catch((e) => console.warn('[two weeks]', e));
  }, [db, revision]);

  const f = useMemo(() => (logs ? standingOf(journey, logs).falls : null), [journey, logs]);
  if (journey.startDay || !f || !f.days.length) return null;

  const why = [
    { n: f.prayers, label: 'prayers missed' },
    { n: f.cigs, label: 'over the cigarette limit' },
    { n: f.pmo, label: 'PMO slip' },
  ].filter((x) => x.n);

  return (
    <Card style={{ gap: 12 }}>
      <View className="flex-row items-baseline justify-between">
        <Muted className="text-xs uppercase tracking-[1px]">Last two weeks</Muted>
        <Text className="font-inter text-[12.5px]">
          <Text style={{ color: f.falls ? ng.amber : ng.emerald }}>{f.falls ? `${f.falls} slipped` : 'No slips'}</Text>
          {f.comebacks ? <Text style={{ color: ng.emerald }}>{` · ${f.comebacks} comeback${f.comebacks === 1 ? '' : 's'}`}</Text> : null}
        </Text>
      </View>

      <View className="flex-row gap-[3px]" accessibilityLabel={`${f.days.length} days: ${f.falls} slipped, ${f.comebacks} comebacks`}>
        {f.days.map((d) => (
          <View key={d.day} className="flex-1 items-center gap-1">
            <View
              className="aspect-square w-full rounded-[5px] items-center justify-center"
              style={
                d.fall
                  ? { backgroundColor: '#3A2E12', borderWidth: 1, borderColor: ng.amber }
                  : d.comeback
                    ? { backgroundColor: ng.emerald }
                    : { backgroundColor: '#173326', borderWidth: 1, borderColor: '#24503B' }
              }
            >
              {d.comeback ? <Text style={{ fontFamily: fonts.interSemibold, fontSize: 9, color: ng.bg }}>↑</Text> : null}
            </View>
            <Text style={{ fontFamily: fonts.inter, fontSize: 9, color: ng.faint }}>{format(parseISO(d.day), 'EEEEE')}</Text>
          </View>
        ))}
      </View>

      <View className="flex-row flex-wrap gap-x-3 gap-y-1">
        <Legend color="#173326" border="#24503B" label="Kept" />
        <Legend color="#3A2E12" border={ng.amber} label="Slipped" />
        <Legend color={ng.emerald} label="Comeback" />
      </View>

      {why.length ? (
        <View className="flex-row flex-wrap gap-2">
          {why.map((x) => (
            <View key={x.label} className="rounded-full border border-ng-amber-line px-2.5 py-1">
              <Text className="font-inter text-[12px] text-ng-ink">
                <Text style={{ color: ng.amber }}>{x.n}</Text> {x.label}
              </Text>
            </View>
          ))}
        </View>
      ) : null}

      <Text className="font-inter text-[13px] leading-[19px] text-ng-muted">{nudge(f)}</Text>
    </Card>
  );
}

function Legend({ color, border, label }: { color: string; border?: string; label: string }) {
  return (
    <View className="flex-row items-center gap-1.5">
      <View className="h-2.5 w-2.5 rounded-[3px]" style={{ backgroundColor: color, borderWidth: border ? 1 : 0, borderColor: border }} />
      <Text className="font-inter text-[11px] text-ng-faint">{label}</Text>
    </View>
  );
}

function nudge(f: Standing['falls']): string {
  if (!f.falls) return 'Prayers, cigarettes and PMO all kept. Keep it going tonight.';
  if (f.lastWasFall) return 'Yesterday slipped, so today is your comeback. The basics are enough.';
  if (f.twiceInARow) return 'Two days in a row slipped once. Today is a fresh start.';
  return 'You never slipped twice in a row.';
}
