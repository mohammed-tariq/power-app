import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LayoutChangeEvent, PanResponder, Pressable, Text, View } from 'react-native';
import Svg, { Polyline } from 'react-native-svg';

/** Serialized sketch: array of stroke strings "x,y x,y ..." in local layout coordinates. */
export type SketchData = { strokes: string[] };

type Props = {
  initial?: SketchData | null;
  onChange: (data: SketchData) => void;
  /** View-only: no drawing or clear (e.g. task detail). */
  readOnly?: boolean;
};

/**
 * Minimal finger sketch using PanResponder + SVG polylines.
 * RN has no DOM canvas; we record points in the view's coordinate space and persist JSON.
 */
export function SketchPad({ initial, onChange, readOnly = false }: Props) {
  const [strokes, setStrokes] = useState<string[]>(initial?.strokes ?? []);
  const currentStroke = useRef<string[]>([]);
  const [layout, setLayout] = useState({ w: 300, h: 200 });

  const clear = () => {
    setStrokes([]);
    onChange({ strokes: [] });
  };

  const panResponder = useMemo(
    () =>
      readOnly
        ? null
        : PanResponder.create({
            onStartShouldSetPanResponder: () => true,
            onMoveShouldSetPanResponder: () => true,
            onPanResponderGrant: (evt) => {
              const { locationX, locationY } = evt.nativeEvent;
              currentStroke.current = [`${locationX.toFixed(1)},${locationY.toFixed(1)}`];
            },
            onPanResponderMove: (evt) => {
              const { locationX, locationY } = evt.nativeEvent;
              currentStroke.current.push(`${locationX.toFixed(1)},${locationY.toFixed(1)}`);
            },
            onPanResponderRelease: () => {
              const joined = currentStroke.current.join(' ');
              currentStroke.current = [];
              if (joined.length > 2) {
                setStrokes((prev) => {
                  const next = [...prev, joined];
                  onChange({ strokes: next });
                  return next;
                });
              }
            },
          }),
    [onChange, readOnly],
  );

  const onLayout = useCallback((e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setLayout({ w: width, h: height });
  }, []);

  useEffect(() => {
    if (readOnly) setStrokes(initial?.strokes ?? []);
  }, [readOnly, initial]);

  return (
    <View className="rounded-2xl border border-ink-faint/30 bg-surface-muted overflow-hidden">
      <View
        className="h-48 w-full"
        onLayout={onLayout}
        {...(readOnly ? {} : panResponder?.panHandlers ?? {})}
      >
        <Svg width={layout.w} height={layout.h}>
          {strokes.map((s, i) => (
            <Polyline
              key={i}
              points={s}
              fill="none"
              stroke="#1B4332"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ))}
        </Svg>
      </View>
      {!readOnly ? (
        <Pressable
          onPress={clear}
          className="border-t border-ink-faint/20 bg-white/80 py-2 active:bg-accent-soft/10"
        >
          <Text className="text-center text-sm text-accent-dark">Clear sketch</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
