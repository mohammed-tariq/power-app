import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';

import { fetchArticle, pickPdf } from '../../ai/learning';
import { showToast } from '../../components/Dialog';
import { Button, Card, Chip, Eyebrow, IconButton, Muted, Screen, Tag } from '../../components/ui';
import { Field, Segmented, Sheet, StackHeader } from '../../components/ui/kit';
import { useDatabase } from '../../context/DatabaseContext';
import {
  getDueFlashcards,
  getLibraryItems,
  insertLibraryItem,
  parseAnalysis,
  type LibraryItemRow,
  type LibraryKind,
  type LibraryStatus,
} from '../../db/learningRepos';
import type { RootStackParamList } from '../../navigation/RootNavigator';
import { ng } from '../../theme/nightGarden';
import { FlashcardReview } from './FlashcardReview';

type Filter = 'all' | LibraryStatus;
type Source = 'book' | 'paste' | 'link' | 'pdf';

const KIND_ICON: Record<LibraryKind, keyof typeof Ionicons.glyphMap> = {
  book: 'book-outline',
  article: 'newspaper-outline',
  pdf: 'document-text-outline',
  note: 'create-outline',
  video: 'play-circle-outline',
};

export const STATUS_LABEL: Record<LibraryStatus, string> = { to_read: 'To read', reading: 'Reading', done: 'Done' };

/** Library: books, articles and PDFs with AI summaries, key ideas and flashcards. */
export function LibraryScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { db, ready, revision, bump } = useDatabase();
  const [items, setItems] = useState<LibraryItemRow[]>([]);
  const [due, setDue] = useState(0);
  const [filter, setFilter] = useState<Filter>('all');
  const [adding, setAdding] = useState(false);
  const [reviewing, setReviewing] = useState(false);

  const load = useCallback(async () => {
    if (!db) return;
    setItems(await getLibraryItems(db));
    setDue((await getDueFlashcards(db)).length);
  }, [db]);

  useEffect(() => {
    if (ready) void load();
  }, [ready, revision, load]);

  const shown = items.filter((i) => filter === 'all' || i.status === filter);

  return (
    <Screen withNav={false}>
      <StackHeader
        title="Library"
        subtitle="Read it, distil it, live it"
        right={
          <IconButton accessibilityLabel="Add to library" onPress={() => setAdding(true)}>
            <Ionicons name="add" size={22} color={ng.ink} />
          </IconButton>
        }
      />

      {due > 0 ? (
        <Pressable accessibilityRole="button" onPress={() => setReviewing(true)} className="active:opacity-80">
          <Card tone="deen" style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Ionicons name="albums-outline" size={22} color={ng.amber} />
            <View className="flex-1">
              <Text className="font-inter-semibold text-[15px] text-ng-ink">{due} flashcards due</Text>
              <Muted className="text-xs">A two-minute review keeps ideas fresh</Muted>
            </View>
            <Ionicons name="chevron-forward" size={18} color={ng.amber} />
          </Card>
        </Pressable>
      ) : null}

      <View className="flex-row flex-wrap gap-2">
        {(['all', 'to_read', 'reading', 'done'] as Filter[]).map((f) => (
          <Chip key={f} label={f === 'all' ? `All ${items.length}` : STATUS_LABEL[f]} selected={filter === f} onPress={() => setFilter(f)} />
        ))}
      </View>

      {shown.length ? (
        shown.map((it) => {
          const a = parseAnalysis(it);
          return (
            <Pressable key={it.id} accessibilityRole="button" onPress={() => navigation.navigate('LibraryItem', { id: it.id })} className="active:opacity-80">
              <Card>
                <View className="flex-row items-start gap-3">
                  <View className="h-11 w-11 items-center justify-center rounded-2xl bg-ng-raised">
                    <Ionicons name={KIND_ICON[it.kind]} size={20} color={ng.emerald} />
                  </View>
                  <View className="flex-1 gap-0.5">
                    <Text className="font-inter-semibold text-[15px] text-ng-ink" numberOfLines={2}>
                      {it.title}
                    </Text>
                    <Muted className="text-xs">{[it.author, STATUS_LABEL[it.status]].filter(Boolean).join(' · ')}</Muted>
                  </View>
                  {a ? <Tag label={`${a.keyIdeas.length} ideas`} color={ng.emerald} bg={ng.emeraldSoft} /> : null}
                </View>
                {a?.summary ? (
                  <Muted numberOfLines={2} className="leading-5">
                    {a.summary}
                  </Muted>
                ) : null}
              </Card>
            </Pressable>
          );
        })
      ) : (
        <Card>
          <Text className="font-inter-semibold text-[15px] text-ng-ink">{items.length ? 'Nothing here' : 'Start your library'}</Text>
          <Muted className="leading-5">
            Add a book by title, paste an article, drop a link or pick a PDF. AI pulls out the summary, key ideas you can turn into
            habits and tasks, and flashcards to remember them.
          </Muted>
          {!items.length ? <Button label="Add something to read" onPress={() => setAdding(true)} /> : null}
        </Card>
      )}

      <AddSourceSheet
        visible={adding}
        onClose={() => setAdding(false)}
        onAdded={(id) => {
          bump();
          setAdding(false);
          navigation.navigate('LibraryItem', { id });
        }}
      />
      <FlashcardReview visible={reviewing} onClose={() => setReviewing(false)} />
    </Screen>
  );
}

function AddSourceSheet({ visible, onClose, onAdded }: { visible: boolean; onClose: () => void; onAdded: (id: string) => void }) {
  const { db } = useDatabase();
  const [source, setSource] = useState<Source>('book');
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [text, setText] = useState('');
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setTitle('');
    setAuthor('');
    setText('');
    setUrl('');
    setError(null);
  }, [visible]);

  const add = async () => {
    if (!db) return;
    setBusy(true);
    setError(null);
    try {
      let id: string;
      if (source === 'book') id = await insertLibraryItem(db, { kind: 'book', title: title.trim(), author: author.trim() || null });
      else if (source === 'paste') id = await insertLibraryItem(db, { kind: 'article', title: title.trim() || text.trim().slice(0, 60), content: text });
      else if (source === 'link') {
        const page = await fetchArticle(url.trim());
        id = await insertLibraryItem(db, { kind: page.kind, title: page.title, author: page.author ?? null, content: page.text, source_url: url.trim() });
      } else {
        const pdf = await pickPdf();
        if (!pdf) return;
        id = await insertLibraryItem(db, { kind: 'pdf', title: title.trim() || pdf.name, author: author.trim() || null, file_uri: pdf.uri });
      }
      showToast('Added to library');
      onAdded(id);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const ok =
    source === 'book' ? title.trim().length > 0 : source === 'paste' ? text.trim().length > 40 : source === 'link' ? /^https?:\/\/\S+\.\S+/.test(url.trim()) : true;

  return (
    <Sheet visible={visible} onClose={onClose}>
      <Text className="font-display text-xl text-ng-ink">Add to library</Text>
      <Segmented<Source>
        options={[
          { value: 'book', label: 'Book' },
          { value: 'paste', label: 'Paste' },
          { value: 'link', label: 'Link' },
          { value: 'pdf', label: 'PDF' },
        ]}
        value={source}
        onChange={setSource}
      />
      {source === 'book' || source === 'pdf' ? (
        <>
          <Field label={source === 'pdf' ? 'Title (optional, uses file name)' : 'Title'} value={title} onChangeText={setTitle} placeholder="Atomic Habits" />
          <Field label="Author (optional)" value={author} onChangeText={setAuthor} placeholder="James Clear" />
        </>
      ) : null}
      {source === 'paste' ? (
        <>
          <Field label="Title (optional)" value={title} onChangeText={setTitle} placeholder="Article title" />
          <Field label="Text" value={text} onChangeText={setText} multiline placeholder="Paste the article or chapter here" style={{ maxHeight: 220 }} />
        </>
      ) : null}
      {source === 'link' ? (
        <Field
          label="Link"
          value={url}
          onChangeText={setUrl}
          autoCapitalize="none"
          keyboardType="url"
          placeholder="Article or YouTube link"
          hint="YouTube works too: Ihsan reads the video’s transcript."
        />
      ) : null}
      {source === 'pdf' ? <Muted className="text-xs">PDF analysis needs Claude as the provider. The file stays on this phone; the summary syncs.</Muted> : null}
      {error ? <Text className="font-inter text-[13px] text-ng-amber">{error}</Text> : null}
      {busy ? (
        <ActivityIndicator color={ng.emerald} />
      ) : (
        <Button label={source === 'pdf' ? 'Choose PDF' : source === 'link' ? 'Fetch & add' : 'Add'} disabled={!ok} variant={ok ? 'primary' : 'subtle'} className="h-12" onPress={() => void add()} />
      )}
      <Eyebrow className="text-[10px] text-ng-faint">Tip: in Ask AI you can also say “add flashcards for…”</Eyebrow>
    </Sheet>
  );
}
