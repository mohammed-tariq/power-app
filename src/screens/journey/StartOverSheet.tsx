import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { addDays, format, parseISO } from 'date-fns';

import { Button, Muted } from '../../components/ui';
import { DateField, Sheet } from '../../components/ui/kit';
import { useDatabase } from '../../context/DatabaseContext';
import { resetJourney } from '../../db/journeyRepos';
import { dayKey } from '../../journey/engine';
import { ng } from '../../theme/nightGarden';

type When = 'today' | 'tomorrow' | 'pick';

/**
 * Start the journey over (e.g. after trying things out): pick the first day, then confirm once.
 * Clears nights, weeks, taps, ticked tasks and level-ups; the ladders and the salah log stay.
 */
export function StartOverSheet({ visible, onClose, onDone }: { visible: boolean; onClose: () => void; onDone: (day: string) => void }) {
  const { db, bump } = useDatabase();
  const today = dayKey(new Date());
  const [when, setWhen] = useState<When>('today');
  const [picked, setPicked] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const day = when === 'today' ? today : when === 'tomorrow' ? dayKey(addDays(new Date(), 1)) : picked;

  const close = () => {
    setConfirming(false);
    onClose();
  };

  const go = async () => {
    if (!db || !day) return;
    await resetJourney(db, day);
    bump();
    setConfirming(false);
    onDone(day);
  };

  return (
    <Sheet visible={visible} onClose={close}>
      <Text className="font-display text-2xl text-ng-ink">Start over</Text>
      <Muted>
        Clears every night, week, tap, ticked task and level-up, and puts all 8 areas back at camp 1. Your ladders and your prayer log stay.
      </Muted>

      <Text className="font-inter-semibold text-[13px] text-ng-muted">First day</Text>
      <View className="flex-row gap-2">
        {(
          [
            ['today', 'Today'],
            ['tomorrow', 'Tomorrow'],
            ['pick', 'Pick a date'],
          ] as [When, string][]
        ).map(([v, label]) => (
          <Pressable
            key={v}
            accessibilityRole="button"
            accessibilityState={{ selected: when === v }}
            onPress={() => {
              setWhen(v);
              setConfirming(false);
            }}
            className="h-10 flex-1 items-center justify-center rounded-xl"
            style={{ borderWidth: 1, borderColor: when === v ? ng.ink : ng.lineStrong, backgroundColor: when === v ? ng.ink : 'transparent' }}
          >
            <Text className="font-inter-semibold text-[13px]" style={{ color: when === v ? ng.bg : ng.muted }}>
              {label}
            </Text>
          </Pressable>
        ))}
      </View>
      {when === 'pick' ? <DateField label="Start on" value={picked} onChange={setPicked} /> : null}

      {!confirming ? (
        <Button
          label={day ? `Start over from ${format(parseISO(day), 'EEE d MMM')}` : 'Pick a date first'}
          variant="amber"
          onPress={() => day && setConfirming(true)}
        />
      ) : (
        <View className="gap-2.5 rounded-2xl border border-ng-amber-line bg-[#2A2410] p-3.5">
          <Text className="font-inter text-[14px] text-ng-ink">
            This can't be undone. Clear it all and start on {day ? format(parseISO(day), 'd MMMM') : ''}?
          </Text>
          <View className="flex-row gap-2">
            <Button label="Cancel" variant="subtle" className="flex-1" onPress={() => setConfirming(false)} />
            <Button label="Yes, start over" variant="amber" className="flex-1" onPress={() => void go()} />
          </View>
        </View>
      )}
    </Sheet>
  );
}
