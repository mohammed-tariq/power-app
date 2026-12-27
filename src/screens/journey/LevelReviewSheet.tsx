import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';

import { showToast } from '../../components/Dialog';
import { Button, Muted } from '../../components/ui';
import { Sheet } from '../../components/ui/kit';
import { useDatabase } from '../../context/DatabaseContext';
import { aiErrorMessage } from '../../ai/client';
import { areaColor, areaName } from '../../journey/areas';
import { applyProposals, reviewLevel, type AreaResult, type LevelReview } from '../../journey/levelReview';
import type { JourneyItemRow } from '../../journey/types';
import { fonts, ng } from '../../theme/nightGarden';

const VERDICT: Record<string, { label: string; color: string }> = {
  great: { label: 'Did great', color: ng.emerald },
  steady: { label: 'Steady', color: ng.muted },
  struggled: { label: 'Found it hard', color: ng.amber },
};

/**
 * After moving up: how each area went over the level just finished, and the AI's suggested changes to the
 * new level (one per area at most). Ticked ones are applied as ladder edits, undoable from Ladder history.
 */
export function LevelReviewSheet({ request, onClose }: { request: { level: number; results: AreaResult[] } | null; onClose: () => void }) {
  const { db, bump } = useDatabase();
  const [review, setReview] = useState<LevelReview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);

  const run = async () => {
    if (!request) return;
    setReview(null);
    setError(null);
    try {
      const r = await reviewLevel(request.results, request.level);
      setReview(r);
      setPicked(new Set(r.proposals.filter((p) => p.change).map((p) => p.area)));
    } catch (e) {
      setError(aiErrorMessage(e));
    }
  };

  useEffect(() => {
    void run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request]);

  const apply = async () => {
    if (!db || !request || !review) return;
    setSaving(true);
    try {
      const items = await db.getAllAsync<JourneyItemRow>('SELECT * FROM journey_items');
      const chosen = review.proposals.filter((p) => p.change && picked.has(p.area));
      const n = await applyProposals(db, items, request.level + 1, chosen);
      bump();
      showToast(n ? `Level ${request.level + 1} updated: ${n} change${n === 1 ? '' : 's'}. Undo any from Ladder history.` : 'Level kept as planned.');
      onClose();
    } catch (e) {
      showToast(aiErrorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const changes = review?.proposals.filter((p) => p.change) ?? [];

  return (
    <Sheet visible={!!request} onClose={onClose}>
      <View className="gap-3">
        <Text className="font-display text-2xl text-ng-ink">How Level {request?.level} went</Text>
        {!review && !error ? (
          <View className="flex-row items-center gap-2 py-3">
            <ActivityIndicator color={ng.emerald} />
            <Muted>Looking at your nights, weeks and prayers…</Muted>
          </View>
        ) : null}
        {error ? (
          <>
            <Muted>{error}</Muted>
            <Button label="Try again" variant="outline" onPress={() => void run()} />
            <Button label="Skip, keep the level as planned" variant="subtle" onPress={onClose} />
          </>
        ) : null}
        {review ? (
          <>
            {review.overall ? <Muted>{review.overall}</Muted> : null}
            {review.proposals.map((p) => {
              const v = VERDICT[p.verdict] ?? VERDICT.steady!;
              const on = picked.has(p.area);
              return (
                <View key={p.area} className="gap-1.5 rounded-2xl p-3" style={{ borderWidth: 1, borderColor: ng.line }}>
                  <View className="flex-row items-center gap-2">
                    <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: areaColor(p.area) }} />
                    <Text className="font-inter-semibold text-[14px] text-ng-ink">{areaName(p.area)}</Text>
                    <Text className="ml-auto font-inter-semibold text-[12px]" style={{ color: v.color }}>
                      {v.label}
                    </Text>
                  </View>
                  <Muted className="text-[13px]">{p.note}</Muted>
                  {p.change ? (
                    <Pressable
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: on }}
                      onPress={() =>
                        setPicked((s) => {
                          const n = new Set(s);
                          if (n.has(p.area)) n.delete(p.area);
                          else n.add(p.area);
                          return n;
                        })
                      }
                      className="mt-1 flex-row items-start gap-2.5 rounded-xl p-2.5"
                      style={{ backgroundColor: on ? ng.emeraldSoft : ng.raised }}
                    >
                      <View
                        className="mt-0.5 h-[18px] w-[18px] items-center justify-center rounded-[5px]"
                        style={{ borderWidth: 1.5, borderColor: on ? ng.emerald : ng.lineStrong, backgroundColor: on ? ng.emerald : 'transparent' }}
                      >
                        {on ? <Text style={{ color: ng.bg, fontSize: 11, fontFamily: fonts.interSemibold }}>✓</Text> : null}
                      </View>
                      <View className="flex-1 gap-0.5">
                        <Text className="font-inter-semibold text-[12px] text-ng-muted">
                          {p.change.type === 'milestone' ? `New task at Level ${(request?.level ?? 0) + 1}` : p.verdict === 'struggled' ? `Lighter Level ${(request?.level ?? 0) + 1}` : `Level ${(request?.level ?? 0) + 1}, raised`}
                        </Text>
                        <Text className="font-inter text-[14px] text-ng-ink">{p.change.text}</Text>
                        {p.change.type === 'line' && p.change.hard ? <Muted className="text-[12px]">Hard day: {p.change.hard}</Muted> : null}
                        <Muted className="text-[12px]">{p.change.why}</Muted>
                      </View>
                    </Pressable>
                  ) : (
                    <Muted className="text-[12px]">Level {(request?.level ?? 0) + 1} stays as planned.</Muted>
                  )}
                </View>
              );
            })}
            {changes.length ? (
              <Button label={saving ? 'Saving…' : picked.size ? `Use ${picked.size} change${picked.size === 1 ? '' : 's'}` : 'Keep everything as planned'} disabled={saving} onPress={() => void apply()} />
            ) : (
              <Button label="Done" onPress={onClose} />
            )}
            {changes.length ? <Muted className="text-center text-xs">Untick anything you don’t want. Every change can be undone from Ladder history.</Muted> : null}
          </>
        ) : null}
      </View>
    </Sheet>
  );
}
