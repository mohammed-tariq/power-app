import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import Svg, { Circle, Path, Text as SvgText } from 'react-native-svg';

import { Card, Muted, ProgressBar, Screen } from '../../components/ui';
import { StackHeader } from '../../components/ui/kit';
import { useDatabase } from '../../context/DatabaseContext';
import { setMilestoneDone } from '../../db/journeyRepos';
import { areaColor, areaName } from '../../journey/areas';
import { CAMPS, currentLine, dayKey, milestonesAt, waitOf } from '../../journey/engine';
import type { JourneyItemRow } from '../../journey/types';
import { useJourney } from '../../journey/useJourney';
import type { RootStackParamList } from '../../navigation/RootNavigator';
import { AddItemSheet, ItemEditSheet, LadderEditList } from './LadderEditor';
import { fonts, ng } from '../../theme/nightGarden';

type Props = NativeStackScreenProps<RootStackParamList, 'JourneyArea'>;

const strip = (t: string) => t.replace(/^(Daily|Night|This week|Weekly|Monthly): /, '');

/** One area: its mountain, the current camp, what moves you to the next, and the whole ladder. */
export function JourneyAreaScreen({ route, navigation }: Props) {
  const { area } = route.params;
  const { db, bump } = useDatabase();
  const { journey } = useJourney();
  const [showAll, setShowAll] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editItem, setEditItem] = useState<JourneyItemRow | null>(null);
  const [addAt, setAddAt] = useState<number | null>(null);
  const st = journey?.states.find((s) => s.area.area === area);
  if (!journey || !st) return <Screen withNav={false}>{null}</Screen>;

  const color = areaColor(area);
  const camp = st.area.camp;
  const items = journey.data.items.filter((i) => i.area === area);
  const next = camp < CAMPS ? { line: currentLine(items, camp + 1), ms: milestonesAt(items, camp + 1) } : null;
  const unit = st.progress.unit;
  const today = dayKey(new Date());
  /** A dated wait (a move date, a booked procedure) can't be ticked before its day; a doctor's yes can. */
  const lockedUntil = (m: JourneyItemRow) => {
    const w = waitOf(m);
    return w?.until && today < w.until && !m.done_at ? w.until : null;
  };
  const toggle = (m: JourneyItemRow) => {
    if (!db || lockedUntil(m)) return;
    void setMilestoneDone(db, m.id, !m.done_at).then(bump);
  };

  return (
    <Screen withNav={false}>
      <StackHeader
        title={areaName(area)}
        subtitle={editing ? 'Editing · every change can be undone' : `Camp ${camp} of ${CAMPS}${camp === CAMPS ? ' · legend' : ''}`}
        right={
          <Pressable
            accessibilityRole="button"
            onPress={() => setEditing((v) => !v)}
            className="rounded-[10px] px-3 py-1.5"
            style={{ backgroundColor: editing ? ng.emerald : 'transparent', borderWidth: editing ? 0 : 1, borderColor: ng.lineStrong }}
          >
            <Text className="font-inter-semibold text-[13px]" style={{ color: editing ? ng.bg : ng.muted }}>
              {editing ? 'Done' : 'Edit'}
            </Text>
          </Pressable>
        }
      />

      {editing ? (
        <>
          <LadderEditList items={items} camp={camp} color={color} onEdit={setEditItem} onAdd={setAddAt} />
          <Pressable accessibilityRole="button" onPress={() => navigation.navigate('LadderHistory')} className="items-center py-1">
            <Text className="font-inter-semibold text-[13px] text-ng-muted">Ladder history ›</Text>
          </Pressable>
          <ItemEditSheet item={editItem} cadence={st.area.cadence} onClose={() => setEditItem(null)} />
          <AddItemSheet area={area} level={addAt} onClose={() => setAddAt(null)} />
        </>
      ) : (
        <>

      <Card className="overflow-hidden p-0">
        <Mountain camp={camp} color={color} />
      </Card>

      <Card>
        <Muted className="text-xs uppercase tracking-[1px]">{camp < CAMPS ? `To reach camp ${camp + 1}` : 'Hold it all'}</Muted>
        {st.season ? <Text className="font-inter-semibold text-[13px] text-ng-amber">{st.season.name}: {st.season.line}</Text> : null}
        <Text className="font-inter text-[15px] text-ng-ink">{st.lineText || '—'}</Text>
        {st.line?.hard ? <Muted className="text-xs">Hard {unit === 'nights' ? 'day' : 'week'}: {st.line.hard}</Muted> : null}
        <View className="flex-row justify-between">
          <Muted className="text-xs">
            {st.progress.counted} of {st.progress.need} {unit} kept
          </Muted>
          <Muted className="text-xs">{st.gateMet ? 'Done' : `${st.left} to go`}</Muted>
        </View>
        <ProgressBar value={st.progress.counted / st.progress.need} color={color} height={6} />
        {st.rhythms.map((r) => (
          <Muted key={r.id} className="text-xs">
            {strip(r.text)}
          </Muted>
        ))}
        {st.milestones.map((m) => {
          const wait = waitOf(m);
          return (
            <Pressable
              key={m.id}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: !!m.done_at }}
              onPress={() => toggle(m)}
              className="flex-row items-start gap-3 border-t border-ng-line pt-2.5"
            >
              <View
                className="mt-0.5 h-5 w-5 items-center justify-center rounded-md border-[1.5px]"
                style={{ borderColor: color, backgroundColor: m.done_at ? color : 'transparent' }}
              >
                {m.done_at ? <Text style={{ color: ng.bg, fontSize: 12, fontFamily: fonts.interSemibold }}>✓</Text> : null}
              </View>
              <View className="flex-1">
                <Text className={`font-inter text-[14px] ${m.done_at ? 'text-ng-faint line-through' : 'text-ng-ink'}`}>{m.text}</Text>
                {wait && !m.done_at ? <Muted className="text-xs text-ng-amber">Waiting: {wait.why}{lockedUntil(m) ? ' · can be ticked from then' : ''}</Muted> : null}
              </View>
            </Pressable>
          );
        })}
        {st.waiting ? (
          <Muted className="text-xs">Your {unit} are done. This camp opens when: {st.waiting.wait.why}. Nothing else waits for it.</Muted>
        ) : null}
      </Card>

      {next ? (
        <Card>
          <Muted className="text-xs uppercase tracking-[1px]">At camp {camp + 1} you'll get</Muted>
          <Text className="font-inter text-[14px] text-ng-muted">
            {[next.line && next.line.level === camp + 1 ? strip(next.line.text) : null, ...next.ms.map((m) => m.text)].filter(Boolean).join(' · ') ||
              'The same line, kept for longer'}
          </Text>
        </Card>
      ) : null}

      <Pressable onPress={() => setShowAll((v) => !v)} className="items-center py-1">
        <Text className="font-inter-semibold text-[13px] text-ng-emerald">{showAll ? 'Hide the full ladder' : 'See all 15 camps'}</Text>
      </Pressable>
      {showAll ? (
        <Muted className="text-xs">◇ a task to do once (tap to tick) · a line starting with + adds to the camp before</Muted>
      ) : null}
      {showAll
        ? Array.from({ length: CAMPS }, (_, i) => i + 1).map((lvl) => {
            const at = items.filter((it) => it.level === lvl);
            if (!at.length) return null;
            return (
              <View key={lvl} className="flex-row gap-3" style={{ opacity: lvl < camp ? 0.55 : 1 }}>
                <Text style={{ width: 26, fontFamily: fonts.displayBold, fontSize: 15, color: lvl === camp ? color : ng.muted }}>{lvl}</Text>
                <View className="flex-1 gap-0.5 border-b border-ng-line pb-2">
                  {at.map((it) =>
                    it.kind === 'milestone' ? (
                      <Pressable key={it.id} accessibilityRole="checkbox" accessibilityState={{ checked: !!it.done_at }} onPress={() => toggle(it)} hitSlop={4}>
                        <Text className={`font-inter text-[13px] ${it.done_at ? 'text-ng-faint line-through' : 'text-ng-ink'}`}>
                          {it.done_at ? '◆ ' : '◇ '}
                          {it.text}
                        </Text>
                      </Pressable>
                    ) : (
                      <Text key={it.id} className="font-inter text-[13px] text-ng-ink">
                        {strip(it.text)}
                      </Text>
                    ),
                  )}
                </View>
              </View>
            );
          })
        : null}
        </>
      )}
    </Screen>
  );
}

/** 15 camps up a mountain; climbed camps in the area colour, the current one ringed. */
function Mountain({ camp, color }: { camp: number; color: string }) {
  const pts = Array.from({ length: CAMPS }, (_, i) => ({ x: 26 + i * 21.5, y: 160 - i * 9.6 }));
  return (
    <Svg viewBox="0 0 358 175" width="100%" height={175}>
      <Path d="M0 175 L120 42 L170 82 L236 12 L358 175 Z" fill="#17231F" />
      <Path d="M236 12 L262 46 L247 42 L236 55 L222 40 L212 44 Z" fill={ng.line} />
      {pts.map((p, i) => {
        const n = i + 1;
        const here = n === camp;
        return <Circle key={n} cx={p.x} cy={p.y} r={here ? 7 : 4} fill={n < camp ? color : here ? ng.ink : ng.lineStrong} stroke={here ? color : 'none'} strokeWidth={3} />;
      })}
      <SvgText x={340} y={22} textAnchor="end" fill={ng.muted} fontSize={11}>
        15 · legend
      </SvgText>
    </Svg>
  );
}
