import 'react-native-gesture-handler';
import { registerRootComponent } from 'expo';

import App from './App';
import { registerWidgets } from './src/widgets';
import { registerNotificationTask } from './src/notifications/background';
import { registerMoneyTask } from './src/services/moneyTask';

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
registerRootComponent(App);
// Home-screen widgets (Android) run this headless task when added, updated or tapped.
registerWidgets();
// Notification buttons (Prayed, Done, Snooze) pressed while the app is closed run headless.
registerNotificationTask();
// Bank alerts → expenses, balances and income every ~15 minutes, even with the app closed.
registerMoneyTask();
