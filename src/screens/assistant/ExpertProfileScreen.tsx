import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Image, Pressable, Text, TextInput, View } from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';

import { aiErrorMessage, callAi } from '../../ai/client';
import { textOf } from '../../ai/types';
import { showAlert, showToast } from '../../components/Dialog';
import { Button, Card, Eyebrow, IconButton, Muted, Screen } from '../../components/ui';
import { AiText } from '../../components/ui/AiText';
import { Field } from '../../components/ui/kit';
import { useDatabase } from '../../context/DatabaseContext';
import { deleteExpert, getExpert, insertExpert, profileFacts, updateExpert, type ExpertKind, type ExpertRow } from '../../db/expertRepos';
import { Segmented } from '../../components/ui/kit';
import type { RootStackParamList } from '../../navigation/RootNavigator';
import { ng } from '../../theme/nightGarden';
import { attachmentBlocks, pickAttachments, type Attachment, type AttachSource } from './Composer';

const EMOJIS = ['💇', '🧴', '💪', '🥗', '💼', '🧠', '🩺', '💰', '📚', '😴', '👔', '🕌', '✍️', '📝'];

const KIND_OPTIONS: { value: ExpertKind; label: string }[] = [
  { value: 'advisor', label: 'Advisor' },
  { value: 'deen', label: 'Deen' },
  { value: 'writer', label: 'Writing' },
  { value: 'applications', label: 'Job apps' },
];

const KIND_BLURB: Record<ExpertKind, string> = {
  advisor: 'Short, precise advice for one part of your life, using what it knows about you.',
  deen: 'Full answers to deen questions, with Quran and hadith references and the views of the scholars.',
  writer: 'Paste anything and it comes back in better English, with buttons for shorter, formal, friendly and more.',
  applications: 'Paste a question from a job application and get an answer from your CV, ready to paste.',
  coach: 'Your health and routine coach: knows your Fitbit, prayers, meals and plan, and changes one thing at a time.',
};

/** What to paste into an old ChatGPT / Claude chat so it hands over everything it knows. */
const exportPrompt = (e: Pick<ExpertRow, 'name' | 'focus'>) =>
  `Summarise everything you know about me related to ${(e.focus || e.name).toLowerCase()}: my history, what I've tried, products I use, my current routine, what worked and what didn't, any issues, and my goals. Include dates or months where you know them. Use short bullet points.`;

/** Profile layout per kind: an applications expert keeps every CV detail; a writer keeps style preferences. */
const MERGE_SYSTEM = (e: Pick<ExpertRow, 'name' | 'focus' | 'kind'>) =>
  e.kind === 'applications'
    ? `You keep the record a job-applications assistant uses to answer application questions for one person.
Merge the new material (CVs, LinkedIn text, notes) into the existing record and reply with ONLY the updated record as markdown:
- "## " headings: Basics (name, location, contact, links), Summary, Experience (one "### Role | Company | dates" per job, then "- " bullets with every concrete result, number and technology), Skills, Education, Certifications, CV versions (one bullet per version: which roles it targets and what it emphasises), Application details (notice period, visa, salary expectation, availability, anything else they told you).
- Keep every fact and number. Don't summarise experience away; answers depend on detail.
- When versions say the same thing differently, keep the strongest wording once. When facts conflict, keep the newer.
- Copy dates only from the material. Never add today's date or a guessed one.
- No advice, no intro, no closing text.`
    : e.kind === 'writer'
      ? `You keep the style notes a writing helper uses for one person. Merge the new material into the existing notes and reply with ONLY the updated notes as markdown under "## Style": short "- " bullets about tone, words they like or avoid, how formal they write to whom, sign-offs, and recurring mistakes to watch for. No intro, no closing text.`
      : MERGE_ADVISOR(e);

const MERGE_ADVISOR = (e: Pick<ExpertRow, 'name' | 'focus'>) => `You keep the profile that a personal AI expert ("${e.name}", area: ${e.focus || e.name}) has of one person.
Merge the new material into the existing profile and reply with ONLY the updated profile as markdown:
- "## " headings, from these where they apply: About me, History, Current routine, Products, What worked, What didn't, Goals, Notes.
- Under each, short "- " bullets, one fact each.
- Dates: copy a month or date only when the material itself gives it for that fact. Never add today's date, the date of the chat, or a guess; an undated fact stays undated.
- Keep everything from the existing profile that is still true. When new material contradicts it, keep the newer fact and drop the old one.
- A plan or goal whose date has passed (e.g. "before the wedding") is history: move it to History or drop it, don't keep it as a goal.
- Ignore anything unrelated to ${e.focus || e.name}. No advice, no intro, no closing text.`;

/** An expert's page: who it is, everything it knows about you, and importing what your old AI chats know. Without an id, creates one. */
export function ExpertProfileScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { params } = useRoute<RouteProp<RootStackParamList, 'ExpertProfile'>>();
  const { db, bump, revision } = useDatabase();
  const [expert, setExpert] = useState<ExpertRow | null>(null);

  const load = useCallback(async () => {
    if (db && params?.id) setExpert(await getExpert(db, params.id));
  }, [db, params?.id]);

  useEffect(() => {
    void load();
  }, [load, revision]);

  if (!params?.id) return <NewExpert onCreated={(id) => navigation.replace('ExpertChat', { id })} />;
  if (!expert) {
    return (
      <Screen withNav={false}>
        <Muted>This expert no longer exists.</Muted>
      </Screen>
    );
  }

  const remove = () =>
    showAlert(`Delete ${expert.name}?`, 'Its profile is deleted. Its chats stay on this phone until you clear them.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          if (!db) return;
          await deleteExpert(db, expert.id);
          bump();
          navigation.popToTop();
        },
      },
    ]);

  return (
    <Screen withNav={false}>
      <View className="flex-row items-center gap-3">
        <IconButton accessibilityLabel="Back" onPress={() => navigation.goBack()}>
          <Ionicons name="chevron-back" size={20} color={ng.ink} />
        </IconButton>
        <Text className="text-[28px]">{expert.emoji}</Text>
        <View className="flex-1">
          <Text accessibilityRole="header" className="font-display text-2xl text-ng-ink">
            {expert.name}
          </Text>
          <Muted numberOfLines={2} className="text-xs">
            {expert.focus}
          </Muted>
        </View>
        <IconButton accessibilityLabel={`Delete ${expert.name}`} onPress={remove}>
          <Ionicons name="trash-outline" size={18} color={ng.muted} />
        </IconButton>
      </View>

      <Button label={`Chat with ${expert.name}`} className="h-12" onPress={() => navigation.navigate('ExpertChat', { id: expert.id })} />

      <View className="gap-2">
        <Segmented<ExpertKind>
          options={KIND_OPTIONS}
          value={expert.kind}
          onChange={async (kind) => {
            if (!db || kind === expert.kind) return;
            await updateExpert(db, expert.id, { kind });
            bump();
          }}
        />
        <Muted className="text-xs leading-[18px]">{KIND_BLURB[expert.kind]}</Muted>
      </View>

      <ProfileCard expert={expert} />
      <ImportCard expert={expert} />
    </Screen>
  );
}

/** What the expert knows, shown as its profile; editable by hand. */
function ProfileCard({ expert }: { expert: ExpertRow }) {
  const { db, bump } = useDatabase();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(expert.profile ?? '');
  useEffect(() => setText(expert.profile ?? ''), [expert.profile]);
  const facts = profileFacts(expert.profile);

  return (
    <Card style={{ gap: 10 }}>
      <View className="flex-row items-center justify-between">
        <Eyebrow className="text-ng-emerald">
          {expert.kind === 'applications' ? 'Your CV and details' : expert.kind === 'writer' ? 'Your style' : `What ${expert.name} knows`} · {facts}
        </Eyebrow>
        <Pressable
          accessibilityRole="button"
          hitSlop={8}
          onPress={async () => {
            if (editing && db) {
              await updateExpert(db, expert.id, { profile: text.trim() || null });
              bump();
              showToast('Saved');
            }
            setEditing(!editing);
          }}
        >
          <Text className="font-inter-semibold text-[13px] text-ng-emerald">{editing ? 'Save' : 'Edit'}</Text>
        </Pressable>
      </View>
      {editing ? (
        <TextInput
          value={text}
          onChangeText={setText}
          multiline
          accessibilityLabel="Profile"
          placeholder={'## Current routine\n- Minoxidil 5% nightly'}
          placeholderTextColor={ng.faint}
          className="min-h-[160px] rounded-[14px] border border-ng-line bg-ng-bg px-3.5 py-2.5 font-inter text-[14px] leading-5 text-ng-ink"
          style={{ textAlignVertical: 'top' }}
        />
      ) : expert.profile?.trim() ? (
        <AiText text={expert.profile} className="font-inter text-[14px] leading-5 text-ng-ink" />
      ) : (
        <Muted className="leading-5">Nothing yet. Import from your old chats below, or just tell {expert.name} about yourself in the chat.</Muted>
      )}
    </Card>
  );
}

/** Bring in what other AI chats know: copy a prompt there, paste the answer here (plus photos or PDFs), AI merges it in. */
function ImportCard({ expert }: { expert: ExpertRow }) {
  const { db, bump } = useDatabase();
  const [pasted, setPasted] = useState('');
  const [files, setFiles] = useState<Attachment[]>([]);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);

  const attach = async (from: AttachSource) => {
    const added = await pickAttachments(from, files.length);
    if (added.length) setFiles([...files, ...added]);
  };

  const build = async () => {
    setBusy(true);
    try {
      const res = await callAi({
        feature: 'expert',
        tier: 'smart',
        system: MERGE_SYSTEM(expert),
        maxTokens: expert.kind === 'applications' ? 12000 : 6000,
        messages: [
          {
            role: 'user',
            content: [
              ...attachmentBlocks(files),
              {
                type: 'text',
                text: `Existing profile:\n${expert.profile?.trim() || '(empty)'}\n\nNew material (from the user's other AI chats, notes or the attached files):\n${pasted.trim() || '(see attachments)'}`,
              },
            ],
          },
        ],
      });
      const out = textOf(res.content).trim();
      if (!out) throw new Error('The AI returned nothing. Try again.');
      setPreview(out);
    } catch (e) {
      showAlert('Couldn’t build the profile', aiErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (!db || !preview) return;
    await updateExpert(db, expert.id, { profile: preview });
    bump();
    setPreview(null);
    setPasted('');
    setFiles([]);
    showToast(`${expert.name} updated`);
  };

  if (preview) {
    return (
      <Card style={{ gap: 10 }}>
        <Eyebrow className="text-ng-emerald">New profile · {profileFacts(preview)} facts</Eyebrow>
        <AiText text={preview} className="font-inter text-[14px] leading-5 text-ng-ink" />
        <View className="flex-row gap-2">
          <Button label="Discard" variant="subtle" className="flex-1" onPress={() => setPreview(null)} />
          <Button label="Save profile" className="flex-1" onPress={() => void save()} />
        </View>
      </Card>
    );
  }

  return (
    <Card style={{ gap: 10 }}>
      {expert.kind === 'applications' ? (
        <>
          <Eyebrow className="text-ng-amber">Add your CVs</Eyebrow>
          <Muted className="leading-5">Attach each CV as a PDF (one per role you apply for), or paste your LinkedIn text. Add notice period, visa and salary expectations too.</Muted>
        </>
      ) : expert.kind === 'writer' ? (
        <>
          <Eyebrow className="text-ng-amber">Your style (optional)</Eyebrow>
          <Muted className="leading-5">Paste a few messages you're happy with, or notes like "keep it simple, no fancy words".</Muted>
        </>
      ) : (
        <>
          <Eyebrow className="text-ng-amber">Teach it from your old chats</Eyebrow>
          <Text className="font-inter-semibold text-sm text-ng-ink">1 · Paste this into your old ChatGPT or Claude chat</Text>
          <View className="rounded-[14px] border border-ng-line bg-ng-bg px-3.5 py-2.5">
            <Text selectable className="font-inter text-[13px] leading-5 text-ng-muted">
              {exportPrompt(expert)}
            </Text>
          </View>
          <Button
            label="Copy prompt"
            size="sm"
            variant="outline"
            onPress={async () => {
              await Clipboard.setStringAsync(exportPrompt(expert));
              showToast('Copied');
            }}
          />
          <Text className="mt-1 font-inter-semibold text-sm text-ng-ink">2 · Paste its answer here</Text>
        </>
      )}
      <TextInput
        value={pasted}
        onChangeText={setPasted}
        multiline
        accessibilityLabel="Pasted answer"
        placeholder={expert.kind === 'advisor' ? 'Paste the answer. You can do this once for each old chat.' : 'Paste text here'}
        placeholderTextColor={ng.faint}
        className="min-h-[110px] rounded-[14px] border border-ng-line bg-ng-bg px-3.5 py-2.5 font-inter text-[14px] leading-5 text-ng-ink"
        style={{ textAlignVertical: 'top', maxHeight: 260 }}
      />
      <View className="flex-row flex-wrap items-center gap-2">
        {files.map((f) =>
          f.kind === 'image' ? (
            <Pressable key={f.id} onLongPress={() => setFiles(files.filter((x) => x.id !== f.id))}>
              <Image source={{ uri: f.uri }} style={{ width: 48, height: 48, borderRadius: 10 }} />
            </Pressable>
          ) : (
            <Pressable key={f.id} onLongPress={() => setFiles(files.filter((x) => x.id !== f.id))} className="rounded-lg bg-ng-raised px-2 py-1">
              <Text numberOfLines={1} className="max-w-[140px] font-inter text-xs text-ng-ink">
                📄 {f.name}
              </Text>
            </Pressable>
          ),
        )}
        <Button label="Photos" size="sm" variant="subtle" onPress={() => void attach('gallery')} />
        <Button label="PDF" size="sm" variant="subtle" onPress={() => void attach('pdf')} />
      </View>
      {busy ? (
        <ActivityIndicator color={ng.emerald} />
      ) : (
        <Button label="Build profile" className="h-12" disabled={!pasted.trim() && !files.length} onPress={() => void build()} />
      )}
      <Muted className="text-xs leading-[18px]">You'll see the new profile before anything is saved. Long-press a file to remove it.</Muted>
    </Card>
  );
}

function NewExpert({ onCreated }: { onCreated: (id: string) => void }) {
  const navigation = useNavigation();
  const { db, bump } = useDatabase();
  const [name, setName] = useState('');
  const [emoji, setEmoji] = useState(EMOJIS[0]!);
  const [focus, setFocus] = useState('');
  const [kind, setKind] = useState<ExpertKind>('advisor');
  const ok = name.trim().length > 0;

  return (
    <Screen withNav={false}>
      <View className="flex-row items-center gap-3">
        <IconButton accessibilityLabel="Back" onPress={() => navigation.goBack()}>
          <Ionicons name="chevron-back" size={20} color={ng.ink} />
        </IconButton>
        <Text accessibilityRole="header" className="font-display text-2xl text-ng-ink">
          New expert
        </Text>
      </View>
      <Segmented<ExpertKind>
        options={KIND_OPTIONS}
        value={kind}
        onChange={(k) => {
          setKind(k);
          if (k === 'writer') {
            setName((n) => n || 'Writing');
            setEmoji('✍️');
          } else if (k === 'applications') {
            setName((n) => n || 'Job applications');
            setEmoji('📝');
          } else if (k === 'deen') {
            setName((n) => n || 'Maulana');
            setEmoji('🕌');
          }
        }}
      />
      <Muted className="text-xs leading-[18px]">{KIND_BLURB[kind]}</Muted>
      <Field label="Name" value={name} onChangeText={setName} placeholder="e.g. Fitness" />
      <View className="gap-2">
        <Muted>Icon</Muted>
        <View className="flex-row flex-wrap gap-2">
          {EMOJIS.map((e) => (
            <Pressable
              key={e}
              accessibilityRole="button"
              accessibilityState={{ selected: e === emoji }}
              onPress={() => setEmoji(e)}
              className="h-11 w-11 items-center justify-center rounded-xl"
              style={{ borderWidth: 1.5, borderColor: e === emoji ? ng.emerald : ng.line }}
            >
              <Text className="text-xl">{e}</Text>
            </Pressable>
          ))}
        </View>
      </View>
      <Field label="What it helps with" value={focus} onChangeText={setFocus} placeholder="e.g. Strength training, diet and recovery" multiline />
      <Button
        label="Create"
        className="h-12"
        disabled={!ok}
        onPress={async () => {
          if (!db) return;
          const id = await insertExpert(db, { name: name.trim(), emoji, kind, focus: focus.trim() || null });
          bump();
          onCreated(id);
        }}
      />
    </Screen>
  );
}
