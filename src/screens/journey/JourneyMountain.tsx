import React from 'react';
import Svg, { Circle, Line, Path, Text as SvgText } from 'react-native-svg';

import { areaColor } from '../../journey/areas';
import { CAMPS } from '../../journey/engine';
import type { AreaKey } from '../../journey/types';
import { ng } from '../../theme/nightGarden';

/** 15 camps up one mountain, with a small flag for each area at the camp it has reached. */
export function JourneyMountain({ camps, height = 128 }: { camps: { area: AreaKey; camp: number }[]; height?: number }) {
  const pts = Array.from({ length: CAMPS }, (_, i) => ({ x: 22 + i * 22, y: 118 - i * 7.6 }));
  const byCamp = new Map<number, AreaKey[]>();
  for (const c of camps) byCamp.set(c.camp, [...(byCamp.get(c.camp) ?? []), c.area]);
  return (
    <Svg viewBox="0 0 358 128" width="100%" height={height}>
      <Path d="M0 128 L116 34 L162 64 L232 8 L358 128 Z" fill="#17231F" />
      <Path d="M232 8 L252 32 L242 30 L232 40 L221 29 L212 33 Z" fill={ng.line} />
      {pts.map((p, i) => (
        <Circle key={i} cx={p.x} cy={p.y} r={2.6} fill={ng.lineStrong} />
      ))}
      {[...byCamp.entries()].flatMap(([camp, areas]) => {
        const p = pts[Math.min(CAMPS, Math.max(1, camp)) - 1]!;
        return areas.map((a, k) => {
          // Up to three flags side by side, then another row above.
          const x = p.x - 9 + (k % 3) * 9;
          const y = p.y - 13 - Math.floor(k / 3) * 10;
          const c = areaColor(a);
          return [
            <Line key={`${a}-pole`} x1={x} y1={y} x2={x} y2={y + 10} stroke={c} strokeWidth={1.5} />,
            <Path key={`${a}-flag`} d={`M${x} ${y} L${x + 7} ${y + 2.5} L${x} ${y + 5} Z`} fill={c} />,
          ];
        });
      })}
      <SvgText x={340} y={34} textAnchor="end" fill={ng.faint} fontSize={10}>
        legend
      </SvgText>
    </Svg>
  );
}
