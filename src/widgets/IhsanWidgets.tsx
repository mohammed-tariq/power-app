import React from 'react';
import { FlexWidget, OverlapWidget, SvgWidget, TextWidget } from 'react-native-android-widget';

import type { DhikrWidgetData, PrayerWidgetData, ScoreWidgetData } from './widgetData';

/** Home-screen widgets in Night Garden colours. Built from the widget library's primitives. */

const BG = '#0D1311';
const CARD = '#151D1A';
const LINE = '#26322D';
const INK = '#ECF2EE';
const MUTED = '#9AA8A1';
const EMERALD = '#3DD68C';
const AMBER = '#F2B544';
const AMBER_INK = '#1A1406';

export const ASK_URI = 'ihsan://ask';

const root = { height: 'match_parent' as const, width: 'match_parent' as const, backgroundColor: BG as `#${string}`, borderRadius: 24 };

// ── Next prayer ──────────────────────────────────────────────────────────

export function PrayerWidget({ data }: { data: PrayerWidgetData | null }) {
  if (!data) return <Loading label="Prayer times" />;
  const { next, pending, prayers } = data;
  return (
    <FlexWidget clickAction="OPEN_APP" accessibilityLabel="Next prayer" style={{ ...root, padding: 14, flexDirection: 'column', justifyContent: 'space-between' }}>
      <FlexWidget style={{ width: 'match_parent', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <FlexWidget style={{ flexDirection: 'column' }}>
          <TextWidget text="NEXT PRAYER" style={{ fontSize: 10, color: AMBER, letterSpacing: 0.1, fontWeight: '600' }} />
          <TextWidget text={next ? next.name : 'All done'} style={{ fontSize: 24, color: INK, fontWeight: '700' }} />
          <TextWidget
            text={next ? `${next.time}${next.tomorrow ? ' tomorrow' : ''} · in ${next.countdown}` : 'Rest well'}
            style={{ fontSize: 12, color: MUTED }}
          />
        </FlexWidget>
        {pending ? (
          <FlexWidget
            clickAction="MARK_PRAYED"
            clickActionData={{ key: pending.key }}
            accessibilityLabel={`Mark ${pending.name} prayed`}
            style={{ backgroundColor: AMBER, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 10 }}
          >
            <TextWidget text={`Mark ${pending.name}`} style={{ fontSize: 13, color: AMBER_INK, fontWeight: '700' }} />
          </FlexWidget>
        ) : null}
      </FlexWidget>
      <FlexWidget style={{ width: 'match_parent', flexDirection: 'row', flexGap: 6 }}>
        {prayers.map((p) => (
          <FlexWidget
            key={p.key}
            clickAction={p.due && !p.prayed ? 'MARK_PRAYED' : 'OPEN_APP'}
            clickActionData={{ key: p.key }}
            style={{
              flex: 1,
              height: 46,
              borderRadius: 12,
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: (p.prayed ? EMERALD : CARD) as `#${string}`,
              borderWidth: p.isNext ? 1.5 : 1,
              borderColor: (p.isNext ? AMBER : p.prayed ? EMERALD : LINE) as `#${string}`,
            }}
          >
            <TextWidget text={p.short} style={{ fontSize: 11, fontWeight: '700', color: (p.prayed ? BG : p.isNext ? AMBER : MUTED) as `#${string}` }} />
            <TextWidget text={p.time} style={{ fontSize: 10, color: (p.prayed ? BG : p.isNext ? AMBER : MUTED) as `#${string}` }} />
          </FlexWidget>
        ))}
      </FlexWidget>
    </FlexWidget>
  );
}

// ── Ask AI ───────────────────────────────────────────────────────────────

const SPARKLE = `<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" fill="${BG}"/><path d="M18.5 15.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z" fill="${BG}"/></svg>`;

export function AskWidget() {
  return (
    <FlexWidget
      clickAction="OPEN_URI"
      clickActionData={{ uri: ASK_URI }}
      accessibilityLabel="Ask Ihsan"
      style={{ ...root, borderRadius: 28, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', flexGap: 10 }}
    >
      <FlexWidget style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: EMERALD, alignItems: 'center', justifyContent: 'center' }}>
        <SvgWidget svg={SPARKLE} style={{ width: 22, height: 22 }} />
      </FlexWidget>
      <FlexWidget style={{ flex: 1, flexDirection: 'column' }}>
        <TextWidget text="Ask Ihsan" style={{ fontSize: 14, color: INK, fontWeight: '600' }} />
        <TextWidget text="Log an expense, add a task, ask anything" style={{ fontSize: 11, color: MUTED }} maxLines={1} truncate="END" />
      </FlexWidget>
    </FlexWidget>
  );
}

// ── Daily score ──────────────────────────────────────────────────────────

function ring(score: number) {
  const r = 34;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(1, score / 100));
  return `<svg viewBox="0 0 84 84" xmlns="http://www.w3.org/2000/svg"><circle cx="42" cy="42" r="${r}" fill="none" stroke="${LINE}" stroke-width="8"/>${
    pct > 0
      ? `<circle cx="42" cy="42" r="${r}" fill="none" stroke="${EMERALD}" stroke-width="8" stroke-linecap="round" stroke-dasharray="${(c * pct).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 42 42)"/>`
      : ''
  }</svg>`;
}

export function ScoreWidget({ data }: { data: ScoreWidgetData | null }) {
  if (!data) return <Loading label="Daily score" />;
  const line = (label: string, v: string) => (
    <FlexWidget style={{ width: 'match_parent', flexDirection: 'row', justifyContent: 'space-between' }}>
      <TextWidget text={label} style={{ fontSize: 11, color: MUTED }} />
      <TextWidget text={v} style={{ fontSize: 11, color: INK, fontWeight: '600' }} />
    </FlexWidget>
  );
  return (
    <FlexWidget clickAction="OPEN_APP" accessibilityLabel={`Daily score ${data.score} of 100`} style={{ ...root, padding: 12, flexDirection: 'column', alignItems: 'center', justifyContent: 'center', flexGap: 4 }}>
      <OverlapWidget style={{ width: 72, height: 72 }}>
        <SvgWidget svg={ring(data.score)} style={{ width: 72, height: 72 }} />
        <FlexWidget style={{ width: 72, height: 72, flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
          <TextWidget text={String(data.score)} style={{ fontSize: 22, color: INK, fontWeight: '700' }} />
          <TextWidget text="of 100" style={{ fontSize: 9, color: MUTED }} />
        </FlexWidget>
      </OverlapWidget>
      {line('Prayers', `${data.prayers}/5`)}
      {line('Habits', `${data.habits[0]}/${data.habits[1]}`)}
      {line('Tasks', `${data.tasks[0]}/${data.tasks[1]}`)}
    </FlexWidget>
  );
}

// ── Dhikr counter ────────────────────────────────────────────────────────

export function DhikrWidget({ data }: { data: DhikrWidgetData | null }) {
  if (!data) return <Loading label="Dhikr" />;
  const { state, item } = data;
  return (
    <FlexWidget style={{ ...root, backgroundColor: '#1C1A10', padding: 10, flexDirection: 'column', alignItems: 'center', justifyContent: 'center', flexGap: 6 }}>
      <FlexWidget
        clickAction="DHIKR_TAP"
        accessibilityLabel={`Count one ${item.label}. ${state.count} of ${item.target}`}
        style={{ width: 96, height: 96, borderRadius: 48, backgroundColor: AMBER, flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}
      >
        <TextWidget text={String(state.count)} style={{ fontSize: 34, color: AMBER_INK, fontWeight: '700' }} />
        <TextWidget text={`of ${item.target}`} style={{ fontSize: 11, color: AMBER_INK, fontWeight: '600' }} />
      </FlexWidget>
      <FlexWidget clickAction="DHIKR_NEXT" accessibilityLabel="Next dhikr" style={{ flexDirection: 'row', alignItems: 'center', flexGap: 4, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 10, borderWidth: 1, borderColor: '#3A3320' }}>
        <TextWidget text={item.label} style={{ fontSize: 12, color: AMBER, fontWeight: '600' }} maxLines={1} truncate="END" />
        <TextWidget text="›" style={{ fontSize: 14, color: AMBER, fontWeight: '700' }} />
      </FlexWidget>
      <TextWidget text={`${state.todayTotal} today`} style={{ fontSize: 10, color: MUTED }} />
    </FlexWidget>
  );
}

function Loading({ label }: { label: string }) {
  return (
    <FlexWidget clickAction="OPEN_APP" style={{ ...root, alignItems: 'center', justifyContent: 'center' }}>
      <TextWidget text={label} style={{ fontSize: 13, color: MUTED }} />
    </FlexWidget>
  );
}
