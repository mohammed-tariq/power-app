import React from 'react';
import { FlexWidget, SvgWidget, TextWidget } from 'react-native-android-widget';

import type { DhikrWidgetData, JourneyWidgetData, PrayerWidgetData } from './widgetData';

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

const MIC = `<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><rect x="9" y="3" width="6" height="11" rx="3" fill="${EMERALD}"/><path d="M6 11a6 6 0 0 0 12 0M12 17v4" stroke="${EMERALD}" stroke-width="2" fill="none" stroke-linecap="round"/></svg>`;

export function AskWidget() {
  return (
    <FlexWidget
      clickAction="OPEN_URI"
      clickActionData={{ uri: ASK_URI }}
      accessibilityLabel="Ask Sabr"
      style={{ ...root, borderRadius: 28, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', flexGap: 10 }}
    >
      <FlexWidget style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: EMERALD, alignItems: 'center', justifyContent: 'center' }}>
        <SvgWidget svg={SPARKLE} style={{ width: 22, height: 22 }} />
      </FlexWidget>
      <FlexWidget style={{ flex: 1, flexDirection: 'column' }}>
        <TextWidget text="Ask Sabr" style={{ fontSize: 14, color: INK, fontWeight: '600' }} />
        <TextWidget text="Ask, log or plan in plain words" style={{ fontSize: 11, color: MUTED }} maxLines={1} truncate="END" />
      </FlexWidget>
      <FlexWidget
        clickAction="OPEN_URI"
        clickActionData={{ uri: VOICE_URI }}
        accessibilityLabel="Talk to Sabr"
        style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: CARD, alignItems: 'center', justifyContent: 'center' }}
      >
        <SvgWidget svg={MIC} style={{ width: 20, height: 20 }} />
      </FlexWidget>
    </FlexWidget>
  );
}

// ── Journey ──────────────────────────────────────────────────────────────

export const JOURNEY_URI = 'ihsan://journey';
export const VOICE_URI = 'ihsan://ask?voice=1';

/** Three stage segments; the one you're in fills by levels into it. */
function StageBar({ data, width }: { data: JourneyWidgetData; width: number }) {
  const stages = ['Foundation', 'Build', 'Mastery'] as const;
  const at = stages.indexOf(data.stage);
  const seg = (width - 8) / 3;
  const bars = stages
    .map((_, i) => {
      const x = i * (seg + 4);
      const fill = i < at ? seg : i === at ? (seg * data.intoStage) / 5 : 0;
      return `<rect x="${x}" y="0" width="${seg}" height="6" rx="3" fill="${LINE}"/>${fill ? `<rect x="${x}" y="0" width="${fill}" height="6" rx="3" fill="${EMERALD}"/>` : ''}`;
    })
    .join('');
  return <SvgWidget svg={`<svg viewBox="0 0 ${width} 6" xmlns="http://www.w3.org/2000/svg">${bars}</svg>`} style={{ width, height: 6 }} />;
}

function Tile({ label, value, sub, subColor = MUTED, uri }: { label: string; value: string; sub: string; subColor?: string; uri?: string }) {
  return (
    <FlexWidget
      clickAction={uri ? 'OPEN_URI' : 'OPEN_APP'}
      clickActionData={uri ? { uri } : undefined}
      style={{ flex: 1, height: 'match_parent', backgroundColor: CARD, borderRadius: 14, padding: 8, flexDirection: 'column', justifyContent: 'space-between' }}
    >
      <TextWidget text={label} style={{ fontSize: 10, color: MUTED }} maxLines={1} />
      <TextWidget text={value} style={{ fontSize: 15, color: INK, fontWeight: '700' }} maxLines={1} truncate="END" />
      <TextWidget text={sub} style={{ fontSize: 10, color: subColor as `#${string}` }} maxLines={1} truncate="END" />
    </FlexWidget>
  );
}

const headline = (d: JourneyWidgetData) => (d.day != null ? `JOURNEY · DAY ${d.day}` : `JOURNEY · STARTS ${d.startsOn?.toUpperCase()}`);

/** 4×2: level and stage, tonight's check-in, the to-dos for the next level and this month's challenge; ✦ opens Ask AI. */
export function JourneyWidget({ data }: { data: JourneyWidgetData | null }) {
  if (!data) return <Loading label="Journey" />;
  return (
    <FlexWidget
      clickAction="OPEN_URI"
      clickActionData={{ uri: JOURNEY_URI }}
      accessibilityLabel={`Journey level ${data.level}`}
      style={{ ...root, padding: 12, flexDirection: 'column', flexGap: 8 }}
    >
      <FlexWidget style={{ width: 'match_parent', flexDirection: 'row', alignItems: 'flex-start' }}>
        <FlexWidget style={{ flex: 1, flexDirection: 'column' }}>
          <TextWidget text={headline(data)} style={{ fontSize: 10, color: EMERALD, letterSpacing: 0.06, fontWeight: '600' }} />
          <TextWidget text={`Level ${data.level}  ${data.stage}`} style={{ fontSize: 19, color: INK, fontWeight: '700' }} />
          <TextWidget
            text={data.todos.open ? `${data.todos.open} to-do${data.todos.open === 1 ? '' : 's'} left for Level ${data.level + 1}` : `Ready for Level ${data.level + 1}`}
            style={{ fontSize: 10, color: MUTED }}
          />
        </FlexWidget>
        <FlexWidget
          clickAction="OPEN_URI"
          clickActionData={{ uri: ASK_URI }}
          accessibilityLabel="Ask Sabr"
          style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: EMERALD, alignItems: 'center', justifyContent: 'center' }}
        >
          <SvgWidget svg={SPARKLE} style={{ width: 20, height: 20 }} />
        </FlexWidget>
      </FlexWidget>
      <StageBar data={data} width={280} />
      <FlexWidget style={{ width: 'match_parent', flex: 1, flexDirection: 'row', flexGap: 6 }}>
        <Tile
          label="Tonight"
          value={`${data.tonight.done} of ${data.tonight.of}`}
          sub={data.tonight.done >= data.tonight.of ? 'Checked in ✓' : 'Check in ›'}
          subColor={data.tonight.done >= data.tonight.of ? EMERALD : AMBER}
          uri={JOURNEY_URI}
        />
        <Tile
          label={`To Level ${data.level + 1}`}
          value={data.todos.open ? `${data.todos.open} to do` : 'All done'}
          sub={`${data.todos.done} done`}
          subColor={data.todos.open ? MUTED : EMERALD}
          uri={JOURNEY_URI}
        />
        <Tile
          label="Challenge"
          value={data.challenge?.title ?? 'Pick one'}
          sub={data.challenge ? (data.challenge.of === 1 ? (data.challenge.done ? 'Done ✓' : 'to finish') : `${data.challenge.done} of ${data.challenge.of}`) : 'for this month'}
          uri={JOURNEY_URI}
        />
      </FlexWidget>
    </FlexWidget>
  );
}

/** 2×2: just the level. */
export function LevelWidget({ data }: { data: JourneyWidgetData | null }) {
  if (!data) return <Loading label="Journey" />;
  return (
    <FlexWidget
      clickAction="OPEN_URI"
      clickActionData={{ uri: JOURNEY_URI }}
      accessibilityLabel={`Journey level ${data.level}, ${data.stage}`}
      style={{ ...root, padding: 12, flexDirection: 'column', alignItems: 'center', justifyContent: 'center', flexGap: 4 }}
    >
      <TextWidget text="LEVEL" style={{ fontSize: 10, color: EMERALD, letterSpacing: 0.08, fontWeight: '600' }} />
      <TextWidget text={String(data.level)} style={{ fontSize: 40, color: INK, fontWeight: '700' }} />
      <TextWidget text={data.day != null ? `${data.stage} · day ${data.day}` : `Starts ${data.startsOn}`} style={{ fontSize: 10, color: MUTED }} maxLines={1} />
      <StageBar data={data} width={110} />
    </FlexWidget>
  );
}

/** 2×2: tonight's check-in; tap to open it. */
export function TonightWidget({ data }: { data: JourneyWidgetData | null }) {
  if (!data) return <Loading label="Tonight" />;
  const done = data.tonight.done >= data.tonight.of;
  return (
    <FlexWidget
      clickAction="OPEN_URI"
      clickActionData={{ uri: JOURNEY_URI }}
      accessibilityLabel={`Tonight ${data.tonight.done} of ${data.tonight.of}`}
      style={{ ...root, padding: 12, flexDirection: 'column', alignItems: 'center', justifyContent: 'center', flexGap: 4 }}
    >
      <TextWidget text="TONIGHT" style={{ fontSize: 10, color: AMBER, letterSpacing: 0.08, fontWeight: '600' }} />
      <TextWidget text={`${data.tonight.done}/${data.tonight.of}`} style={{ fontSize: 40, color: INK, fontWeight: '700' }} />
      <TextWidget text={done ? 'Checked in ✓' : 'Tap to check in'} style={{ fontSize: 10, color: (done ? EMERALD : MUTED) as `#${string}` }} />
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
