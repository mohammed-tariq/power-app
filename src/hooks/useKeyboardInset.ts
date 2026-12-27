import { useKeyboardState } from 'react-native-keyboard-controller';

/**
 * How far the on-screen keyboard covers the bottom of the window (0 when it's closed), from
 * react-native-keyboard-controller. With the translucent navigation bar set on KeyboardProvider the
 * height runs to the screen's bottom edge, so a screen drawn edge to edge can pad its bottom by it.
 * React Native's own keyboardDidShow measured once, mid-animation, and was often too small.
 */
export function useKeyboardInset(): number {
  return useKeyboardState((s) => (s.isVisible ? s.height : 0));
}
