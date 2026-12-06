import React, { useEffect, useRef, useState } from 'react';
import { Animated, Modal, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { fonts, ng } from '../theme/nightGarden';

/**
 * Night Garden dialogs and toasts. `showAlert` takes the same arguments as `Alert.alert`
 * so call sites stay familiar; `showToast` is for quick confirmations that need no answer.
 * Render <DialogHost /> once near the app root.
 */

export type DialogButton = {
  text: string;
  style?: 'default' | 'cancel' | 'destructive';
  onPress?: () => void;
};

type DialogState = { title: string; message?: string; buttons: DialogButton[] };
type ToastState = { message: string; key: number };

let pushDialog: ((d: DialogState) => void) | null = null;
let pushToast: ((t: ToastState) => void) | null = null;

export function showAlert(title: string, message?: string, buttons?: DialogButton[]) {
  const d = { title, message, buttons: buttons?.length ? buttons : [{ text: 'OK' }] };
  if (pushDialog) pushDialog(d);
}

export function showToast(message: string) {
  if (pushToast) pushToast({ message, key: Date.now() });
}

const TOAST_MS = 2600;

export function DialogHost() {
  const insets = useSafeAreaInsets();
  const [queue, setQueue] = useState<DialogState[]>([]);
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    pushDialog = (d) => setQueue((q) => [...q, d]);
    pushToast = setToast;
    return () => {
      pushDialog = null;
      pushToast = null;
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    toastAnim.setValue(0);
    Animated.timing(toastAnim, { toValue: 1, duration: 180, useNativeDriver: true }).start();
    const id = setTimeout(() => {
      Animated.timing(toastAnim, { toValue: 0, duration: 180, useNativeDriver: true }).start(() => setToast(null));
    }, TOAST_MS);
    return () => clearTimeout(id);
  }, [toast, toastAnim]);

  const current = queue[0];
  const close = (b?: DialogButton) => {
    setQueue((q) => q.slice(1));
    // Run after the dialog closes so a follow-up dialog or navigation isn't swallowed.
    if (b?.onPress) setTimeout(b.onPress, 0);
  };
  const cancelButton = current?.buttons.find((b) => b.style === 'cancel');
  const destructive = current?.buttons.some((b) => b.style === 'destructive');
  const stacked = (current?.buttons.length ?? 0) > 2;

  return (
    <>
      <Modal visible={!!current} transparent animationType="fade" onRequestClose={() => close(cancelButton)} statusBarTranslucent>
        <Pressable
          className="flex-1 items-center justify-center px-7"
          style={{ backgroundColor: 'rgba(5,8,7,0.72)' }}
          onPress={() => (cancelButton ? close(cancelButton) : undefined)}
          accessibilityLabel={cancelButton ? 'Dismiss' : undefined}
        >
          {current ? (
            <Pressable
              accessibilityViewIsModal
              accessibilityRole="alert"
              onPress={(e) => e.stopPropagation()}
              className="w-full max-w-[360px] gap-4 rounded-[26px] border border-ng-line bg-ng-card p-5"
            >
              <View
                className="h-11 w-11 items-center justify-center rounded-[14px]"
                style={{ backgroundColor: destructive ? '#2A1C12' : ng.emeraldSoft }}
              >
                <Ionicons
                  name={destructive ? 'trash-outline' : current.buttons.length > 1 ? 'help-circle-outline' : 'checkmark-circle-outline'}
                  size={22}
                  color={destructive ? ng.danger : ng.emerald}
                />
              </View>
              <View className="gap-1.5">
                <Text accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 20, color: ng.ink }}>
                  {current.title}
                </Text>
                {current.message ? (
                  <Text style={{ fontFamily: fonts.inter, fontSize: 15, lineHeight: 22, color: ng.muted }}>{current.message}</Text>
                ) : null}
              </View>
              <View className={stacked ? 'gap-2' : 'flex-row gap-2'}>
                {current.buttons.map((b) => {
                  const isCancel = b.style === 'cancel';
                  const isDestructive = b.style === 'destructive';
                  return (
                    <Pressable
                      key={b.text}
                      accessibilityRole="button"
                      onPress={() => close(b)}
                      className={`h-12 items-center justify-center rounded-[14px] px-3 active:opacity-80 ${stacked ? '' : 'flex-1'}`}
                      style={
                        isCancel
                          ? { borderWidth: 1, borderColor: ng.line }
                          : { backgroundColor: isDestructive ? ng.danger : ng.emerald }
                      }
                    >
                      <Text style={{ fontFamily: fonts.interSemibold, fontSize: 15, color: isCancel ? ng.ink : ng.bg }}>{b.text}</Text>
                    </Pressable>
                  );
                })}
              </View>
            </Pressable>
          ) : null}
        </Pressable>
      </Modal>

      {toast ? (
        <Animated.View
          pointerEvents="none"
          accessibilityLiveRegion="polite"
          style={{
            position: 'absolute',
            left: 20,
            right: 20,
            bottom: insets.bottom + 96,
            opacity: toastAnim,
            transform: [{ translateY: toastAnim.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }],
          }}
        >
          <View className="flex-row items-center gap-3 rounded-2xl border border-ng-emerald-line bg-ng-raised px-4 py-3.5">
            <Ionicons name="checkmark-circle" size={20} color={ng.emerald} />
            <Text className="flex-1 font-inter-medium text-sm text-ng-ink">{toast.message}</Text>
          </View>
        </Animated.View>
      ) : null}
    </>
  );
}
