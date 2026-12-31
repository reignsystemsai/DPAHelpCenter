// Cafe meetings: answer YES or NO here, the same as the link in the text.
import { useCallback, useEffect, useState } from 'react';
import { Alert, AppState, Linking, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import * as loc from './location';
import { ask, C, SITE } from './shared';

type Meeting = { id: string; client: string; status: string; when: string; store: { brand?: string; name: string; address: string }; alert: boolean };
const MADE_UP: Meeting[] = [
  { id: '1', client: 'Maya', status: 'pending', when: 'Saturday, Jan 16 at 2:00 PM ET', store: { name: 'Starbucks', address: '1701 SW 8th St, Miami' }, alert: false },
  { id: '2', client: 'Andre', status: 'confirmed', when: 'Sunday, Jan 17 at 11:00 AM ET', store: { name: 'Starbucks', address: '100 Chopin Plaza, Miami' }, alert: false },
];

export default function Meetings({ sample, onLocation, onSignOut }: { sample: boolean; onLocation: () => void; onSignOut: () => void }) {
  const [list, setList] = useState<Meeting[] | null>(sample ? MADE_UP : null), [said, setSaid] = useState(''), [busy, setBusy] = useState(''), [on, setOn] = useState<boolean | null>(null), [pulling, setPulling] = useState(false);
  const load = useCallback(async () => {
    loc.allowed().then(setOn).catch(() => {});
    if (sample) return;
    try { setList((await ask({ action: 'meetings', device: await loc.key() })).meetings); setSaid(''); }
    catch (e: any) { setSaid(e.status === 401 ? 'Please sign out and sign in again.' : e.message); }
  }, [sample]);
  useEffect(() => {
    load(); const t = setInterval(load, 30000), sub = AppState.addEventListener('change', (x) => { if (x === 'active') load(); });
    return () => { clearInterval(t); sub.remove(); };
  }, [load]);
  const answer = async (m: Meeting, action: 'yes' | 'no' | 'reschedule') => {
    setBusy(m.id); setSaid('');
    try {
      if (sample) setList((l) => l!.flatMap((x) => x.id !== m.id ? [x] : action === 'yes' ? [{ ...x, status: 'confirmed' }] : []));
      else { await ask({ action, realtor: m.id }); await load(); }
    } catch (e: any) { setSaid(e.message); }
    setBusy('');
  };
  const sure = (m: Meeting) => Alert.alert(`Reschedule with ${m.client}?`, `${m.client} gets a text to pick a new time.`, [{ text: 'Keep it', style: 'cancel' }, { text: 'Reschedule', style: 'destructive', onPress: () => answer(m, 'reschedule') }]);
  const button = (m: Meeting, t: string, f: () => void, red = false) => (
    <Pressable style={[s.btn, red && s.red, busy === m.id && { opacity: 0.5 }]} disabled={!!busy} onPress={f} accessibilityRole="button" accessibilityLabel={`${t}, ${m.client}`}><Text style={[s.btnText, red && { color: '#fff' }]}>{t}</Text></Pressable>
  );
  return (
    <ScrollView style={s.fill} contentContainerStyle={s.page} refreshControl={<RefreshControl refreshing={pulling} onRefresh={async () => { setPulling(true); await load(); setPulling(false); }} />}>
      <Text style={s.title} accessibilityRole="header">Meetings</Text>
      {!!said && <Text style={s.said}>{said}</Text>}
      {list?.map((m) => (
        <View key={m.id} style={s.row}>
          <Text style={s.state}>{m.alert ? 'You need to reschedule' : m.status === 'pending' ? 'Waiting for your answer' : 'Confirmed'}</Text>
          <Text style={s.name}>{m.client}</Text>
          <Text style={s.text}>{m.when}</Text>
          <Text style={s.text}>{m.store.brand || 'Starbucks'}, {m.store.address || m.store.name}</Text>
          <View style={s.btns}>{m.status === 'pending' ? <>{button(m, 'YES', () => answer(m, 'yes'), true)}{button(m, 'NO', () => answer(m, 'no'))}</> : button(m, 'Reschedule', () => sure(m), m.alert)}</View>
        </View>
      ))}
      {list && !list.length && <Text style={[s.text, s.row]}>No meetings yet. When a client picks a cafe and a time, it shows here.</Text>}
      <View style={s.row}>
        <Text style={s.head}>Location is {on === null ? '…' : on ? 'on' : 'off'}</Text>
        <Text style={s.text}>{on ? 'Clients only see times you can get to.' : 'Clients see no times until this is set to Always.'}</Text>
        <Pressable style={s.link} onPress={async () => { if (on || !(await loc.canAsk())) Linking.openSettings(); else onLocation(); }} accessibilityRole="button"><Text style={s.linkText}>{on ? 'Change in iPhone Settings' : 'Turn on location'}</Text></Pressable>
      </View>
      <View style={[s.row, s.foot]}>
        <Pressable style={s.link} onPress={() => Linking.openURL(SITE + 'privacy/')} accessibilityRole="link"><Text style={s.linkText}>Privacy policy</Text></Pressable>
        <Pressable style={s.link} onPress={onSignOut} accessibilityRole="button"><Text style={s.linkText}>Sign out</Text></Pressable>
      </View>
    </ScrollView>
  );
}
const s = StyleSheet.create({
  fill: { ...StyleSheet.absoluteFillObject, backgroundColor: '#fff' }, page: { padding: 24, paddingBottom: 48 },
  title: { fontSize: 44, lineHeight: 50, fontWeight: '600', letterSpacing: -1.6, color: C.NAVY, marginBottom: 20 }, said: { fontSize: 16, color: C.RED, marginBottom: 16 },
  row: { borderTopWidth: 1, borderColor: C.LINE, paddingVertical: 22 }, state: { fontSize: 15, fontWeight: '600', color: C.RED }, name: { fontSize: 28, lineHeight: 34, fontWeight: '600', letterSpacing: -0.8, color: C.NAVY, marginTop: 4, marginBottom: 6 },
  text: { fontSize: 17, lineHeight: 25, color: C.GREY }, head: { fontSize: 20, fontWeight: '600', color: C.NAVY, marginBottom: 4 },
  btns: { flexDirection: 'row', gap: 12, marginTop: 18 }, btn: { flex: 1, borderRadius: 3, borderWidth: 1, borderColor: C.NAVY, paddingVertical: 16, alignItems: 'center' }, red: { backgroundColor: C.RED, borderColor: C.RED },
  btnText: { fontSize: 17, fontWeight: '700', color: C.NAVY }, link: { paddingVertical: 10 }, linkText: { fontSize: 17, fontWeight: '600', color: C.NAVY, textDecorationLine: 'underline' }, foot: { flexDirection: 'row', justifyContent: 'space-between' },
});
