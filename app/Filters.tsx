// Price, beds, baths and square feet. Each box opens only its own choices.
import { useEffect, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { Btn, G, L, LIFT, N, R, up } from './ui';

export type Set4 = { min: number; max: number; beds: number; baths: number; sqft: number };
type One = 'price' | 'beds' | 'baths' | 'sqft';
const k = (n: number) => (n >= 1e6 ? `$${+(n / 1e6).toFixed(2)}M` : `$${Math.round(n / 1000)}K`), num = (n: number) => n.toLocaleString('en-US');
const price = (f: Set4) => (f.min && f.max ? `${f.max < 1e6 ? k(f.min).slice(0, -1) : k(f.min)}-${k(f.max).slice(1)}` : f.max ? `Up to ${k(f.max)}` : f.min ? `${k(f.min)}+` : 'Any');
const PRICES = [...Array.from({ length: 20 }, (_, i) => (i + 1) * 50000), 1250000, 1500000, 1750000, 2000000, 2500000, 3000000, 4000000, 5000000, 7500000, 10000000], ROW = 48;

// One joined row of choices, like a dial.
const Pick = ({ t, v, all, show, on }: { t: string; v: number; all: number[]; show: (n: number) => string; on: (n: number) => void }) => <View style={{ gap: 8 }}>
  <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', borderWidth: 1, borderColor: '#7A869C', borderRadius: 10, overflow: 'hidden' }}>{all.map((n, i) => <Pressable key={n} accessibilityRole="radio" accessibilityLabel={`${t} ${show(n)}`} accessibilityState={{ checked: v === n, selected: v === n }} onPress={() => on(n)} style={{ flex: 1, height: 48, alignItems: 'center', justifyContent: 'center', borderLeftWidth: i ? 1 : 0, borderLeftColor: v === n ? N : L, backgroundColor: v === n ? N : '#fff' }}><Text numberOfLines={1} style={{ fontSize: 15, fontWeight: '600', color: v === n ? '#fff' : N }}>{show(n)}</Text></Pressable>)}</View></View>;

// A column of prices to scroll and tap. It opens at the one they already picked.
const Prices = ({ t, none, v, all, on }: { t: string; none: string; v: number; all: number[]; on: (n: number) => void }) => {
  const list = [0, ...(v && !all.includes(v) ? [...all, v].sort((a, b) => a - b) : all)], ref = useRef<ScrollView>(null), at = list.indexOf(v);
  useEffect(() => { const x = setTimeout(() => ref.current?.scrollTo({ y: Math.max(0, (at - 2) * ROW), animated: false }), 60); return () => clearTimeout(x); }, []);
  return <View style={{ flex: 1, minWidth: 0, gap: 8 }}><Text style={{ fontSize: 15, fontWeight: '600', color: N }}>{t}</Text><ScrollView ref={ref} nestedScrollEnabled showsVerticalScrollIndicator={false} accessibilityRole="radiogroup" style={{ height: ROW * 5.5, borderWidth: 1, borderColor: '#7A869C', borderRadius: 10 }}>
    {list.map((n) => <Pressable key={n} accessibilityRole="radio" accessibilityLabel={`${t} ${n ? '$' + num(n) : none}`} accessibilityState={{ checked: v === n, selected: v === n }} onPress={() => on(n)} style={({ pressed }) => ({ height: ROW, justifyContent: 'center', paddingHorizontal: 14, backgroundColor: v === n ? N : pressed ? '#EAF1FB' : '#fff' })}><Text style={{ fontSize: 17, fontWeight: v === n ? '700' : '500', color: v === n ? '#fff' : N }}>{n ? '$' + num(n) : none}</Text></Pressable>)}</ScrollView></View>;
};

const NAME = { price: 'Price', beds: 'Bedrooms', baths: 'Bathrooms', sqft: 'Square feet' }, plus = (n: number) => (n ? `${num(n)}+` : 'Any');
export default function Filters({ f, set, count }: { f: Set4; set: (p: Partial<Set4>) => void; count: number | null }) {
  const [open, setOpen] = useState(false), [one, setOne] = useState<One>('price'), shut = () => setOpen(false), any = one === 'price' ? f.min || f.max : f[one];
  const Box = (key: One, t: string, v: string, on: boolean) => <Pressable key={key} accessibilityRole="button" accessibilityLabel={`${t}, ${v}`} onPress={() => { setOne(key); setOpen(true); }} {...LIFT} style={({ pressed }) => [{ flex: key === 'price' ? 1.75 : key === 'sqft' ? 1.15 : 0.95, minWidth: 0, height: 58, borderRadius: 10, borderWidth: on ? 2 : 1, borderColor: on ? N : '#7A869C', backgroundColor: on ? '#EAF1FB' : '#fff', paddingHorizontal: on ? 9 : 10, justifyContent: 'center', gap: 1 }, pressed && up]}>
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}><Text style={{ fontSize: 13, color: N }}>{t}</Text><Svg width={11} height={11} viewBox="0 0 24 24"><Path d="m4 8 8 8 8-8" stroke={N} strokeWidth={3.4} strokeLinecap="round" strokeLinejoin="round" fill="none" /></Svg></View>
    <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ fontSize: v.length > (key === 'price' ? 8 : 5) ? 13 : 15, fontWeight: '700', color: N }}>{v}</Text></Pressable>;
  return <><View style={{ flexDirection: 'row', gap: 8 }}>{Box('price', 'Price', price(f), !!(f.min || f.max))}{Box('beds', 'Beds', plus(f.beds), !!f.beds)}{Box('baths', 'Baths', plus(f.baths), !!f.baths)}{Box('sqft', 'Sq ft', plus(f.sqft), !!f.sqft)}</View>
    <Modal visible={open} transparent animationType="slide" onRequestClose={shut}><SafeAreaProvider><View style={{ flex: 1, justifyContent: 'flex-end' }}><Pressable accessibilityLabel="Close" onPress={shut} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
      <SafeAreaView edges={['bottom']} style={{ backgroundColor: '#fff', borderTopLeftRadius: 22, borderTopRightRadius: 22, borderWidth: 1, borderBottomWidth: 0, borderColor: L, shadowColor: N, shadowOpacity: 0.1, shadowRadius: 14, shadowOffset: { width: 0, height: -4 }, elevation: 12, width: '100%', maxWidth: 560, alignSelf: 'center' }}>
        <View style={{ padding: 20, gap: 14 }}><Text accessibilityRole="header" style={{ fontSize: 22, fontWeight: '700', letterSpacing: -0.5, color: N }}>{NAME[one]}</Text>
          {one === 'price' && <View style={{ flexDirection: 'row', gap: 12 }}><Prices t="Lowest" none="No minimum" v={f.min} all={PRICES} on={(min) => set({ min, ...(f.max && min >= f.max ? { max: 0 } : {}) })} /><Prices t="Highest" none="No maximum" v={f.max} all={PRICES} on={(max) => set({ max, ...(max && f.min >= max ? { min: 0 } : {}) })} /></View>}
          {one === 'beds' && <Pick t="Bedrooms" v={f.beds} all={[0, 1, 2, 3, 4, 5]} show={plus} on={(beds) => set({ beds })} />}
          {one === 'baths' && <Pick t="Bathrooms" v={f.baths} all={[0, 1, 1.5, 2, 3, 4]} show={plus} on={(baths) => set({ baths })} />}
          {one === 'sqft' && <Pick t="Square feet" v={f.sqft} all={[0, 1000, 1250, 1500, 2000]} show={plus} on={(sqft) => set({ sqft })} />}</View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 20, paddingHorizontal: 20, paddingBottom: 14 }}><Pressable accessibilityRole="button" disabled={!any} onPress={() => set(one === 'price' ? { min: 0, max: 0 } : { [one]: 0 })} style={{ minHeight: 48, justifyContent: 'center' }}><Text style={{ fontSize: 16, fontWeight: '700', color: any ? R : G }}>Reset</Text></Pressable><View style={{ flex: 1 }}><Btn t={count === null || count >= 100 ? 'See homes' : count === 1 ? 'See 1 home' : `See ${count} homes`} on={shut} /></View></View>
      </SafeAreaView></View></SafeAreaProvider></Modal></>;
}
