// Where this phone is, so clients are only offered times its owner can get to.
// The server keeps the latest position only. Nothing is sent until the person signs in and allows it.
import * as BackgroundTask from 'expo-background-task';
import * as Location from 'expo-location';
import * as SecureStore from 'expo-secure-store';
import * as TaskManager from 'expo-task-manager';
import { API } from './shared';

const MOVED = 'dpa-moved', STILL = 'dpa-still-here', KEY = 'dpa_device';
const KEEP = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK }; // readable while the phone is locked

async function send(body: object) {
  const device = await SecureStore.getItemAsync(KEY, KEEP);
  if (!device) return;
  const r = await fetch(API, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...body, device }) }).catch(() => null);
  if (r?.status === 401) await SecureStore.deleteItemAsync(KEY, KEEP); // replaced by a newer phone: pair again at the next sign-in
}
const at = (p: Location.LocationObject) => send({ action: 'location', lat: p.coords.latitude, lng: p.coords.longitude, at: p.timestamp });

// The phone moved about half a mile.
TaskManager.defineTask(MOVED, async ({ data, error }: any) => {
  const last = data?.locations?.at(-1);
  if (!error && last) await at(last);
});
// The phone hasn't moved: check in now and then, so a quiet phone isn't taken for one that is off.
TaskManager.defineTask(STILL, async () => {
  try { await now(); return BackgroundTask.BackgroundTaskResult.Success; } catch { return BackgroundTask.BackgroundTaskResult.Failed; }
});

export const allowed = async () => (await Location.getBackgroundPermissionsAsync()).granted;
// Once someone has said no, only iPhone Settings can change it.
export const canAsk = async () => (await Location.getForegroundPermissionsAsync()).canAskAgain;
export const signedIn = async () => !!(await SecureStore.getItemAsync(KEY, KEEP));
export const key = () => SecureStore.getItemAsync(KEY, KEEP);
export const remember = (device: string) => SecureStore.setItemAsync(KEY, device, KEEP);

async function now() {
  if (!(await allowed())) return send({ action: 'location_off' });
  const p = (await Location.getLastKnownPositionAsync({ maxAge: 10 * 60000 })) ?? (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));
  if (p) await at(p);
}

// Asks once. iPhone shows "While Using" first, then "Always".
export async function ask() {
  if (!(await Location.requestForegroundPermissionsAsync()).granted) return false;
  return (await Location.requestBackgroundPermissionsAsync()).granted;
}

// Safe to call every time the app opens.
export async function start() {
  if (!(await signedIn())) return;
  if (!(await allowed())) return now();
  if (!(await Location.hasStartedLocationUpdatesAsync(MOVED))) await Location.startLocationUpdatesAsync(MOVED, {
    accuracy: Location.Accuracy.Balanced, distanceInterval: 800, pausesUpdatesAutomatically: false,
    activityType: Location.ActivityType.OtherNavigation, showsBackgroundLocationIndicator: false,
  });
  await BackgroundTask.registerTaskAsync(STILL, { minimumInterval: 60 }).catch(() => {});
  await now();
}

// Signing out: the server forgets where this phone is, and the phone stops reporting.
export async function forget() {
  await send({ action: 'location_off' });
  if (await Location.hasStartedLocationUpdatesAsync(MOVED).catch(() => false)) await Location.stopLocationUpdatesAsync(MOVED).catch(() => {});
  await BackgroundTask.unregisterTaskAsync(STILL).catch(() => {});
  await SecureStore.deleteItemAsync(KEY, KEEP);
}
