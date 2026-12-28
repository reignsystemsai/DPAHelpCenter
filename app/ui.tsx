// Shared pieces and brand styles.
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Alert, Animated, Linking, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Slider from '@react-native-community/slider';
import Svg, { Path, Rect } from 'react-native-svg';

export const N = '#021124', R = '#D22630', M = '#4F5C78', L = '#CFD6E3', W = '#EEF3FB', G = '#6B7689';
export const open = (u: string) => Linking.openURL(u).catch(() => Alert.alert("That didn't open", 'Please try again.'));
export const Lock = () => <Svg width={14} height={16} viewBox="0 0 14 16"><Rect x={1} y={7} width={12} height={8} rx={1.5} fill={G} /><Path d="M4 7V4.5a3 3 0 0 1 6 0V7" fill="none" stroke={G} strokeWidth={1.8} /></Svg>;
// Soft grey shapes where the content is about to land, for the moments that need the internet. Never the word "loading".
export const Wait = ({ rows = 3, tall = 76 }: { rows?: number; tall?: number }) => { const o = useRef(new Animated.Value(0.45)).current;
  useEffect(() => { const go = (toValue: number) => Animated.timing(o, { toValue, duration: 800, useNativeDriver: true }), a = Animated.loop(Animated.sequence([go(1), go(0.45)])); a.start(); return () => a.stop(); }, []);
  return <Animated.View accessibilityLabel="One moment" style={{ opacity: o, gap: 14, paddingVertical: 6 }}>{Array.from({ length: rows }, (_, i) => <View key={i} style={{ height: tall, borderRadius: 10, backgroundColor: W }} />)}</Animated.View>; };
export const H = ({ children, big }: { children: ReactNode; big?: boolean }) => <Text accessibilityRole="header" style={big ? s.h1 : s.h2}>{children}</Text>;
// On a computer every button lifts under the mouse. A phone has no mouse, so it lifts under the finger.
export const LIFT = { dataSet: { lift: '1' } } as object, up = { transform: [{ translateY: -3 }], shadowColor: N, shadowOpacity: 0.26, shadowRadius: 12, shadowOffset: { width: 0, height: 8 }, elevation: 8 };
if (Platform.OS === 'web' && typeof document !== 'undefined') { const c = document.createElement('style'); c.textContent = '[role=button],[role=tab]{transition:transform .18s ease,box-shadow .18s ease}@media(hover:hover){[role=button]:not([aria-disabled=true]):not([disabled]):hover,[role=tab]:hover{transform:translateY(-3px)!important}[data-lift]:not([aria-disabled=true]):not([disabled]):hover{box-shadow:0 10px 20px rgba(2,17,36,.24)!important}}@media(prefers-reduced-motion:reduce){[role=button],[role=tab]{transition:none}}'; document.head.appendChild(c); }
export const Btn = ({ t, on, line, off, dark }: { t: string; on: () => void; line?: boolean; off?: boolean; dark?: boolean }) => (
  <Pressable accessibilityRole="button" disabled={off} onPress={on} {...LIFT} style={({ pressed }) => [s.btn, dark && { backgroundColor: N }, line && s.line, off && s.off, pressed && up]}><Text style={[s.btnT, line && { color: N, fontSize: 16, fontWeight: '600' as const }, off && { color: '#6B7689' }]}>{t}</Text></Pressable>
);
// One way back everywhere: a floating arrow, no words and no lines.
// Close: the same red stroke as Back, with nothing around it.
export const Shut = () => <Svg width={22} height={22} viewBox="0 0 24 24"><Path d="M5 5 19 19M19 5 5 19" stroke={R} strokeWidth={2.8} strokeLinecap="round" fill="none" /></Svg>;
export const Back = ({ on }: { on: () => void }) => <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={on} hitSlop={6} style={({ pressed }) => [{ width: 46, height: 46, borderRadius: 23, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', shadowColor: N, shadowOpacity: 0.2, shadowRadius: 12, shadowOffset: { width: 0, height: 5 }, elevation: 6 }, { outlineStyle: 'none', outlineWidth: 0 } as object, pressed && up]}><Svg width={22} height={22} viewBox="0 0 24 24"><Path d="M19 12H5.500M11.500 5.500 5 12l6.500 6.500" stroke={R} strokeWidth={2.600} strokeLinecap="round" strokeLinejoin="round" fill="none" /></Svg></Pressable>;
export const Opt = ({ t, sel, on }: { t: string; sel: boolean; on: () => void }) => (
  <Pressable accessibilityRole="button" accessibilityState={{ selected: sel }} onPress={on} {...LIFT} style={({ pressed }) => [s.opt, { backgroundColor: sel ? N : '#fff' }, pressed && up]}><Text style={[s.optT, sel && { color: '#fff' }]}>{t}</Text></Pressable>
);
export function Slide({ label, v, min, max, step, show, on }: { label: string; v: number; min: number; max: number; step: number; show: (n: number) => string; on: (n: number) => void }) {
  return <View><View style={s.pair}><Text style={s.mut}>{label}</Text><Text style={s.val}>{show(v)}</Text></View>
    <Slider style={{ height: 44 }} accessibilityLabel={label} minimumValue={min} maximumValue={max} step={step} value={v} onValueChange={on} minimumTrackTintColor={R} maximumTrackTintColor={L} thumbTintColor={R} /></View>;
}
export const Field = ({ label, v, on, ...p }: { label: string; v: string; on: (t: string) => void } & Record<string, unknown>) => (
  <View style={{ gap: 6 }}><Text style={s.lab}>{label}</Text><TextInput accessibilityLabel={label} value={v} onChangeText={on} placeholderTextColor={G} style={s.inp} {...p} /></View>
);

// A US mobile number that formats itself: +1 is already there, and the dashes come in as you type.
export const dash = (t: string) => { const d = t.replace(/\D/g, '').replace(/^1/, '').slice(0, 10); return [d.slice(0, 3), d.slice(3, 6), d.slice(6)].filter(Boolean).join('-'); };
export const Phone = ({ v, on, box }: { v: string; on: (t: string) => void; box?: RefObject<TextInput | null> }) => {
  const [here, setOn] = useState(false);
  return <View style={{ gap: 6 }}><Text style={s.lab}>Mobile number</Text><View style={[s.inp, { flexDirection: 'row', alignItems: 'center', gap: 10 }, here && { borderColor: N, borderWidth: 2, paddingHorizontal: 13 }]}><Text style={{ fontSize: 17, fontWeight: '600', color: N }}>+1</Text><View style={{ width: 1, height: 24, backgroundColor: L }} />
    <TextInput ref={box} accessibilityLabel="Mobile number" value={dash(v)} onChangeText={(t) => on(dash(t))} keyboardType="phone-pad" textContentType="telephoneNumber" autoComplete="tel" placeholder="305-555-0123" placeholderTextColor={G} maxLength={18} onFocus={() => setOn(true)} onBlur={() => setOn(false)} style={[{ flex: 1, minWidth: 0, height: 50, fontSize: 17, color: N }, { outlineStyle: 'none', outlineWidth: 0 } as object]} /></View></View>;
};

// A real address, one box per part, so nothing gets left out or run together.
export type Adr = { st: string; apt: string; city: string; state: string; zip: string };
export const NOWHERE: Adr = { st: '', apt: '', city: '', state: 'FL', zip: '' };
const STATES = 'AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA PR RI SC SD TN TX UT VT VA WA WV WI WY'.split(' ');
export const wrong = (a: Adr) => (!/^\d+[A-Za-z]?\s+\S.*[A-Za-z]/.test(a.st.trim()) ? 'Enter the street number and name, like 1200 Brickell Ave.' : a.st.includes(',') ? 'Put the city, state and ZIP in their own boxes.' : a.city.trim().length < 2 ? 'Enter the city.' : !STATES.includes(a.state) ? 'Enter the state as two letters, like FL.' : !/^\d{5}$/.test(a.zip) ? 'Enter the 5-digit ZIP code.' : '');
export const line = (a: Adr) => `${a.st.trim()}, ${a.city.trim()}, ${a.state} ${a.zip}`; // the apartment isn't needed to drive there
export const Address = ({ v, on }: { v: Adr; on: (a: Adr) => void }) => <View style={{ gap: 14 }}>
  <Field label="Street address" v={v.st} on={(st) => on({ ...v, st })} placeholder="1200 Brickell Ave" textContentType="streetAddressLine1" autoComplete="address-line1" autoCorrect={false} />
  <Field label="Apartment or unit (optional)" v={v.apt} on={(apt) => on({ ...v, apt })} textContentType="streetAddressLine2" autoComplete="address-line2" autoCorrect={false} />
  <Field label="City" v={v.city} on={(city) => on({ ...v, city })} textContentType="addressCity" autoComplete="address-level2" autoCorrect={false} />
  <View style={{ flexDirection: 'row', gap: 12 }}><View style={{ width: 96 }}><Field label="State" v={v.state} on={(x) => on({ ...v, state: x.replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 2) })} textContentType="addressState" autoComplete="address-level1" autoCapitalize="characters" autoCorrect={false} /></View><View style={{ flex: 1 }}><Field label="ZIP code" v={v.zip} on={(x) => on({ ...v, zip: x.replace(/\D/g, '').slice(0, 5) })} keyboardType="number-pad" textContentType="postalCode" autoComplete="postal-code" /></View></View></View>;
// Back and forward for anything with questions. Answers stay put, so they can go back and change one.
export const Steer = ({ back, next, t = 'Next', off }: { back: (() => void) | null; next: () => void; t?: string; off?: boolean }) => <View style={{ flexDirection: 'row', gap: 12, paddingTop: 6 }}>
  <Pressable accessibilityRole="button" accessibilityLabel="Back" accessibilityState={{ disabled: !back }} disabled={!back} onPress={back || undefined} style={{ width: 108, minHeight: 58, borderRadius: 4, borderWidth: 1, borderColor: back ? N : L, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center' }}><Arrow c={back ? N : L} /><Text style={{ fontSize: 17, fontWeight: '700', color: back ? N : '#A9B4C6' }}>Back</Text></Pressable>
  <Pressable accessibilityRole="button" disabled={off} onPress={next} {...LIFT} style={({ pressed }) => [s.btn, { flex: 1, flexDirection: 'row', gap: 8 }, off && s.off, pressed && up]}><Text style={[s.btnT, off && { color: M }]}>{t}</Text><Arrow c={off ? M : '#fff'} right /></Pressable></View>;
const Arrow = ({ c, right }: { c: string; right?: boolean }) => <Svg width={18} height={18} viewBox="0 0 24 24"><Path d={right ? 'm9 5 7 7-7 7' : 'm15 5-7 7 7 7'} stroke={c} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" fill="none" /></Svg>;

export const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#fff' }, top: { paddingHorizontal: 24, paddingTop: 10, paddingBottom: 12 },
  col: { paddingHorizontal: 24, paddingTop: 20, gap: 16 }, h1: { fontSize: 38, lineHeight: 42, fontWeight: '700', letterSpacing: -1.4, color: N }, h2: { fontSize: 29, lineHeight: 34, fontWeight: '700', letterSpacing: -0.9, color: N },
  huge: { fontSize: 58, lineHeight: 64, fontWeight: '700', letterSpacing: -2.4, color: R, fontVariant: ['tabular-nums'] }, p: { fontSize: 17, lineHeight: 25, color: N }, mut: { fontSize: 16, lineHeight: 23, color: M }, small: { fontSize: 14, lineHeight: 20, color: M }, b: { fontSize: 18, lineHeight: 25, fontWeight: '700', color: N },
  pair: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }, val: { fontSize: 23, fontWeight: '700', color: N, fontVariant: ['tabular-nums'] },
  btn: { minHeight: 58, borderRadius: 4, backgroundColor: R, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10 }, btnT: { color: '#fff', fontSize: 18, fontWeight: '700' }, line: { backgroundColor: '#fff', borderWidth: 1, borderColor: N, minHeight: 54 }, off: { backgroundColor: '#E6EAF1' },
  opt: { minHeight: 60, borderWidth: 1, borderColor: N, borderRadius: 4, paddingHorizontal: 18, paddingVertical: 14, justifyContent: 'center' }, optT: { fontSize: 17, fontWeight: '600', color: N },
  lab: { fontSize: 15, lineHeight: 21, fontWeight: '600', color: N }, inp: { height: 54, borderWidth: 1, borderColor: '#7A869C', borderRadius: 4, paddingHorizontal: 14, fontSize: 17, color: N }, err: { fontSize: 16, lineHeight: 23, fontWeight: '600', color: '#A5141E' },
  ck: { flexDirection: 'row', gap: 12, alignItems: 'center', minHeight: 44 }, box: { width: 24, height: 24, borderWidth: 1.5, borderColor: N, borderRadius: 4, alignItems: 'center', justifyContent: 'center' }, a: { fontSize: 16, color: N, textDecorationLine: 'underline' }, link: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  bar: { height: 4, backgroundColor: L }, fill: { height: 4, backgroundColor: R }, row: { flexDirection: 'row', alignItems: 'center', gap: 12, borderBottomWidth: 1, borderBottomColor: L, paddingVertical: 14 }, item: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 56, borderBottomWidth: 1, borderBottomColor: L, paddingVertical: 10 },
  link2: { minHeight: 44, justifyContent: 'center' },
  only: { backgroundColor: W, padding: 18, gap: 4 },
});
