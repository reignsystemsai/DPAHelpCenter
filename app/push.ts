// Phone alerts. Older builds don't have this piece, so it's only opened when it's really there.
import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import Constants from 'expo-constants';

export const can = () => Platform.OS === 'ios' && !!requireOptionalNativeModule('ExpoPushTokenManager') && !!requireOptionalNativeModule('ExpoNotificationPermissionsModule');
type Lib = typeof import('expo-notifications');
const lib = (): Lib => require('expo-notifications');
// Asks once, then hands back this phone's address for alerts. Null means they said no.
export async function turnOn(): Promise<string | null> {
  const n = lib(), p = await n.getPermissionsAsync(), ok = p.granted || (await n.requestPermissionsAsync()).granted; if (!ok) return null;
  return (await n.getExpoPushTokenAsync({ projectId: Constants.expoConfig?.extra?.eas?.projectId })).data;
}
// Shows alerts even with the app open, and opens the Alerts page when one is tapped.
export function listen(open: () => void) {
  if (!can()) return () => {}; const n = lib(); n.setNotificationHandler({ handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }) });
  const go = (r: { notification: { request: { content: { data?: Record<string, unknown> } } } } | null) => { if (r?.notification.request.content.data?.go === 'alerts') open(); };
  n.getLastNotificationResponseAsync().then(go).catch(() => {}); const s = n.addNotificationResponseReceivedListener(go); return () => s.remove();
}
