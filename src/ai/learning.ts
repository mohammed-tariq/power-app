import * as FileSystem from 'expo-file-system/legacy';
import * as DocumentPicker from 'expo-document-picker';

import type { LibraryAnalysis, LibraryItemRow } from '../db/learningRepos';
import { callAiJson } from './client';
import { getPrompt } from './prompts';
import type { AiBlock } from './types';

/**
 * Helpers shared by Library and Courses: turning a source (pasted text, web page,
 * PDF, or just a title) into model input, and picking/reading PDFs.
 */

/** Long sources are trimmed so one analysis stays affordable (~25k tokens). */
const MAX_TEXT = 100_000;
const MAX_PDF_BYTES = 12 * 1024 * 1024;

export function trimText(s: string): string {
  return s.length > MAX_TEXT ? `${s.slice(0, MAX_TEXT)}\n\n[…trimmed]` : s;
}

/** Fetches a web page and strips it to readable text. */
export type FetchedSource = { title: string; text: string; author?: string | null; kind: 'article' | 'video' };

/** Article text, or for YouTube links the video's transcript. */
export async function fetchArticle(url: string): Promise<FetchedSource> {
  const videoId = youtubeId(url);
  if (videoId) return fetchYouTube(videoId);
  const res = await fetch(url, { headers: { Accept: 'text/html' } });
  if (!res.ok) throw new Error(`Couldn’t open the page (${res.status})`);
  const html = await res.text();
  const title =
    html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)/i)?.[1] ??
    html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1] ??
    url;
  const body = html.match(/<article[\s\S]*?<\/article>/i)?.[0] ?? html.match(/<body[\s\S]*?<\/body>/i)?.[0] ?? html;
  const text = body
    .replace(/<(script|style|nav|footer|header|aside|noscript|svg)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<\/(p|div|h\d|li|br|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&rsquo;/g, '’')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n\n')
    .trim();
  if (text.length < 200) throw new Error('The page had no readable text. Paste the text instead.');
  return { title: decode(title.trim()), text: trimText(text), kind: 'article' };
}

// ── YouTube: title via oEmbed, transcript via the video's caption track ──

/** youtu.be/ID, youtube.com/watch?v=ID, /shorts/ID, /live/ID, /embed/ID */
export function youtubeId(url: string): string | null {
  const m = url
    .trim()
    .match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|live\/|embed\/))([A-Za-z0-9_-]{11})/i);
  return m ? m[1]! : null;
}

// YouTube's Android app client: its caption URLs work without a browser session.
const YT_CLIENT = { clientName: 'ANDROID', clientVersion: '20.10.38', androidSdkVersion: 34, hl: 'en' };
const YT_UA = 'com.google.android.youtube/20.10.38 (Linux; U; Android 14)';

type CaptionTrack = { baseUrl: string; languageCode: string; kind?: string; name?: { runs?: { text: string }[] } };

async function fetchYouTube(videoId: string): Promise<FetchedSource> {
  const watch = `https://www.youtube.com/watch?v=${videoId}`;
  let title = 'YouTube video';
  let author: string | null = null;
  try {
    const o = await fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(watch)}&format=json`);
    if (o.ok) {
      const j = (await o.json()) as { title?: string; author_name?: string };
      title = j.title ?? title;
      author = j.author_name ?? null;
    }
  } catch {
    // title is optional
  }

  const res = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': YT_UA },
    body: JSON.stringify({ context: { client: YT_CLIENT }, videoId }),
  });
  if (!res.ok) throw new Error(`Couldn’t reach YouTube (${res.status}). Try again.`);
  const player = (await res.json()) as {
    playabilityStatus?: { status?: string; reason?: string };
    captions?: { playerCaptionsTracklistRenderer?: { captionTracks?: CaptionTrack[] } };
  };
  const tracks = player.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [];
  if (!tracks.length) {
    throw new Error(
      player.playabilityStatus?.status && player.playabilityStatus.status !== 'OK'
        ? `YouTube says: ${player.playabilityStatus.reason ?? 'this video isn’t available'}`
        : 'This video has no captions, so there’s no transcript to read. Add it as a Book with its title instead.',
    );
  }
  // Prefer English made by people, then English auto-captions, then anything.
  const en = (t: CaptionTrack) => t.languageCode.startsWith('en');
  const track = tracks.find((t) => en(t) && t.kind !== 'asr') ?? tracks.find(en) ?? tracks[0]!;
  const cap = await fetch(`${track.baseUrl.replace(/&fmt=[^&]+/, '')}&fmt=json3`, { headers: { 'User-Agent': YT_UA } });
  if (!cap.ok) throw new Error('Couldn’t download the transcript. Try again in a minute.');
  const data = (await cap.json()) as { events?: { segs?: { utf8?: string }[] }[] };
  const text = (data.events ?? [])
    .map((e) => (e.segs ?? []).map((g) => g.utf8 ?? '').join(''))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length < 100) throw new Error('The transcript came back empty. Try another video.');
  const lang = track.languageCode.startsWith('en') ? '' : ` (transcript in ${track.languageCode})`;
  return { title: decode(title) + lang, text: trimText(text), author, kind: 'video' };
}

const decode = (s: string) => s.replace(/&amp;/g, '&').replace(/&#39;|&rsquo;/g, '’').replace(/&quot;/g, '"');

/** Lets the user pick a PDF and keeps a private copy (only the analysis syncs, not the file). */
export async function pickPdf(): Promise<{ uri: string; name: string } | null> {
  const res = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', copyToCacheDirectory: true });
  if (res.canceled || !res.assets?.[0]) return null;
  const a = res.assets[0];
  if (a.size && a.size > MAX_PDF_BYTES) throw new Error('That PDF is over 12 MB. Try a smaller one or paste the key chapters.');
  const dir = `${FileSystem.documentDirectory}library/`;
  await FileSystem.makeDirectoryAsync(dir, { intermediates: true }).catch(() => undefined);
  const dest = `${dir}${Date.now()}.pdf`;
  await FileSystem.copyAsync({ from: a.uri, to: dest });
  return { uri: dest, name: a.name.replace(/\.pdf$/i, '') };
}

/** Model input describing a source: its text, the PDF itself, or just title/author. */
export async function sourceBlocks(src: {
  title: string;
  author?: string | null;
  kind?: string;
  content?: string | null;
  file_uri?: string | null;
  source_url?: string | null;
}): Promise<AiBlock[]> {
  const head = [`Title: ${src.title}`, src.author ? `Author: ${src.author}` : null, src.kind ? `Type: ${src.kind}` : null, src.source_url ? `URL: ${src.source_url}` : null]
    .filter(Boolean)
    .join('\n');
  if (src.file_uri) {
    const info = await FileSystem.getInfoAsync(src.file_uri);
    if (info.exists) {
      const data = await FileSystem.readAsStringAsync(src.file_uri, { encoding: FileSystem.EncodingType.Base64 });
      return [
        { type: 'document', mediaType: 'application/pdf', data, title: src.title },
        { type: 'text', text: head },
      ];
    }
  }
  if (src.content?.trim()) return [{ type: 'text', text: `${head}\n\n---\n${trimText(src.content)}` }];
  return [{ type: 'text', text: `${head}\n\n(No text provided: use what is well known about this work.)` }];
}

export async function analyseLibraryItem(item: LibraryItemRow): Promise<LibraryAnalysis> {
  const { value } = await callAiJson<LibraryAnalysis>({
    feature: 'library',
    tier: 'smart',
    system: await getPrompt('library'),
    messages: [{ role: 'user', content: await sourceBlocks(item) }],
    // Generous: Gemini's thinking counts towards this, and a cut-off reply is unreadable JSON.
    maxTokens: 8000,
  });
  return {
    summary: String(value.summary ?? ''),
    keyIdeas: Array.isArray(value.keyIdeas) ? value.keyIdeas : [],
    quotes: Array.isArray(value.quotes) ? value.quotes : [],
    flashcards: Array.isArray(value.flashcards) ? value.flashcards.filter((f) => f?.front && f?.back) : [],
  };
}
