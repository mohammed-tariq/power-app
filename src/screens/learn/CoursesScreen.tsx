import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { format, parseISO } from 'date-fns';

import { aiErrorMessage, callAiJson } from '../../ai/client';
import { pickPdf, sourceBlocks } from '../../ai/learning';
import { getPrompt } from '../../ai/prompts';
import { showToast } from '../../components/Dialog';
import { Button, Card, Eyebrow, IconButton, Muted, ProgressBar, Screen } from '../../components/ui';
import { Field, Segmented, Sheet, StackHeader } from '../../components/ui/kit';
import { useDatabase } from '../../context/DatabaseContext';
import { courseProgress, getCourses, insertCourse, type CourseStatus, type CourseWithProgress } from '../../db/learningRepos';
import type { RootStackParamList } from '../../navigation/RootNavigator';
import { ng } from '../../theme/nightGarden';

export type CoursePlan = {
  title: string;
  overview: string;
  weeklyHours: number;
  modules: { title: string; summary: string; checklist: string[] }[];
};

type Mode = 'ai' | 'manual';

/** Models don't always follow the schema exactly (missing fields, objects or one string instead of a list). */
function normalizePlan(raw: CoursePlan, fallbackTitle: string): CoursePlan {
  const str = (v: unknown): string =>
    typeof v === 'string'
      ? v.trim()
      : v && typeof v === 'object'
        ? String(Object.values(v as Record<string, unknown>).find((x) => typeof x === 'string') ?? '').trim()
        : v == null
          ? ''
          : String(v);
  const list = (v: unknown): string[] =>
    (Array.isArray(v) ? v : typeof v === 'string' ? v.split('\n') : [])
      .map(str)
      .map((t) => t.replace(/^[-•\d.)\s]+/, '').trim())
      .filter(Boolean);
  return {
    title: str(raw.title) || fallbackTitle,
    overview: str(raw.overview),
    weeklyHours: Number(raw.weeklyHours) || 0,
    modules: (Array.isArray(raw.modules) ? raw.modules : [])
      .map((m, i) => ({ title: str(m?.title) || `Module ${i + 1}`, summary: str(m?.summary), checklist: list(m?.checklist) })),
  };
}

const TABS: { value: CourseStatus; label: string }[] = [
  { value: 'ongoing', label: 'Ongoing' },
  { value: 'upcoming', label: 'Upcoming' },
  { value: 'completed', label: 'Completed' },
];

const EMPTY: Record<CourseStatus, string> = {
  ongoing: 'Nothing in progress. Start a course or move one here from Upcoming.',
  upcoming: 'Courses you plan to start later show here.',
  completed: 'Finished courses land here.',
};

const shortDay = (d: string | null) => (d ? format(parseISO(d), 'd MMM yyyy') : null);

/** Courses to track: ongoing, upcoming and completed, each with its progress. */
export function CoursesScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { db, ready, revision } = useDatabase();
  const [courses, setCourses] = useState<CourseWithProgress[]>([]);
  const [adding, setAdding] = useState(false);
  const [tab, setTab] = useState<CourseStatus>('ongoing');

  const load = useCallback(async () => {
    if (db) setCourses(await getCourses(db));
  }, [db]);

  useEffect(() => {
    if (ready) void load();
  }, [ready, revision, load]);

  return (
    <Screen withNav={false}>
      <StackHeader
        title="Courses"
        subtitle="Track what you're learning"
        right={
          <IconButton accessibilityLabel="New course" onPress={() => setAdding(true)}>
            <Ionicons name="add" size={22} color={ng.ink} />
          </IconButton>
        }
      />

      <Segmented<CourseStatus>
        options={TABS.map((t) => ({ ...t, label: `${t.label} ${courses.filter((c) => c.status === t.value).length || ''}`.trim() }))}
        value={tab}
        onChange={setTab}
      />

      {courses.filter((c) => c.status === tab).length ? (
        courses
          .filter((c) => c.status === tab)
          .map((c) => {
            const p = courseProgress(c);
            const dates = [shortDay(c.start_day), shortDay(c.end_day)].filter(Boolean).join(' – ');
            return (
              <Pressable key={c.id} accessibilityRole="button" onPress={() => navigation.navigate('Course', { id: c.id })} className="active:opacity-80">
                <Card style={{ gap: 8 }}>
                  <View className="flex-row items-start justify-between gap-3">
                    <Text className="flex-1 font-inter-semibold text-[15px] text-ng-ink">{c.title}</Text>
                    <Text className="font-inter-semibold text-[15px]" style={{ color: p >= 1 ? ng.emerald : tab === 'upcoming' ? ng.muted : ng.amber }}>
                      {p >= 1 ? 'Done ✓' : ''}
                    </Text>
                  </View>
                  <ProgressBar value={p} />
                  <Muted className="text-xs">
                    {c.done}/{c.modules} modules{c.items ? ` · ${c.ticked}/${c.items} items` : ''}
                    {dates ? ` · ${dates}` : ''}
                  </Muted>
                </Card>
              </Pressable>
            );
          })
      ) : (
        <Card>
          <Muted className="leading-5">{EMPTY[tab]}</Muted>
          {tab !== 'completed' ? <Button label="New course" variant="subtle" onPress={() => setAdding(true)} /> : null}
        </Card>
      )}

      <NewCourseSheet
        visible={adding}
        onClose={() => setAdding(false)}
        onCreated={(id) => {
          setAdding(false);
          navigation.navigate('Course', { id });
        }}
      />
    </Screen>
  );
}

function NewCourseSheet({ visible, onClose, onCreated }: { visible: boolean; onClose: () => void; onCreated: (id: string) => void }) {
  const { db, bump } = useDatabase();
  const [mode, setMode] = useState<Mode>('ai');
  const [startsNow, setStartsNow] = useState(true);
  const [goal, setGoal] = useState('');
  const [text, setText] = useState('');
  const [pdf, setPdf] = useState<{ uri: string; name: string } | null>(null);
  const [manual, setManual] = useState('');
  const [plan, setPlan] = useState<CoursePlan | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setGoal('');
    setText('');
    setPdf(null);
    setManual('');
    setPlan(null);
    setError(null);
  }, [visible]);

  const generate = async () => {
    setBusy(true);
    setError(null);
    try {
      const blocks = await sourceBlocks({ title: goal.trim() || pdf?.name || 'My course', content: text, file_uri: pdf?.uri ?? null, kind: 'syllabus' });
      const { value } = await callAiJson<CoursePlan>({
        feature: 'course',
        tier: 'smart',
        system: await getPrompt('course'),
        messages: [{ role: 'user', content: blocks }],
        maxTokens: 8000,
      });
      const clean = normalizePlan(value, goal.trim() || 'Course');
      if (!clean.modules.length) throw new Error('The plan came back empty. Try adding more detail.');
      setPlan(clean);
    } catch (e) {
      setError(aiErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (!db) return;
    try {
      await create(db);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const create = async (db: NonNullable<ReturnType<typeof useDatabase>['db']>) => {
    let id: string;
    if (mode === 'manual') {
      const mods = manual
        .split('\n')
        .map((l) => l.replace(/^[-•\d.)\s]+/, '').trim())
        .filter(Boolean)
        .map((title) => ({ title }));
      id = await insertCourse(db, { title: goal.trim(), status: startsNow ? 'ongoing' : 'upcoming' }, mods);
    } else if (plan) {
      id = await insertCourse(
        db,
        {
          title: plan.title || goal.trim() || 'Course',
          source_text: text || null,
          file_uri: pdf?.uri ?? null,
          plan_json: JSON.stringify(plan),
          status: startsNow ? 'ongoing' : 'upcoming',
        },
        plan.modules.map((m) => ({ title: m.title, summary: m.summary, checklist: m.checklist })),
      );
    } else return;
    bump();
    showToast('Course created');
    onCreated(id);
  };

  return (
    <Sheet visible={visible} onClose={onClose}>
      <Text className="font-display text-xl text-ng-ink">New course</Text>
      {!plan ? (
        <>
          <Segmented<Mode>
            options={[
              { value: 'ai', label: 'Plan with AI' },
              { value: 'manual', label: 'Type modules' },
            ]}
            value={mode}
            onChange={setMode}
          />
          <Field label={mode === 'ai' ? 'Goal or course name' : 'Course name'} value={goal} onChangeText={setGoal} placeholder="Tajweed basics in 6 weeks" />
          <Segmented<'now' | 'later'>
            options={[
              { value: 'now', label: 'Starting now' },
              { value: 'later', label: 'Upcoming' },
            ]}
            value={startsNow ? 'now' : 'later'}
            onChange={(v) => setStartsNow(v === 'now')}
          />
          {mode === 'ai' ? (
            <>
              <Field label="Syllabus or outline (optional)" value={text} onChangeText={setText} multiline placeholder="Paste the course outline" style={{ maxHeight: 160 }} />
              <View className="flex-row items-center gap-2">
                <Button
                  label={pdf ? `PDF: ${pdf.name}` : 'Attach PDF'}
                  size="sm"
                  variant="subtle"
                  className="flex-1"
                  onPress={async () => {
                    try {
                      setPdf(await pickPdf());
                    } catch (e) {
                      setError(e instanceof Error ? e.message : String(e));
                    }
                  }}
                />
                {pdf ? <Button label="Remove" size="sm" variant="subtle" onPress={() => setPdf(null)} /> : null}
              </View>
              {error ? <Text className="font-inter text-[13px] text-ng-amber">{error}</Text> : null}
              {busy ? (
                <ActivityIndicator color={ng.emerald} />
              ) : (
                <Button label="Make a plan" disabled={!goal.trim() && !text.trim() && !pdf} className="h-12" onPress={() => void generate()} />
              )}
            </>
          ) : (
            <>
              <Field label="Modules, one per line" value={manual} onChangeText={setManual} multiline placeholder={'Makharij\nSifaat\nNoon sakinah rules'} style={{ maxHeight: 180 }} />
              <Button label="Create" disabled={!goal.trim() || !manual.trim()} className="h-12" onPress={() => void save()} />
            </>
          )}
        </>
      ) : (
        <>
          <Card className="bg-ng-bg">
            <Text className="font-inter-semibold text-[15px] text-ng-ink">{plan.title}</Text>
            <Muted className="leading-5">{plan.overview}</Muted>
            {plan.weeklyHours ? <Muted className="text-xs">About {plan.weeklyHours} h a week</Muted> : null}
            <Eyebrow className="mt-1 text-ng-emerald">{plan.modules.length} modules</Eyebrow>
            {plan.modules.slice(0, 8).map((m, i) => (
              <Text key={i} className="font-inter text-[13px] text-ng-ink">
                {i + 1}. {m.title}
              </Text>
            ))}
          </Card>
          {error ? <Text className="font-inter text-[13px] text-ng-amber">{error}</Text> : null}
          <View className="flex-row gap-2">
            <Button label="Redo" variant="subtle" className="flex-1" onPress={() => setPlan(null)} />
            <Button label="Start course" className="flex-1" onPress={() => void save()} />
          </View>
        </>
      )}
    </Sheet>
  );
}
