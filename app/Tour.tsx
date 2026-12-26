// The showings tour: a phone that plays itself, so buyers see how fast it is once showings are unlocked. Drawn in code, so it stays sharp and loads with the app.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle, ClipPath, Defs, G as Group, Path, Rect } from 'react-native-svg';
import { Pic, Stamp } from './Art';
import type { Home } from './api';
import { Btn, L, M, N, R, W } from './ui';

type P = Animated.Value;
const PW = 300, PH = 540, SAMPLE = (i: number) => ({ id: 'h' + i, sample: true, photos: [] }) as unknown as Home;
const between = (p: P, a: number, b: number, from = 0, to = 1) => p.interpolate({ inputRange: [a, b], outputRange: [from, to], extrapolate: 'clamp' });
const T = ({ c = N, z = 17, w = '600', mid, children }: { c?: string; z?: number; w?: '400' | '600' | '700'; mid?: boolean; children: ReactNode }) => <Text style={{ color: c, fontSize: z, lineHeight: z * 1.3, fontWeight: w, letterSpacing: z > 21 ? -0.5 : 0, textAlign: mid ? 'center' : 'left' }}>{children}</Text>;
const Red = ({ t }: { t: string }) => <View style={{ height: 54, borderRadius: 4, backgroundColor: R, alignItems: 'center', justifyContent: 'center' }}><T c="#fff" w="700">{t}</T></View>;
const Phone = ({ children }: { children: ReactNode }) => <View style={v.phone}><View style={v.screen}>{children}</View></View>;
// Turns on at one moment of the scene, like a button that was just tapped.
const After = ({ p, at, children, style }: { p: P; at: number; children: ReactNode; style?: object }) => <Animated.View style={[style, { opacity: between(p, at, at + 0.05), transform: [{ translateY: between(p, at, at + 0.07, 14, 0) }] }]}>{children}</Animated.View>;
const Tick = ({ size = 64 }: { size?: number }) => <Svg width={size} height={size} viewBox="0 0 64 64"><Rect width={64} height={64} rx={32} fill={R} /><Path d="m18 33 10 10 19-21" stroke="#fff" strokeWidth={6} strokeLinecap="round" strokeLinejoin="round" fill="none" /></Svg>;

const Heart = ({ size = 28 }: { size?: number }) => <Svg width={size} height={size * 0.92} viewBox="0 0 26 24"><Path d="M13 22C5 16 2 12 2 7.8A5.6 5.6 0 0 1 13 5.6 5.6 5.6 0 0 1 24 7.8C24 12 21 16 13 22Z" fill={R} /></Svg>;
// Maria's profile photo, drawn. Real realtors add their own.
const Maria = () => <Svg width={176} height={176} viewBox="0 0 176 176"><Defs><ClipPath id="mc"><Circle cx={88} cy={88} r={88} /></ClipPath></Defs><Group clipPath="url(#mc)"><Rect width={176} height={176} fill="#CBDAF0" /><Path d="M46 78c0-34 18-52 43-52s42 18 42 52c0 22 6 40 12 54H36c6-16 10-32 10-54Z" fill="#3A2420" /><Path d="M74 104h28v32H74z" fill="#C98F6B" /><Path d="M14 184c2-38 28-52 60-56l14 16 14-16c32 4 58 18 60 56Z" fill={N} /><Path d="m74 128 14 26 14-26-4-4H78Z" fill="#fff" /><Path d="M60 74c0-22 12-32 28-32s28 10 28 32c0 24-14 40-28 40S60 98 60 74Z" fill="#DDA680" /><Path d="M58 80c0-26 16-34 40-40 8 6 20 16 20 38 4-28-8-46-30-46S54 50 58 80Z" fill="#3A2420" /><Circle cx={77} cy={76} r={3.2} fill={N} /><Circle cx={99} cy={76} r={3.2} fill={N} /><Path d="M70 67c4-3 9-3 13-1M93 66c4-2 9-2 13 1" stroke="#3A2420" strokeWidth={2.6} strokeLinecap="round" fill="none" /><Path d="M77 92c6 8 16 8 22 0Z" fill="#fff" stroke="#A5141E" strokeWidth={2.4} strokeLinejoin="round" /></Group></Svg>;

const ROWS: [number, string, string][] = [[1, '$325,000', 'Orlando'], [2, '$350,000', 'Kissimmee'], [3, '$375,000', 'Tampa'], [1, '$310,000', 'Ocala']];
const TIMES = ['10:00 AM', '11:30 AM', '1:00 PM', '2:00 PM', '3:30 PM', '5:00 PM'];
const SCENES: { cap: string; ms: number; taps?: [number, number, number][]; two?: boolean; body: (p: P) => ReactNode }[] = [
  { cap: "You're pre-approved, so showings unlock", ms: 3600, taps: [[0.72, 150, 462]], body: (p) => <View style={{ flex: 1, padding: 20, justifyContent: 'space-between' }}>
    <After p={p} at={0.08} style={{ backgroundColor: W, borderRadius: 14, padding: 14, gap: 2 }}><T z={14} c={M}>Text message</T><T z={16}>You're pre-approved. Here's your code.</T></After>
    <After p={p} at={0.28} style={{ alignItems: 'center', gap: 14 }}><Svg width={84} height={92} viewBox="0 0 84 92"><Rect x={8} y={40} width={68} height={50} rx={8} fill={N} /><Path d="M22 40V26a19 19 0 0 1 37-6" stroke={N} strokeWidth={9} strokeLinecap="round" fill="none" /><Path d="M42 58v14" stroke="#fff" strokeWidth={7} strokeLinecap="round" /></Svg><T z={29} w="700" mid>Showings unlocked</T></After>
    <View style={{ paddingBottom: 30 }}><Red t="Schedule showings" /></View></View> },
  { cap: 'Agree to your buyer agreement once', ms: 3400, taps: [[0.7, 150, 372]], body: (p) => <View style={{ flex: 1, padding: 20, gap: 16 }}><T z={25} w="700">Your buyer agreement</T>{[['Your brokerage', 'First-Time Homebuyers'], ['Your realtor', 'Assigned to you'], ['What your realtor is paid', 'Shown before you agree']].map(([a, c]) => <View key={a} style={{ borderBottomWidth: 1, borderBottomColor: L, paddingBottom: 12 }}><T z={14} c={M} w="400">{a}</T><T z={17} w="700">{c}</T></View>)}<View style={{ marginTop: 4 }}><Red t="I agree" /></View><View style={{ height: 50, borderRadius: 4, borderWidth: 1, borderColor: N, alignItems: 'center', justifyContent: 'center' }}><T z={15}>Ask about these terms</T></View></View> },
  { cap: 'Pick one of your favorites', ms: 3000, taps: [[0.66, 190, 235]], body: () => <View style={{ flex: 1, paddingHorizontal: 16, paddingTop: 18 }}><T z={24} w="700">Favorite homes</T>{ROWS.map(([i, a, c], n) => <View key={n} style={{ flexDirection: 'row', gap: 14, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: L, alignItems: 'center' }}><View style={{ borderRadius: 4, overflow: 'hidden' }}><Pic h={SAMPLE(i)} small /></View><View style={{ flex: 1, gap: 2 }}><View style={{ alignSelf: 'flex-end', marginTop: -14 }}><Heart size={24} /></View><T z={20} w="700">{a}</T><T z={15} c={M} w="400">{c}</T></View></View>)}</View> },
  { cap: 'Tap Book a showing', ms: 2600, taps: [[0.62, 150, 440]], body: () => <View style={{ flex: 1 }}><Pic h={SAMPLE(2)} /><View style={{ padding: 20, gap: 8 }}><View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}><T z={30} w="700">$350,000</T><Heart size={32} /></View><T z={16} c={M} w="400">3 bed, 2 bath in Kissimmee</T><View style={{ height: 38 }} /><Red t="Book a showing" /></View></View> },
  { cap: 'Pick showing time', ms: 4000, taps: [[0.4, 218, 236], [0.78, 150, 412]], body: (p) => <View style={{ flex: 1, padding: 20, gap: 18 }}><T z={24} w="700">Pick showing time</T><View style={{ flexDirection: 'row', gap: 8 }}>{['Sat', 'Sun', 'Mon'].map((d, i) => <View key={d} style={[v.chip, !i && { backgroundColor: R, borderColor: R }]}><T z={15} c={i ? N : '#fff'}>{d}</T></View>)}</View>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>{TIMES.map((t, i) => <View key={t} style={v.time}><T z={15}>{t}</T>{i === 3 && <Animated.View style={[v.time, StyleSheet.absoluteFill, { width: undefined, height: undefined, margin: -1, backgroundColor: N, opacity: between(p, 0.4, 0.43) }]}><T z={15} c="#fff">{t}</T></Animated.View>}</View>)}</View><View style={{ height: 0 }} /><Red t="Book a showing" /></View> },
  { cap: 'Your realtor is picked for you', ms: 3000, body: (p) => <View style={{ flex: 1, padding: 20, alignItems: 'center', justifyContent: 'center', gap: 16 }}><After p={p} at={0.06}><Maria /></After><After p={p} at={0.22} style={{ alignItems: 'center', gap: 4 }}><T z={16} c={M} w="400" mid>Your first-time home buyer preferred realtor is</T><T z={34} w="700" mid>Maria</T><View style={{ height: 4 }} /><Stamp /></After><After p={p} at={0.42} style={{ alignSelf: 'stretch', backgroundColor: W, padding: 16 }}><T mid>She'll meet you there to see the home.</T></After></View> },
  { cap: "You both get a confirmation. That's it.", ms: 4200, two: true, body: () => null },
];
const Both = ({ p }: { p: P }) => <View style={{ flexDirection: 'row', gap: 22 }}>{[['Your phone', 'Maria will meet you there.'], ["Maria's phone", 'Your buyer will meet you there.']].map(([who, line], i) => <View key={who} style={{ gap: 14 }}><Phone><View style={{ flex: 1, padding: 18, alignItems: 'center', justifyContent: 'center', gap: 20 }}><After p={p} at={0.1 + i * 0.2} style={{ alignItems: 'center', gap: 18 }}><Tick size={92} /><T z={38} w="700" mid>Confirmed</T><T z={29} mid>Saturday 2:00 PM</T><T z={26} c={M} w="400" mid>{line}</T></After></View></Phone><T z={28} c="#fff" mid>{who}</T></View>)}</View>;

// One round dot that travels to each spot and presses it.
const Finger = ({ p, taps }: { p: P; taps: [number, number, number][] }) => {
  const at = [0], xs = [236], ys = [470], sc = [1], st = [0]; let [x, y] = [236, 470];
  for (const [t, a, b] of taps) { at.push(Math.max(at[at.length - 1] + 0.02, t - 0.24), t - 0.03); xs.push(x, a); ys.push(y, b); [x, y] = [a, b]; st.push(t - 0.03, t, t + 0.05); sc.push(1, 0.72, 1); }
  at.push(1); xs.push(x); ys.push(y); st.push(1); sc.push(1);
  return <Animated.View pointerEvents="none" style={[v.finger, { opacity: between(p, 0.1, 0.2), transform: [{ translateX: p.interpolate({ inputRange: at, outputRange: xs }) }, { translateY: p.interpolate({ inputRange: at, outputRange: ys }) }, { scale: p.interpolate({ inputRange: st, outputRange: sc }) }] }]} />;
};

export default function Tour({ show, close, next, go }: { show: boolean; close: () => void; next: string; go: () => void }) {
  const [i, setI] = useState(0), [run, setRun] = useState(true), [box, setBox] = useState({ w: 0, h: 0 }), p = useRef(new Animated.Value(0)).current, now = useRef(0), last = SCENES.length - 1, end = i === last && !run && now.current === 1, c = SCENES[i];
  const to = (n: number) => { p.stopAnimation(); now.current = 0; p.setValue(0); setI(n); setRun(true); };
  useEffect(() => { if (show) to(0); }, [show]);
  useEffect(() => {
    if (!show || !run) return;
    const a = Animated.timing(p, { toValue: 1, duration: c.ms * (1 - now.current), easing: Easing.linear, useNativeDriver: false });
    a.start(({ finished }) => { if (!finished) return; if (i < last) { now.current = 0; p.setValue(0); setI(i + 1); } else { now.current = 1; setRun(false); } });
    return () => a.stop();
  }, [show, i, run]);
  const pause = () => { if (end) return to(0); if (run) p.stopAnimation((x) => { now.current = x; setRun(false); }); else setRun(true); };
  const w = c.two ? PW * 2 + 22 : PW, h = c.two ? PH + 52 : PH, k = Math.min(box.w / w, box.h / h, 1.25) || 0;
  return <Modal visible={show} animationType="fade" onRequestClose={close}><SafeAreaProvider><SafeAreaView style={{ flex: 1, backgroundColor: N }}><View style={{ flex: 1, width: '100%', maxWidth: 560, alignSelf: 'center', paddingHorizontal: 20, paddingTop: 12, paddingBottom: 12, gap: 14 }}>
    <View style={{ flexDirection: 'row', gap: 5 }}>{SCENES.map((_, n) => <Pressable key={n} accessibilityRole="button" accessibilityLabel={`Go to part ${n + 1} of ${SCENES.length}`} hitSlop={12} onPress={() => to(n)} style={v.seg}><Animated.View style={{ height: 4, backgroundColor: '#fff', width: n < i ? '100%' : n > i ? '0%' : p.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) }} /></Pressable>)}</View>
    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>{([[end ? 'Watch again' : run ? 'Pause' : 'Play', pause], [end ? 'Close' : 'Skip', close]] as [string, () => void][]).map(([t, f]) => <Pressable key={t} accessibilityRole="button" onPress={f} style={{ minHeight: 44, justifyContent: 'center' }}><T z={16} c="#fff">{t}</T></Pressable>)}</View>
    <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={{ color: '#fff', fontSize: 27, lineHeight: 33, minHeight: 66, fontWeight: '700', letterSpacing: -0.7, textAlign: 'center' }}>{c.cap}</Text>
    <View onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })} style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      {k > 0 && <View style={{ width: w, height: h, margin: -1000, transform: [{ scale: k }] }}><Animated.View style={{ opacity: i ? between(p, 0, 0.06, 0.25, 1) : 1 }}>{c.two ? <Both p={p} /> : <Phone>{c.body(p)}{c.taps && <Finger key={i} p={p} taps={c.taps} />}</Phone>}</Animated.View></View>}</View>
    <View style={{ minHeight: 58 }}>{end && <Btn t={next} on={go} />}</View>
  </View></SafeAreaView></SafeAreaProvider></Modal>;
}
// The still that starts the tour.
export const Play = ({ on }: { on: () => void }) => <Pressable accessibilityRole="button" onPress={on} style={({ pressed }) => [v.play, pressed && { opacity: 0.8 }]}><Svg width={52} height={52} viewBox="0 0 52 52"><Rect width={52} height={52} rx={26} fill={R} /><Path d="M21 16v20l16-10Z" fill="#fff" /></Svg><View style={{ flex: 1 }}><T z={19} w="700" c="#fff">See how fast it is</T><T z={15} w="400" c="#CBDAF0">Watch a showing get booked in 25 seconds</T></View></Pressable>;
const v = StyleSheet.create({
  phone: { width: PW, height: PH, borderRadius: 38, padding: 8, backgroundColor: '#33466B' }, screen: { flex: 1, borderRadius: 31, overflow: 'hidden', backgroundColor: '#fff' },
  chip: { height: 40, paddingHorizontal: 16, borderRadius: 4, borderWidth: 1, borderColor: L, justifyContent: 'center' }, time: { width: 117, height: 50, borderRadius: 4, borderWidth: 1, borderColor: N, alignItems: 'center', justifyContent: 'center' },
  finger: { position: 'absolute', left: -24, top: -24, width: 48, height: 48, borderRadius: 24, backgroundColor: 'rgba(2,17,36,0.32)', borderWidth: 3, borderColor: '#fff' },
  seg: { flex: 1, height: 4, backgroundColor: 'rgba(255,255,255,0.28)' }, play: { flexDirection: 'row', alignItems: 'center', gap: 16, backgroundColor: N, borderRadius: 8, padding: 18, marginVertical: 8 },
});
