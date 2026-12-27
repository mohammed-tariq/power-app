import AsyncStorage from '@react-native-async-storage/async-storage';

/** Source keys of SMS payments the user deleted from Money (synced), so reading the same message never logs them again. */
const DELETED_KEY = '@power_app_payments_deleted';

export async function getDeletedPayments(): Promise<string[]> {
  try {
    return JSON.parse((await AsyncStorage.getItem(DELETED_KEY)) ?? '[]') as string[];
  } catch {
    return [];
  }
}

export async function rememberDeletedPayment(source: string): Promise<void> {
  const all = new Set(await getDeletedPayments());
  all.add(source);
  await AsyncStorage.setItem(DELETED_KEY, JSON.stringify([...all].slice(-1000)));
}
