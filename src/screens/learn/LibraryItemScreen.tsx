import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Text, TextInput, View } from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';

import { aiErrorMessage, callAi } from '../../ai/client';
import { analyseLibraryItem, sourceBlocks } from '../../ai/learning';
import { getPrompt } from '../../ai/prompts';
import { textOf, type AiMessage } from '../../ai/types';
import { showAlert, showToast } from '../../components/Dialog';
import { Button, Card, Chip, Eyebrow, IconButton, Muted, Screen } from '../../components/ui';
import { AiText } from '../../components/ui/AiText';
import { StackHeader } from '../../components/ui/kit';
import { useDatabase } from '../../context/DatabaseContext';
import {
  addFlashcards,
  countFlashcards,
  deleteLibraryItem,
  getDueFlashcards,
  getLibraryItem,
  parseAnalysis,
  updateLibraryItem,
  type LibraryItemRow,
  type LibraryStatus,
} from '../../db/learningRepos';
import { insertHabit, insertTask } from '../../db/repos';
import type { RootStackParamList } from '../../navigation/RootNavigator';
import { ng } from '../../theme/nightGarden';
import { FlashcardReview } from './FlashcardReview';
import { STATUS_LABEL } from './LibraryScreen';

type ChatLine = { role: 'user' | 'assistant'; text: string };

/** One source: AI analysis (summary, ideas → habits/tasks, quotes), flashcards and Q&A. */
export function LibraryItemScreen() {
  const navigation = useNavigation();
  const { params } = useRoute<RouteProp<RootStackParamList, 'LibraryItem'>>();
  const { db, ready, revision, bump } = useDatabase();
  const [item, setItem] = useState<LibraryItemRow | null>(null);
  const [cards, setCards] = useState(0);
  const [due, setDue] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [made, setMade] = useState<Set<string>>(new Set());
  const [reviewing, setReviewing] = useState(false);
  const [chat, setChat] = useState<ChatLine[]>([]);
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const chatKey = `@power_app_ai_libchat_${params.id}`;

  const load = useCallback(async () => {
    if (!db) return;
    setItem(await getLibraryItem(db, params.id));
    setCards(await countFlashcards(db, params.id));
    setDue((await getDueFlashcards(db, params.id)).length);
  }, [db, params.id]);

  useEffect(() => {
    if (ready) void load();
  }, [ready, revision, load]);

  useEffect(() => {
    void AsyncStorage.getItem(chatKey).then((raw) => {
      try {
        if (raw) setChat(JSON.parse(raw) as ChatLine[]);
      } catch {
        // ignore
      }
    });
  }, [chatKey]);

  if (!item) {
    return (
      <Screen withNav={false}>
        <StackHeader title="Library" />
        <Muted>This item no longer exists.</Muted>
      </Screen>
    );
  }

  const analysis = parseAnalysis(item);

  const analyse = async () => {
    if (!db) return;
    setBusy(true);
    setError(null);
    try {
      const a = await analyseLibraryItem(item);
      await updateLibraryItem(db, item.id, { analysis_json: JSON.stringify(a), status: item.status === 'to_read' ? 'reading' : item.status });
      bump();
    } catch (e) {
      setError(aiErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const make = async (key: string, kind: 'task' | 'habit', title: string) => {
    if (!db) return;
    if (kind === 'task') await insertTask(db, { title, description: `From “${item.title}”`, recurrence: 'none', priority: 'med' });
    else await insertHabit(db, { title, description: `From “${item.title}”`, mode: 'streak' });
    bump();
    setMade((s) => new Set(s).add(key));
    showToast(kind === 'task' ? 'Added to Plan' : 'Habit created');
  };

  const saveCards = async () => {
    if (!db || !analysis?.flashcards?.length) return;
    const n = await addFlashcards(db, item.id, analysis.flashcards);
    bump();
    showToast(`${n} flashcards saved`);
  };

  const ask = async () => {
    const q = question.trim();
    if (!q || asking) return;
    setQuestion('');
    const next: ChatLine[] = [...chat, { role: 'user', text: q }];
    setChat(next);
    setAsking(true);
    try {
      const src = await sourceBlocks(item);
      const context = analysis ? `\n\nSaved summary: ${analysis.summary}` : '';
      const messages: AiMessage[] = next.map((l, k) =>
        k === 0
          ? { role: 'user', content: [...src, { type: 'text', text: `${context}\n\nQuestion: ${l.text}` }] }
          : { role: l.role, content: [{ type: 'text', text: l.text }] },
      );
      const res = await callAi({ feature: 'libraryChat', tier: 'smart', system: await getPrompt('libraryChat'), messages, maxTokens: 4000 });
      const answer = textOf(res.content) || '…';
      const out: ChatLine[] = [
        ...next,
        { role: 'assistant', text: res.stopReason === 'max_tokens' ? `${answer}\n\n(Cut short. Ask me to go on.)` : answer },
      ];
      setChat(out);
      void AsyncStorage.setItem(chatKey, JSON.stringify(out.slice(-30)));
    } catch (e) {
      setChat([...next, { role: 'assistant', text: aiErrorMessage(e) }]);
    } finally {
      setAsking(false);
    }
  };

  const setStatus = async (s: LibraryStatus) => {
    if (!db) return;
    await updateLibraryItem(db, item.id, { status: s });
    bump();
  };

  const remove = () =>
    showAlert('Remove from library?', 'Its analysis and flashcards are deleted too.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          if (!db) return;
          await db.runAsync('DELETE FROM flashcards WHERE item_id = ?', [item.id]);
          await deleteLibraryItem(db, item.id);
          await AsyncStorage.removeItem(chatKey);
          bump();
          navigation.goBack();
        },
      },
    ]);

  return (
    <Screen withNav={false}>
      <StackHeader
        title={item.title}
        subtitle={[item.author, item.kind.toUpperCase()].filter(Boolean).join(' · ')}
        right={
          <IconButton accessibilityLabel="Remove" onPress={remove}>
            <Ionicons name="trash-outline" size={18} color={ng.muted} />
          </IconButton>
        }
      />

      <View className="flex-row gap-2">
        {(['to_read', 'reading', 'done'] as LibraryStatus[]).map((s) => (
          <Chip key={s} label={STATUS_LABEL[s]} selected={item.status === s} onPress={() => void setStatus(s)} />
        ))}
      </View>

      {item.source_url ? <Button label="Open original" size="sm" variant="subtle" onPress={() => void Linking.openURL(item.source_url!)} /> : null}

      {!analysis ? (
        <Card tone="prayer">
          <View className="flex-row items-center gap-2">
            <Ionicons name="sparkles" size={16} color={ng.emerald} />
            <Eyebrow className="text-ng-emerald">Book bite</Eyebrow>
          </View>
          <Muted className="leading-5">
            Get a summary, 5–7 key ideas with one thing to try for each, memorable quotes and flashcards.
          </Muted>
          {error ? <Text className="font-inter text-[13px] text-ng-amber">{error}</Text> : null}
          <Button label={busy ? 'Reading…' : 'Analyse with AI'} disabled={busy} onPress={() => void analyse()} />
          {busy ? <ActivityIndicator color={ng.emerald} /> : null}
        </Card>
      ) : (
        <>
          <Card tone="prayer">
            <View className="flex-row items-center gap-2">
              <Eyebrow className="flex-1 text-ng-emerald">Summary</Eyebrow>
              <Button label={busy ? '…' : 'Redo'} size="sm" variant="subtle" disabled={busy} onPress={() => void analyse()} />
            </View>
            <Text selectable className="font-inter text-[15px] leading-[23px] text-ng-ink">
              {analysis.summary}
            </Text>
            {error ? <Text className="font-inter text-[13px] text-ng-amber">{error}</Text> : null}
          </Card>

          <Eyebrow className="text-ng-emerald">Key ideas</Eyebrow>
          {analysis.keyIdeas.map((k, i) => (
            <Card key={i}>
              <Text className="font-inter-semibold text-[15px] text-ng-ink">
                {i + 1}. {k.title}
              </Text>
              <Text selectable className="font-inter text-sm leading-[21px] text-[#C5D0CA]">
                {k.idea}
              </Text>
              {k.action ? (
                <>
                  <View className="rounded-2xl bg-ng-bg p-3">
                    <Text className="font-inter text-[13px] leading-5 text-ng-emerald">Try: {k.action}</Text>
                  </View>
                  <View className="flex-row gap-2">
                    <Button
                      label={made.has(`t${i}`) ? 'Added' : 'Make it a task'}
                      size="sm"
                      variant="subtle"
                      className="flex-1"
                      disabled={made.has(`t${i}`)}
                      onPress={() => void make(`t${i}`, 'task', k.action!)}
                    />
                    <Button
                      label={made.has(`h${i}`) ? 'Created' : 'Make it a habit'}
                      size="sm"
                      variant="subtle"
                      className="flex-1"
                      disabled={made.has(`h${i}`)}
                      onPress={() => void make(`h${i}`, 'habit', k.action!)}
                    />
                  </View>
                </>
              ) : null}
            </Card>
          ))}

          {analysis.quotes?.length ? (
            <Card tone="deen">
              <Eyebrow>Quotes</Eyebrow>
              {analysis.quotes.map((q, i) => (
                <Text key={i} selectable className="font-inter text-[14px] italic leading-[21px] text-ng-amber-soft">
                  “{q}”
                </Text>
              ))}
            </Card>
          ) : null}

          <Card>
            <Eyebrow className="text-ng-emerald">Flashcards</Eyebrow>
            {cards > 0 ? (
              <>
                <Muted>
                  {cards} saved · {due} due now
                </Muted>
                <Button label={due ? `Review ${due}` : 'Nothing due today'} disabled={!due} onPress={() => setReviewing(true)} />
              </>
            ) : analysis.flashcards?.length ? (
              <>
                <Muted>{analysis.flashcards.length} cards ready, e.g. “{analysis.flashcards[0]!.front}”</Muted>
                <Button label="Save flashcards" onPress={() => void saveCards()} />
              </>
            ) : (
              <Muted>No flashcards in this analysis.</Muted>
            )}
          </Card>
        </>
      )}

      <Card>
        <Eyebrow className="text-ng-emerald">Ask about it</Eyebrow>
        {chat.map((l, i) =>
          l.role === 'user' ? (
            <Text key={i} selectable className="self-end rounded-2xl bg-ng-emerald-soft px-3 py-2 font-inter text-[14px] leading-[21px] text-ng-ink">
              {l.text}
            </Text>
          ) : (
            <AiText key={i} text={l.text} className="font-inter text-[14px] leading-[21px] text-[#C5D0CA]" />
          ),
        )}
        {asking ? <ActivityIndicator color={ng.emerald} /> : null}
        <View className="flex-row items-end gap-2">
          <TextInput
            value={question}
            onChangeText={setQuestion}
            placeholder={item.kind === 'video' ? 'How do I apply this at work?' : 'How do I apply chapter 3 at work?'}
            placeholderTextColor={ng.faint}
            multiline
            accessibilityLabel="Question"
            className="max-h-[100px] min-h-[44px] flex-1 rounded-[14px] border border-ng-line bg-ng-bg px-3.5 py-2.5 font-inter text-[15px] text-ng-ink"
          />
          <Button label="Ask" disabled={!question.trim() || asking} onPress={() => void ask()} />
        </View>
      </Card>

      <FlashcardReview visible={reviewing} itemId={item.id} onClose={() => setReviewing(false)} />
    </Screen>
  );
}
