import React from 'react';
import { View } from 'react-native';
import Svg, { Circle, ClipPath, Defs, G, Line, Path, Rect, Text as SvgText } from 'react-native-svg';

import { areaColor, areaLetter } from '../../journey/areas';
import { CAMPS } from '../../journey/engine';
import type { AreaKey } from '../../journey/types';
import { fonts, ng } from '../../theme/nightGarden';

const W = 332;
const H = 190;
const MOUNTAIN = 'M0 190 L60 110 L100 132 L226 12 L332 140 L332 190 Z';
const SKY = '#0F1823';

/** The 15 camps, switching back up the mountain: Foundation 1–5, Build 6–10, Mastery 11–15. */
const CAMP_PTS = [
  [24, 176], [66, 172], [110, 164], [96, 150], [84, 138],
  [120, 122], [170, 112], [182, 96], [160, 86], [180, 72],
  [214, 66], [236, 54], [222, 44], [234, 32], [226, 20],
].map(([x, y]) => ({ x: x!, y: y! }));

/** Each stage is a band across the mountain, between its camps and the next stage's. */
const STAGES = [
  { name: 'Foundation', top: 130, bottom: H, label: { x: 236, y: 160 } },
  { name: 'Build', top: 69, bottom: 130, label: { x: 252, y: 104 } },
  { name: 'Mastery', top: 0, bottom: 69, label: { x: 244, y: 60 } },
];

const STARS = [[112, 18, 1.2], [158, 36, 1], [292, 22, 1.3], [20, 62, 1], [300, 80, 1], [138, 8, 0.9]];

const PATH = `M${CAMP_PTS.map((p) => `${p.x} ${p.y}`).join(' L')}`;
const pathTo = (camp: number) => (camp < 2 ? '' : `M${CAMP_PTS.slice(0, camp).map((p) => `${p.x} ${p.y}`).join(' L')}`);

const BEAD = 6.5;
const PER_ROW = 4;
const STEP = BEAD * 2 + 1;

/**
 * Areas at a camp sit in rows of four just above it, kept inside the picture. A row that would
 * overlap a nearby camp's beads moves up until it's clear.
 */
function placeBeads(byCamp: Map<number, AreaKey[]>): { area: AreaKey; x: number; y: number }[] {
  const placed: { area: AreaKey; x: number; y: number }[] = [];
  const clash = (x: number, y: number) => placed.some((b) => Math.hypot(b.x - x, b.y - y) < STEP - 0.5);
  for (const [camp, areas] of [...byCamp.entries()].sort((a, b) => a[0] - b[0])) {
    const p = CAMP_PTS[camp - 1]!;
    let y = p.y - 13;
    for (let start = 0; start < areas.length; start += PER_ROW) {
      const row = areas.slice(start, start + PER_ROW);
      const span = (row.length - 1) * STEP;
      const left = Math.min(W - BEAD - 2 - span, Math.max(BEAD + 2, p.x - span / 2));
      const xs = row.map((_, i) => left + i * STEP);
      for (let tries = 0; tries < 8 && xs.some((x) => clash(x, y)); tries += 1) y -= STEP;
      row.forEach((area, i) => placed.push({ area, x: xs[i]!, y }));
      y -= STEP;
    }
  }
  return placed;
}

/**
 * Night sky over one mountain cut into three stage bands; the band you're in glows. The trail is lit
 * to the highest camp any area has reached, and each area is a lettered bead at its camp.
 */
export function JourneyMountain({
  camps,
  level,
  onArea,
}: {
  camps: { area: AreaKey; camp: number }[];
  level: number;
  /** Tapping a bead opens that area. */
  onArea?: (area: AreaKey) => void;
}) {
  const clamp = (c: number) => Math.min(CAMPS, Math.max(1, c));
  const low = camps.length ? Math.min(...camps.map((c) => clamp(c.camp))) : 1;
  const high = camps.length ? Math.max(...camps.map((c) => clamp(c.camp))) : 1;
  const stage = level <= 5 ? 0 : level <= 10 ? 1 : 2;
  const byCamp = new Map<number, AreaKey[]>();
  for (const c of camps) byCamp.set(clamp(c.camp), [...(byCamp.get(clamp(c.camp)) ?? []), c.area]);

  return (
    <View style={{ width: '100%', aspectRatio: W / H }}>
      <Svg viewBox={`0 0 ${W} ${H}`} width="100%" height="100%">
        <Defs>
          <ClipPath id="journeyMountain">
            <Path d={MOUNTAIN} />
          </ClipPath>
        </Defs>
        <Rect width={W} height={H} fill={SKY} />
        <Circle cx={50} cy={34} r={13} fill="#F3E3B5" />
        <Circle cx={56} cy={30} r={12} fill={SKY} />
        {STARS.map(([x, y, r], i) => (
          <Circle key={i} cx={x} cy={y} r={r} fill="#C9D3E0" opacity={0.8} />
        ))}

        <G clipPath="url(#journeyMountain)">
          {STAGES.map((s, i) => (
            <Rect key={s.name} y={s.top} width={W} height={s.bottom - s.top} fill={i === stage ? '#1E3A2E' : i < stage ? '#1A2E28' : '#1A2632'} />
          ))}
          {STAGES.slice(0, 2).map((s, i) => (
            <Line
              key={s.name}
              x1={0}
              y1={s.top}
              x2={W}
              y2={s.top}
              stroke={i === stage || i + 1 === stage ? ng.emerald : ng.lineStrong}
              strokeOpacity={i === stage || i + 1 === stage ? 0.35 : 1}
              strokeDasharray="2 3"
            />
          ))}
        </G>
        <Path d="M226 12 L244 33 L235 31 L227 39 L218 30 L209 33 Z" fill="#D5DEE6" opacity={0.85} />
        <Path d="M0 190 L0 174 C60 168 140 182 332 174 L332 190 Z" fill="#14211B" />

        <Path d={PATH} fill="none" stroke={ng.lineStrong} strokeWidth={1.6} strokeDasharray="3 4" strokeLinejoin="round" />
        {high > 1 ? <Path d={pathTo(high)} fill="none" stroke={ng.partial} strokeWidth={3} strokeLinejoin="round" strokeLinecap="round" /> : null}
        {low > 1 ? <Path d={pathTo(low)} fill="none" stroke={ng.emerald} strokeWidth={3} strokeLinejoin="round" strokeLinecap="round" /> : null}
        {CAMP_PTS.map((p, i) => {
          const camp = i + 1;
          const fill = camp <= low ? ng.emerald : camp <= high ? ng.partial : '#2C3A35';
          return <Circle key={camp} cx={p.x} cy={p.y} r={camp === CAMPS ? 4 : 3.4} fill={fill} stroke={SKY} strokeWidth={1} />;
        })}

        {STAGES.map((s, i) => (
          <SvgText key={s.name} x={s.label.x} y={s.label.y} fill={i === stage ? ng.emerald : ng.faint} fontSize={9.5}>
            {i === stage ? `${s.name} · here` : s.name}
          </SvgText>
        ))}
        <Line x1={226} y1={20} x2={226} y2={2} stroke={ng.amber} strokeWidth={1.5} />
        <Path d="M226 2 L238 6 L226 10 Z" fill={ng.amber} />
        <SvgText x={244} y={11} fill={ng.amber} fontSize={10}>
          Summit
        </SvgText>

        {placeBeads(byCamp).map(({ area, x, y }) => (
          <G key={area} onPress={onArea ? () => onArea(area) : undefined}>
            {/* A bigger invisible target than the bead itself. */}
            <Circle cx={x} cy={y} r={BEAD + 3} fill="transparent" />
            <Circle cx={x} cy={y} r={BEAD} fill={areaColor(area)} stroke={SKY} strokeWidth={1.1} />
            <SvgText x={x} y={y + 2.7} textAnchor="middle" fill={ng.bg} fontSize={areaLetter(area).length > 1 ? 6.2 : 7.5} fontFamily={fonts.interSemibold}>
              {areaLetter(area)}
            </SvgText>
          </G>
        ))}
      </Svg>
    </View>
  );
}
