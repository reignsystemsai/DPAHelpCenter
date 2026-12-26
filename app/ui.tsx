// Shared pieces and brand styles.
import { useState, type ReactNode } from 'react';
import { Alert, Linking, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Slider from '@react-native-community/slider';
import Svg, { Path, Rect } from 'react-native-svg';

export const N = '#021124', R = '#D22630', M = '#4F5C78', L = '#CFD6E3', W = '#EEF3FB', G = '#6B7689';
export const open = (u: string) => Linking.openURL(u).catch(() => Alert.alert("That didn't open", 'Please try again.'));
export const Lock = () => <Svg width={14} height={16} viewBox="0 0 14 16"><Rect x={1} y={7} width={12} height={8} rx={1.5} fill={G} /><Path d="M4 7V4.5a3 3 0 0 1 6 0V7" fill="none" stroke={G} strokeWidth={1.8} /></Svg>;
export const H = ({ children, big }: { children: ReactNode; big?: boolean }) => <Text accessibilityRole="header" style={big ? s.h1 : s.h2}>{children}</Text>;
export const Btn = ({ t, on, line, off, dark }: { t: string; on: () => void; line?: boolean; off?: boolean; dark?: boolean }) => (
  <Pressable accessibilityRole="button" disabled={off} onPress={on} style={({ pressed }) => [s.btn, dark && { backgroundColor: N }, line && s.line, off && s.off, pressed && { opacity: 0.75 }]}><Text style={[s.btnT, line && { color: N, fontSize: 16, fontWeight: '600' as const }, off && { color: '#6B7689' }]}>{t}</Text></Pressable>
);
export const Opt = ({ t, sel, on }: { t: string; sel: boolean; on: () => void }) => (
  <Pressable accessibilityRole="button" accessibilityState={{ selected: sel }} onPress={on} style={[s.opt, sel && { backgroundColor: N }]}><Text style={[s.optT, sel && { color: '#fff' }]}>{t}</Text></Pressable>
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
export const Phone = ({ v, on }: { v: string; on: (t: string) => void }) => {
  const [here, setOn] = useState(false);
  return <View style={{ gap: 6 }}><Text style={s.lab}>Mobile number</Text><View style={[s.inp, { flexDirection: 'row', alignItems: 'center', gap: 10 }, here && { borderColor: N, borderWidth: 2, paddingHorizontal: 13 }]}><Text style={{ fontSize: 17, fontWeight: '600', color: N }}>+1</Text><View style={{ width: 1, height: 24, backgroundColor: L }} />
    <TextInput accessibilityLabel="Mobile number" value={dash(v)} onChangeText={(t) => on(dash(t))} keyboardType="phone-pad" textContentType="telephoneNumber" autoComplete="tel" placeholder="305-555-0123" placeholderTextColor={G} maxLength={18} onFocus={() => setOn(true)} onBlur={() => setOn(false)} style={[{ flex: 1, minWidth: 0, height: 50, fontSize: 17, color: N }, { outlineStyle: 'none', outlineWidth: 0 } as object]} /></View></View>;
};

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
