import { useEffect, useRef } from 'react';
import type { TextInput } from 'react-native';

/**
 * A ref that focuses its input shortly after mount, when `enabled`. Plain `autoFocus` inside a Modal
 * (our sheets) asks before the Modal's window has focus on Android, so the keyboard never opened.
 */
export function useAutoFocus(enabled: boolean | undefined) {
  const ref = useRef<TextInput>(null);
  useEffect(() => {
    if (!enabled) return;
    const t = setTimeout(() => ref.current?.focus(), 350);
    return () => clearTimeout(t);
  }, [enabled]);
  return ref;
}
