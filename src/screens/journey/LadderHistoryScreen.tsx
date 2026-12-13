import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { format, isToday, isYesterday } from 'date-fns';

import { Card, Muted, Screen } from '../../components/ui';
import { StackHeader } from '../../components/ui/kit';
import { useDatabase } from '../../context/DatabaseContext';
import { canUndo, getLadderEdits, undoLadderEdit, type LadderEditRow } from '../../db/ladderRepos';
import { areaColor, areaName } from '../../journey/areas';
import { ng } from '../../theme/nightGarden';

const when = (t: number) => (isToday(t) ? `today ${format(t, 'h:mm a')}` : isYesterday(t) ? 'yesterday' : format(t, 'd MMM'));

/** Every ladder change, newest first, each with Undo. */
export function LadderHistoryScreen() {
  const { db, revision, bump } = useDatabase();
  const [edits, setEdits] = useState<LadderEditRow[] | null>(null);

  const load = useCallback(async () => {
    if (db) setEdits(await getLadderEdits(db));
  }, [db]);
  useEffect(() => {
    void load();
  }, [load, revision]);

  const undo = async (e: LadderEditRow) => {
    if (!db) return;
    await undoLadderEdit(db, e);
    bump();
  };

  return (
    <Screen withNav={false}>
      <StackHeader title="Ladder history" subtitle="Every change, newest first" />
      {edits && !edits.length ? <Muted>No changes yet. Edit a ladder from any area's page.</Muted> : null}
      {edits?.length ? (
        <Card style={{ gap: 0, paddingVertical: 6 }}>
          {edits.map((e, i) => (
            <View key={e.id} className="gap-0.5 py-3" style={{ borderTopWidth: i === 0 ? 0 : 1, borderTopColor: ng.line }}>
              <View className="flex-row items-center gap-2">
                <View className="h-2 w-2 rounded-full" style={{ backgroundColor: areaColor(e.area) }} />
                <Text className="flex-1 font-inter-semibold text-[13.5px] text-ng-ink">{areaName(e.area)}</Text>
                {canUndo(e, edits) ? (
                  <Pressable accessibilityRole="button" accessibilityLabel={`Undo: ${e.summary}`} onPress={() => void undo(e)} hitSlop={8}>
                    <Text className="font-inter-semibold text-[13px] text-ng-emerald">Undo</Text>
                  </Pressable>
                ) : (
                  <Text className="font-inter text-[12px] text-ng-faint">{e.undone_at ? 'Undone' : ''}</Text>
                )}
              </View>
              <Text className="font-inter text-[13px] text-ng-muted">{e.summary}</Text>
              <Text className="font-inter text-[11.5px] text-ng-faint">{when(e.at)}</Text>
            </View>
          ))}
        </Card>
      ) : null}
      <Muted className="text-xs">Undo puts it back exactly as it was. Nights and weeks you've logged never change.</Muted>
    </Screen>
  );
}
