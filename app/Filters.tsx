// Price, bedrooms, bathrooms and square footage: a box for each, and one panel to adjust them all.
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { Btn, G, L, LIFT, N, R, s, up } from './ui';

export type Set4 = { min: number; max: number; beds: number; baths: number; sqft: number };
const k = (n: number) => (n >= 1e6 ? `$${+(n / 1e6).toFixed(2)}M` : `$${Math.round(n / 1000)}K`), num = (n: number) => n.toLocaleString('en-US');
const price = (f: Set4) => (f.min && f.max ? `${f.max < 1e6 ? k(f.min).slice(0, -1) : k(f.min)}-${k(f.max).slice(1)}` : f.max ? `Up to ${k(f.max)}` : f.min ? `${k(f.min)}+` : 'Any');

// One joined row of choices, like a dial.
const Pick = ({ t, v, all, show, on }: { t: string; v: number; all: number[]; show: (n: number) => string; on: (n: number) => void }) => <View style={{ gap: 8 }}><Text style={{ fontSize: 17, fontWeight: '700', color: N }}>{t}</Text>
  <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', borderWidth: 1, borderColor: '#7A869C', borderRadius: 10, overflow: 'hidden' }}>{all.map((n, i) => <Pressable key={n} accessibilityRole="radio" accessibilityLabel={`${t} ${show(n)}`} accessibilityState={{ checked: v === n, selected: v === n }} onPress={() => on(n)} style={{ flex: 1, height: 48, alignItems: 'center', justifyContent: 'center', borderLeftWidth: i ? 1 : 0, borderLeftColor: v === n ? N : L, backgroundColor: v === n ? N : '#fff' }}><Text numberOfLines={1} style={{ fontSize: 15, fontWeight: '600', color: v === n ? '#fff' : N }}>{show(n)}</Text></Pressable>)}</View></View>;

export default function Filters({ f, set, count }: { f: Set4; set: (p: Partial<Set4>) => void; count: number | null }) {
  const [open, setOpen] = useState(false), [lo, setLo] = useState(''), [hi, setHi] = useState('');
  useEffect(() => { setLo(f.min ? '$' + num(f.min) : ''); setHi(f.max ? '$' + num(f.max) : ''); }, [f.min, f.max, open]);
  const read = (t: string) => { const n = +t.replace(/\D/g, ''); return Math.min(n && n < 10000 ? n * 1000 : n, 1e8); }; // 350 means 350,000
  const keep = () => { let a = read(lo), b = read(hi); if (a && b && a > b) [a, b] = [b, a]; if (a !== f.min || b !== f.max) set({ min: a, max: b }); else { setLo(a ? '$' + num(a) : ''); setHi(b ? '$' + num(b) : ''); } };
  const type = (put: (t: string) => void) => (t: string) => { const n = t.replace(/\D/g, '').slice(0, 9); put(n ? '$' + num(+n) : ''); };
  const shut = () => { keep(); setOpen(false); }, any = f.min || f.max || f.beds || f.baths || f.sqft;
  const Box = (t: string, v: string, on: boolean, wide?: boolean) => <Pressable key={t} accessibilityRole="button" accessibilityLabel={`${t}, ${v}`} onPress={() => setOpen(true)} {...LIFT} style={({ pressed }) => [{ flex: wide ? 1.75 : 1, minWidth: 0, height: 58, borderRadius: 10, borderWidth: on ? 2 : 1, borderColor: on ? N : '#7A869C', backgroundColor: on ? '#EAF1FB' : '#fff', paddingHorizontal: on ? 9 : 10, justifyContent: 'center', gap: 1 }, pressed && up]}>
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}><Text style={{ fontSize: 13, color: N }}>{t}</Text><Svg width={11} height={11} viewBox="0 0 24 24"><Path d="m4 8 8 8 8-8" stroke={N} strokeWidth={3.4} strokeLinecap="round" strokeLinejoin="round" fill="none" /></Svg></View>
    <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ fontSize: wide && v.length > 9 ? 13.5 : 15, fontWeight: '700', color: N }}>{v}</Text></Pressable>;
  const Money = (t: string, v: string, put: (x: string) => void, none: string) => <View style={{ flex: 1, minWidth: 0, gap: 6 }}><Text style={s.lab}>{t}</Text><TextInput accessibilityLabel={`${t} price`} value={v} onChangeText={type(put)} onBlur={keep} onSubmitEditing={keep} placeholder={none} placeholderTextColor={G} keyboardType="number-pad" returnKeyType="done" style={[s.inp, { borderRadius: 10 }]} /></View>;
  return <><View style={{ flexDirection: 'row', gap: 8 }}>{Box('Price', price(f), !!(f.min || f.max), true)}{Box('Beds', f.beds ? `${f.beds}+` : 'Any', !!f.beds)}{Box('Baths', f.baths ? `${f.baths}+` : 'Any', !!f.baths)}{Box('Sq ft', f.sqft ? `${num(f.sqft)}+` : 'Any', !!f.sqft)}</View>
    <Modal visible={open} transparent animationType="slide" onRequestClose={shut}><SafeAreaProvider><KeyboardAvoidingView style={{ flex: 1, justifyContent: 'flex-end' }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}><Pressable accessibilityLabel="Close filters" onPress={shut} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(2,17,36,0.45)' }} />
      <SafeAreaView edges={['bottom']} style={{ backgroundColor: '#fff', borderTopLeftRadius: 22, borderTopRightRadius: 22, width: '100%', maxWidth: 560, maxHeight: '92%', alignSelf: 'center' }}>
        <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 20, gap: 22 }}>
          <View style={{ gap: 10 }}><Text accessibilityRole="header" style={{ fontSize: 17, fontWeight: '700', color: N }}>Price</Text><View style={{ flexDirection: 'row', gap: 12 }}>{Money('Min', lo, setLo, 'No min')}{Money('Max', hi, setHi, 'No max')}</View></View>
          <Pick t="Bedrooms" v={f.beds} all={[0, 1, 2, 3, 4, 5]} show={(n) => (n ? `${n}+` : 'Any')} on={(beds) => set({ beds })} />
          <Pick t="Bathrooms" v={f.baths} all={[0, 1, 1.5, 2, 3, 4]} show={(n) => (n ? `${n}+` : 'Any')} on={(baths) => set({ baths })} />
          <Pick t="Square feet" v={f.sqft} all={[0, 1000, 1250, 1500, 2000]} show={(n) => (n ? `${num(n)}+` : 'Any')} on={(sqft) => set({ sqft })} />
        </ScrollView>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 14, borderTopWidth: 1, borderTopColor: L }}><Pressable accessibilityRole="button" disabled={!any} onPress={() => { setLo(''); setHi(''); set({ min: 0, max: 0, beds: 0, baths: 0, sqft: 0 }); }} style={{ minHeight: 48, justifyContent: 'center' }}><Text style={{ fontSize: 16, fontWeight: '700', color: any ? R : G }}>Reset all</Text></Pressable><View style={{ flex: 1 }}><Btn t={count === null || count >= 100 ? 'See homes' : count === 1 ? 'See 1 home' : `See ${count} homes`} on={shut} /></View></View>
      </SafeAreaView></KeyboardAvoidingView></SafeAreaProvider></Modal></>;
}
