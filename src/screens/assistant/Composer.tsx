import React, { useEffect, useRef, useState } from 'react';
import { Image, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as ImagePicker from 'expo-image-picker';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';

import { showAlert } from '../../components/Dialog';
import { Button } from '../../components/ui';
import { Sheet } from '../../components/ui/kit';
import type { AiBlock } from '../../ai/types';
import { ng } from '../../theme/nightGarden';

/** A photo or PDF waiting to be sent with the next message. `data` is base64. */
export type Attachment = { id: string; kind: 'image' | 'pdf'; uri: string; name: string; mediaType: string; data: string };

/** What a sent message shows for its attachments (the file data isn't kept in the chat). */
export type SentAttachment = Pick<Attachment, 'kind' | 'uri' | 'name'>;

const MAX_PDF_BYTES = 8 * 1024 * 1024;

export const attachmentBlocks = (list: Attachment[]): AiBlock[] =>
  list.map((a) =>
    a.kind === 'image' ? { type: 'image', mediaType: a.mediaType, data: a.data } : { type: 'document', mediaType: a.mediaType, data: a.data, title: a.name },
  );

/** Photos are shrunk to 1280px JPEG before sending: plenty for a receipt, a fraction of the upload. */
async function imageAttachment(uri: string, name: string): Promise<Attachment> {
  const out = await manipulateAsync(uri, [{ resize: { width: 1280 } }], { compress: 0.7, format: SaveFormat.JPEG, base64: true });
  return { id: `${Date.now()}`, kind: 'image', uri: out.uri, name, mediaType: 'image/jpeg', data: out.base64 ?? '' };
}

export type AttachSource = 'camera' | 'gallery' | 'pdf';

/** Opens the camera, the photo picker or a PDF picker and returns what was chosen, ready to send to the AI. */
export async function pickAttachments(from: AttachSource, already = 0): Promise<Attachment[]> {
  try {
    if (from === 'pdf') {
      const res = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', copyToCacheDirectory: true });
      const f = res.canceled ? null : res.assets[0];
      if (!f) return [];
      if ((f.size ?? 0) > MAX_PDF_BYTES) {
        showAlert('PDF too large', 'Pick a PDF under 8 MB, or share just the pages you need.');
        return [];
      }
      const data = await FileSystem.readAsStringAsync(f.uri, { encoding: FileSystem.EncodingType.Base64 });
      return [{ id: `${Date.now()}`, kind: 'pdf', uri: f.uri, name: f.name, mediaType: 'application/pdf', data }];
    }
    const perm = from === 'camera' ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      showAlert('Permission needed', `Allow ${from === 'camera' ? 'the camera' : 'photos'} for Ihsan in your phone settings.`);
      return [];
    }
    const res =
      from === 'camera'
        ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1 })
        : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1, allowsMultipleSelection: true, selectionLimit: 4 });
    if (res.canceled) return [];
    const added = await Promise.all(res.assets.map((a, k) => imageAttachment(a.uri, a.fileName ?? `Photo ${already + k + 1}`)));
    return added.map((a, k) => ({ ...a, id: `${a.id}_${k}` }));
  } catch (e) {
    showAlert('Couldn’t attach that', e instanceof Error ? e.message : String(e));
    return [];
  }
}

/**
 * Ask AI's message box: text, a mic that types what you say (on-device speech recognition), and a paperclip for
 * photos (camera or gallery) and PDFs.
 */
export function Composer({
  value,
  onChange,
  attachments,
  onAttachments,
  onSend,
  canSend,
  locked,
  listenKey,
}: {
  value: string;
  onChange: (t: string) => void;
  attachments: Attachment[];
  onAttachments: (a: Attachment[]) => void;
  onSend: () => void;
  /** False while the AI is busy. */
  canSend: boolean;
  /** A confirm card is waiting: no new messages until it's decided. */
  locked: boolean;
  /** Changes to start the mic (opened from the widget's mic). */
  listenKey?: number;
}) {
  const [listening, setListening] = useState(false);
  const [picking, setPicking] = useState(false);
  /** Text typed before the mic started plus every finished stretch of speech; new speech is appended to it. */
  const before = useRef('');

  useSpeechRecognitionEvent('result', (e) => {
    const said = (e.results[0]?.transcript ?? '').trim();
    const text = `${before.current}${before.current && said ? ' ' : ''}${said}`;
    onChange(text);
    // After a pause Android starts a fresh segment whose results hold only the new words, so keep each finished one.
    if (e.isFinal) before.current = text;
  });
  useSpeechRecognitionEvent('end', () => setListening(false));
  useSpeechRecognitionEvent('error', (e) => {
    setListening(false);
    // "no-speech" just means silence; anything else is worth saying.
    if (e.error !== 'no-speech' && e.error !== 'aborted') showAlert('Couldn’t listen', e.message || e.error);
  });

  const toggleMic = async () => {
    if (listening) {
      ExpoSpeechRecognitionModule.stop();
      return;
    }
    const perm = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
    if (!perm.granted) {
      showAlert('Microphone is off', 'Allow the microphone for Ihsan in your phone settings to talk to Ask AI.');
      return;
    }
    before.current = value.trim();
    setListening(true);
    ExpoSpeechRecognitionModule.start({ lang: 'en-US', interimResults: true, continuous: true, addsPunctuation: true });
  };

  useEffect(() => {
    if (listenKey && !listening) void toggleMic();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listenKey]);

  const add = async (from: AttachSource) => {
    setPicking(false);
    const added = await pickAttachments(from, attachments.length);
    if (added.length) onAttachments([...attachments, ...added]);
  };

  const ready = canSend && !locked && (value.trim().length > 0 || attachments.length > 0);

  return (
    <View className="gap-2 border-t border-ng-line bg-ng-bg px-4 py-3">
      {attachments.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2">
          {attachments.map((a) => (
            <View key={a.id} className="relative">
              {a.kind === 'image' ? (
                <Image source={{ uri: a.uri }} style={{ width: 64, height: 64, borderRadius: 12 }} />
              ) : (
                <View className="h-16 w-28 justify-center gap-0.5 rounded-xl border border-ng-line bg-ng-card px-2">
                  <Ionicons name="document-text-outline" size={18} color={ng.amber} />
                  <Text numberOfLines={1} className="font-inter text-[11px] text-ng-ink">
                    {a.name}
                  </Text>
                </View>
              )}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remove ${a.name}`}
                hitSlop={8}
                onPress={() => onAttachments(attachments.filter((x) => x.id !== a.id))}
                className="absolute -right-1.5 -top-1.5 h-6 w-6 items-center justify-center rounded-full bg-ng-raised"
              >
                <Ionicons name="close" size={14} color={ng.ink} />
              </Pressable>
            </View>
          ))}
        </ScrollView>
      ) : null}

      <View className="flex-row items-end gap-2">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Attach a photo or PDF"
          disabled={locked}
          onPress={() => setPicking(true)}
          className="h-[46px] w-10 items-center justify-center"
        >
          <Ionicons name="attach" size={24} color={locked ? ng.faint : ng.muted} />
        </Pressable>
        <TextInput
          value={value}
          onChangeText={onChange}
          placeholder={locked ? 'Confirm or skip the card above' : listening ? 'Listening…' : 'Ask or tell me something…'}
          placeholderTextColor={listening ? ng.emerald : ng.faint}
          editable={!locked}
          multiline
          onSubmitEditing={() => ready && onSend()}
          submitBehavior="submit"
          returnKeyType="send"
          accessibilityLabel="Message"
          className="max-h-[120px] min-h-[46px] flex-1 rounded-[22px] border bg-ng-card px-4 py-3 font-inter text-[15px] text-ng-ink"
          style={{ borderColor: listening ? ng.emerald : ng.line }}
        />
        {ready && !listening ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Send"
            onPress={onSend}
            className="h-[46px] w-[46px] items-center justify-center rounded-full bg-ng-emerald"
          >
            <Ionicons name="arrow-up" size={20} color={ng.bg} />
          </Pressable>
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={listening ? 'Stop listening' : 'Speak'}
            disabled={locked}
            onPress={() => void toggleMic()}
            className="h-[46px] w-[46px] items-center justify-center rounded-full"
            style={{ backgroundColor: listening ? ng.danger : ng.raised }}
          >
            <Ionicons name={listening ? 'stop' : 'mic'} size={20} color={listening ? ng.bg : locked ? ng.faint : ng.emerald} />
          </Pressable>
        )}
      </View>

      <Sheet visible={picking} onClose={() => setPicking(false)}>
        <Text className="font-display text-xl text-ng-ink">Attach</Text>
        <Button label="Take a photo" variant="outline" onPress={() => void add('camera')} />
        <Button label="Choose photos" variant="outline" onPress={() => void add('gallery')} />
        <Button label="Choose a PDF" variant="outline" onPress={() => void add('pdf')} />
      </Sheet>
    </View>
  );
}
