import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Ask AI conversations kept on this phone: a list of past chats plus which one is open.
 * Items and transcript are stored as the screen produced them; this module doesn't look inside.
 */

const MAX_CHATS = 30;

export type StoredChat<I = unknown, M = unknown> = {
  id: string;
  title: string;
  updatedAt: number;
  items: I[];
  transcript: M[];
};

/**
 * A list of saved conversations under one storage prefix: the main Ask AI chat uses the default, each expert its own.
 * The default store also folds in the single chat saved before history existed.
 */
export function chatStore(prefix = '@power_app_ai') {
  const CHATS_KEY = `${prefix}_chats`;
  const CURRENT_KEY = `${prefix}_chat_current`;
  const LEGACY_KEY = prefix === '@power_app_ai' ? '@power_app_ai_chat' : null;

  async function readAll<I, M>(): Promise<StoredChat<I, M>[]> {
    try {
      const raw = await AsyncStorage.getItem(CHATS_KEY);
      if (raw) return JSON.parse(raw) as StoredChat<I, M>[];
      const legacy = LEGACY_KEY ? await AsyncStorage.getItem(LEGACY_KEY) : null;
      if (!legacy || !LEGACY_KEY) return [];
      const s = JSON.parse(legacy) as { items: I[]; transcript: M[] };
      const chat: StoredChat<I, M> = { id: `chat_${Date.now()}`, title: 'Earlier chat', updatedAt: Date.now(), ...s };
      await AsyncStorage.multiSet([
        [CHATS_KEY, JSON.stringify([chat])],
        [CURRENT_KEY, chat.id],
      ]);
      await AsyncStorage.removeItem(LEGACY_KEY);
      return [chat];
    } catch {
      return [];
    }
  }

  const writeAll = (chats: StoredChat[]) => AsyncStorage.setItem(CHATS_KEY, JSON.stringify(chats.slice(0, MAX_CHATS)));
  const setCurrent = (id: string | null) => (id ? AsyncStorage.setItem(CURRENT_KEY, id) : AsyncStorage.removeItem(CURRENT_KEY));

  return {
    /** All chats, most recent first. */
    async list<I, M>(): Promise<StoredChat<I, M>[]> {
      return (await readAll<I, M>()).sort((a, b) => b.updatedAt - a.updatedAt);
    },
    /** The chat that was open last time, if it still exists. */
    async current<I, M>(): Promise<StoredChat<I, M> | null> {
      const [chats, id] = await Promise.all([readAll<I, M>(), AsyncStorage.getItem(CURRENT_KEY)]);
      return chats.find((c) => c.id === id) ?? null;
    },
    setCurrent,
    /** Inserts or replaces a chat and makes it the open one. */
    async save<I, M>(chat: StoredChat<I, M>): Promise<void> {
      const chats = await readAll<I, M>();
      await writeAll([chat, ...chats.filter((c) => c.id !== chat.id)] as StoredChat[]);
      await setCurrent(chat.id);
    },
    async remove(id: string): Promise<void> {
      await writeAll((await readAll()).filter((c) => c.id !== id));
      if ((await AsyncStorage.getItem(CURRENT_KEY)) === id) await setCurrent(null);
    },
    async clear(): Promise<void> {
      await AsyncStorage.multiRemove([CHATS_KEY, CURRENT_KEY, ...(LEGACY_KEY ? [LEGACY_KEY] : [])]);
    },
  };
}

/** A short title from the first thing the user asked. */
export function chatTitle(firstUserText: string): string {
  const t = firstUserText.replace(/\s+/g, ' ').trim();
  return t.length > 48 ? `${t.slice(0, 47)}…` : t || 'New chat';
}
