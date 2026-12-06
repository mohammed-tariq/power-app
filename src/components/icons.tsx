/** Stroke icons drawn in the v2 design (where Ionicons has no close match). */
import React from 'react';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

type P = { color: string; size?: number; strokeWidth?: number };

export const FlameIcon = ({ color, size = 20, strokeWidth = 1.8 }: P) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
    <Path d="M12 3c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2.5 1.5-4 2.5-5 0 2 1 3 2 3 0-3-1-5.5.5-8z" />
  </Svg>
);

export const BeadsIcon = ({ color, size = 22, strokeWidth = 1.8 }: P) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round">
    <Circle cx={12} cy={5} r={2} />
    <Circle cx={6} cy={10} r={2} />
    <Circle cx={7.5} cy={17} r={2} />
    <Circle cx={16.5} cy={17} r={2} />
    <Circle cx={18} cy={10} r={2} />
  </Svg>
);

export const TimerIcon = ({ color, size = 22, strokeWidth = 1.8 }: P) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round">
    <Circle cx={12} cy={13} r={8} />
    <Path d="M12 9v4l2.5 2M9 2h6" />
  </Svg>
);

export const WalletIcon = ({ color, size = 22, strokeWidth = 1.8 }: P) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round">
    <Rect x={3} y={6} width={18} height={13} rx={3} />
    <Path d="M16 12.5h2M3 9.5h18" />
  </Svg>
);

export const NoteIcon = ({ color, size = 22, strokeWidth = 1.8 }: P) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
    <Path d="M5 4h10l4 4v12H5z" />
    <Path d="M9 12h6M9 16h4" />
  </Svg>
);

export const CheckIcon = ({ color, size = 14, strokeWidth = 3 }: P) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
    <Path d="M5 12.5l4.5 4.5L19 7.5" />
  </Svg>
);

export const ChevronRightIcon = ({ color, size = 22, strokeWidth = 2 }: P) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
    <Path d="M9 6l6 6-6 6" />
  </Svg>
);
