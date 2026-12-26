// The floating frosted glass bar, with one Home button that always returns to the first screen.
import type { ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { BlurView } from 'expo-blur';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { Lock, N, R } from './ui';

export const BAR = 122; // room the page leaves so nothing hides behind the bar
const ART: Record<string, string> = {
  Home: 'M3 11 12 3.5 21 11M5.5 9.5V20h4.7v-5.6h3.6V20h4.7V9.5', Homes: 'M10.5 4a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13ZM15.4 15.4 20.5 20.5', Saved: 'M12 20C5.5 15 3 11.8 3 8.4A4.6 4.6 0 0 1 12 6.8a4.6 4.6 0 0 1 9 1.6C21 11.8 18.500 15 12 20Z',
  'My DPA': 'M12 3.500a8.500 8.500 0 1 1 0 17 8.500 8.500 0 0 1 0-17ZM14.800 9.300c-.5-1-1.500-1.500-2.800-1.500-1.600 0-2.700.8-2.700 2 0 2.900 5.600 1.400 5.600 4.300 0 1.300-1.200 2.100-2.900 2.100-1.500 0-2.600-.6-3-1.700M12 6.200v11.600',
  Steps: 'M3.500 6.500 5.200 8.200 8.200 4.800M3.500 16.500l1.700 1.700 3-3.400M12 6.500h8.500M12 16.500h8.500', Book: 'M4 6h16v14H4ZM4 10.500h16M8.500 3.500V7.500M15.500 3.500V7.500', Docs: 'M6 3.500h8l4.500 4.500V20.500H6ZM13.500 3.500V8.500H18.500M9 12.500h6M9 16h6',
};
const Glass = ({ children, style }: { children: ReactNode; style: object }) => <View style={[b.lift, style]}><BlurView intensity={Platform.OS === 'web' ? 34 : 46} tint="light" style={[StyleSheet.absoluteFill, b.glass]} /><View style={[StyleSheet.absoluteFill, b.frost]} />{children}</View>;
const Icon = ({ n, c }: { n: string; c: string }) => ART[n] ? <Svg width={20} height={20} viewBox="0 0 24 24"><Path d={ART[n]} stroke={c} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" fill="none" /></Svg> : null;

// Each icon is its own raised button, floating over the top edge of the glass.
const Float = ({ n, on, children }: { n: string; on?: boolean; children?: ReactNode }) => <View style={[b.orb, on && { backgroundColor: R, shadowColor: R, shadowOpacity: 0.38 }]}><Icon n={n} c={on ? '#fff' : N} />{children}</View>;

export default function Bar({ items, home, locked }: { items: [string, () => void, boolean][]; home: () => void; locked: boolean }) {
  const low = Math.max(useSafeAreaInsets().bottom - 8, 12);
  return <View pointerEvents="box-none" style={[b.wrap, { bottom: low }]}>
    <View style={b.home}><Glass style={b.base}>{null}</Glass><Pressable accessibilityRole="button" accessibilityLabel="Home" onPress={home} style={({ pressed }) => [b.tap, pressed && b.down]}><Float n="Home" /><Text style={b.t}>Home</Text></Pressable></View>
    {!!items.length && <View style={b.bar}><Glass style={b.base}>{null}</Glass><View accessibilityRole="tablist" style={{ flex: 1, flexDirection: 'row', paddingHorizontal: 6 }}>{items.map(([t, f, y]) => { const shut = t === 'Book' && locked; return <Pressable key={t} accessibilityRole="tab" accessibilityLabel={shut ? 'Book, locked until pre-approved' : t === 'Homes' ? 'Search homes' : t} accessibilityState={{ selected: y }} onPress={f} style={({ pressed }) => [b.tap, pressed && b.down]}>
      {!!ART[t === 'Documents' ? 'Docs' : t] && <Float n={t === 'Documents' ? 'Docs' : t} on={y}>{shut && <View style={b.lock}><Lock /></View>}</Float>}<Text numberOfLines={1} style={[b.t, y && { color: R, fontWeight: '700' }, !ART[t === 'Documents' ? 'Docs' : t] && { fontSize: 14, paddingBottom: 8 }]}>{t === 'Homes' ? 'Search' : t === 'Documents' ? 'Docs' : t}</Text></Pressable>; })}</View></View>}
  </View>;
}
const b = StyleSheet.create({
  wrap: { position: 'absolute', left: 14, right: 14, height: 68, flexDirection: 'row', gap: 8 },
  lift: { borderRadius: 24, shadowColor: N, shadowOpacity: 0.12, shadowRadius: 14, shadowOffset: { width: 0, height: 4 } }, base: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 48 },
  glass: { borderRadius: 24, overflow: 'hidden' }, frost: { borderRadius: 24, backgroundColor: 'rgba(255,255,255,0.88)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.9)' },
  home: { width: 56 }, bar: { flex: 1 }, tap: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', gap: 4, paddingBottom: 6 }, t: { fontSize: 11, fontWeight: '600', color: N },
  orb: { width: 42, height: 42, borderRadius: 21, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', shadowColor: N, shadowOpacity: 0.24, shadowRadius: 9, shadowOffset: { width: 0, height: 6 }, elevation: 8 }, down: { transform: [{ translateY: 2 }] },
  lock: { position: 'absolute', right: -4, top: -4, transform: [{ scale: 0.66 }] },
});
