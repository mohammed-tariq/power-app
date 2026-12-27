import { cssInterop } from 'nativewind';
import { KeyboardAvoidingView, KeyboardAwareScrollView } from 'react-native-keyboard-controller';

// NativeWind styles only the components it knows; teach it the keyboard library's views
// (className="flex-1 justify-end" on sheets, contentContainerClassName on Screen).
cssInterop(KeyboardAvoidingView, { className: 'style' });
cssInterop(KeyboardAwareScrollView, { className: 'style', contentContainerClassName: 'contentContainerStyle' });
