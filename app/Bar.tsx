// Floating buttons along the bottom, with one Home button that always returns to the first screen.
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { Lock, N, R } from './ui';

export const BAR = 116; // room the page leaves so nothing hides behind the bar
const ART: Record<string, string> = {
  Home: 'M3 11 12 3.5 21 11M5.5 9.5V20h4.7v-5.6h3.6V20h4.7V9.5', Homes: 'M10.5 4a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13ZM15.4 15.4 20.5 20.5', Saved: 'M12 20C5.5 15 3 11.8 3 8.4A4.6 4.6 0 0 1 12 6.8a4.6 4.6 0 0 1 9 1.6C21 11.8 18.500 15 12 20Z',
  'My DPA': 'M16.6 7.6C15.900 6 14.200 5.200 12 5.200c-2.700 0-4.600 1.300-4.600 3.300 0 4.800 9.400 2.200 9.400 7 0 2.100-2 3.400-4.800 3.400-2.500 0-4.300-1-5-2.800M12 2.500v19',
  Steps: 'M3.500 6.500 5.200 8.200 8.200 4.800M3.500 16.500l1.700 1.700 3-3.400M12 6.500h8.500M12 16.500h8.500', Book: 'M4 6h16v14H4ZM4 10.500h16M8.500 3.500V7.500M15.500 3.500V7.500', Docs: 'M6 3.500h8l4.500 4.500V20.500H6ZM13.500 3.500V8.500H18.500M9 12.500h6M9 16h6',
  // The realtor's side: a key for showings, a calendar, a message bubble, and people for the pros' clients.
  Showings: 'M7.800 11.800a4.200 4.200 0 1 1 0 8.400 4.200 4.200 0 0 1 0-8.400ZM10.800 13 20 3.800M16.300 7.500l3 3M13.300 10.500l2.200 2.200', Calendar: 'M4 6h16v14H4ZM4 10.500h16M8.500 3.500V7.500M15.500 3.500V7.500', Inbox: 'M4 5h16v11.500H11L6.500 20.500V16.500H4ZM8 9.300h8M8 12.500h5', Clients: 'M9 4.500a3.500 3.500 0 1 1 0 7 3.500 3.500 0 0 1 0-7ZM2.800 19.500c.3-3.700 2.800-5.700 6.200-5.700s5.900 2 6.200 5.700M15.500 5a3.300 3.300 0 0 1 0 6.200M17.500 14c2.200.7 3.500 2.600 3.700 5.500',
};
const Icon = ({ n, c }: { n: string; c: string }) => ART[n] ? <Svg width={18} height={18} viewBox="0 0 24 24"><Path d={ART[n]} stroke={c} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" fill="none" /></Svg> : null;

// Each icon is its own raised button. No box around the words: the page just fades to white behind them.
const Float = ({ n, on, children }: { n: string; on?: boolean; children?: ReactNode }) => <View style={[b.orb, on && { backgroundColor: R, shadowColor: R, shadowOpacity: 0.38 }]}><Icon n={n} c={on ? '#fff' : N} />{children}</View>;

export default function Bar({ items, home, here, locked }: { items: [string, () => void, boolean][]; home: () => void; here: boolean; locked: boolean }) {
  const low = Math.max(useSafeAreaInsets().bottom - 8, 12);
  return <><View pointerEvents="none" style={[b.fade, { height: low + 84 }]}><Svg width="100%" height="100%"><Defs><LinearGradient id="barfade" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor="#fff" stopOpacity={0} /><Stop offset="0.55" stopColor="#fff" stopOpacity={0.94} /><Stop offset="1" stopColor="#fff" stopOpacity={1} /></LinearGradient></Defs><Rect width="100%" height="100%" fill="url(#barfade)" /></Svg></View><View pointerEvents="box-none" style={[b.wrap, { bottom: low }]}>
    <View style={b.home}><Pressable accessibilityRole="button" accessibilityLabel="Home" accessibilityState={{ selected: here }} onPress={home} style={({ pressed }) => [b.tap, pressed && b.down]}><Float n="Home" on={here} /><Text style={[b.t, here && { color: R, fontWeight: '700' }]}>Home</Text></Pressable></View>
    {!!items.length && <View style={{ flex: items.length }}><View accessibilityRole="tablist" style={{ flex: 1, flexDirection: 'row', paddingHorizontal: 0 }}>{items.map(([t, f, y]) => { const shut = t === 'Book' && locked; return <Pressable key={t} accessibilityRole="tab" accessibilityLabel={shut ? 'Show, locked until pre-approved' : t === 'Book' ? 'Show' : t} accessibilityState={{ selected: y }} onPress={f} style={({ pressed }) => [b.tap, pressed && b.down]}>
      {!!ART[t === 'Documents' ? 'Docs' : t] && <Float n={t === 'Documents' ? 'Docs' : t} on={y}>{shut && <View style={b.lock}><Lock /></View>}</Float>}<Text numberOfLines={1} style={[b.t, y && { color: R, fontWeight: '700' }, !ART[t === 'Documents' ? 'Docs' : t] && { fontSize: 14, paddingBottom: 8 }]}>{t === 'Documents' ? 'Docs' : t === 'Book' ? 'Show' : t}</Text></Pressable>; })}</View></View>}
  </View></>;
}
const b = StyleSheet.create({
  wrap: { position: 'absolute', left: 14, right: 14, height: 60, flexDirection: 'row' },
  fade: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  home: { flex: 1 }, tap: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', gap: 5, paddingBottom: 2 }, t: { fontSize: 11, fontWeight: '600', color: N },
  orb: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', shadowColor: N, shadowOpacity: 0.24, shadowRadius: 9, shadowOffset: { width: 0, height: 6 }, elevation: 8 }, down: { transform: [{ translateY: -4 }] },
  lock: { position: 'absolute', right: -4, top: -4, transform: [{ scale: 0.66 }] },
});
