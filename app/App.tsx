// FT Homebuyers for iPhone. Built for one person: someone buying their first home.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Slider from '@react-native-community/slider';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { StatusBar } from 'expo-status-bar';
import { CONSENT, DPA, JOBS, Lead, blank, help, money, parts, phone10, score, send, taxYears } from './lead';

const N = '#021124', R = '#D22630', M = '#4F5C78', L = '#CFD6E3', W = '#EEF3FB';
type Saved = { lead: Lead; done: string[]; result: number | null; rate: number; down: number; extra: number };
const START: Saved = { lead: blank, done: [], result: null, rate: 6.5, down: 3.5, extra: 500 };
const TABS = ['Home', 'My DPA', 'Budget', 'Checklist'];
const open = (u: string) => Linking.openURL(u).catch(() => Alert.alert("That didn't open", 'Please try again.'));

const Street = () => (
  <Svg width="100%" height={150} viewBox="0 0 390 150" preserveAspectRatio="xMidYMax slice" accessibilityLabel="Drawing of a street of homes">
    <Rect width={390} height={150} fill="#DCE7F6" /><Circle cx={330} cy={34} r={17} fill="#fff" /><Path d="M0 96c80-22 180 2 260-16s100-2 130-6v76H0Z" fill="#C3D5EC" />
    <Path d="M26 134V78h92v56Z" fill="#fff" /><Path d="M12 80 72 40l60 40Z" fill={N} /><Path d="M62 100h22v34H62z" fill={R} />
    <Path d="M156 134V54h84v80Z" fill={N} /><Path d="M148 46h100v10H148z" fill={R} /><Path d="M168 68h22v18h-22zM206 68h22v18h-22zM206 98h22v18h-22z" fill="#F2DDA0" /><Path d="M168 100h22v34h-22z" fill="#fff" />
    <Path d="M280 134V84h92v50Z" fill="#fff" /><Path d="m266 86 60-38 60 38Z" fill="#33466B" /><Path d="M336 100h20v34h-20z" fill={N} /><Path d="M0 132h390v18H0Z" fill="#A9C0DF" />
  </Svg>
);
const H = ({ children, big }: { children: ReactNode; big?: boolean }) => <Text accessibilityRole="header" style={big ? s.h1 : s.h2}>{children}</Text>;
const Btn = ({ t, on, line, off }: { t: string; on: () => void; line?: boolean; off?: boolean }) => (
  <Pressable accessibilityRole="button" disabled={off} onPress={on} style={({ pressed }) => [s.btn, line && s.line, off && s.off, pressed && { opacity: 0.75 }]}><Text style={[s.btnT, line && { color: N }, off && { color: '#6B7689' }]}>{t}</Text></Pressable>
);
const Opt = ({ t, sel, on }: { t: string; sel: boolean; on: () => void }) => (
  <Pressable accessibilityRole="button" accessibilityState={{ selected: sel }} onPress={on} style={[s.opt, sel && { backgroundColor: N }]}><Text style={[s.optT, sel && { color: '#fff' }]}>{t}</Text></Pressable>
);
function Slide({ label, v, min, max, step, show, on }: { label: string; v: number; min: number; max: number; step: number; show: (n: number) => string; on: (n: number) => void }) {
  return <View><View style={s.pair}><Text style={s.mut}>{label}</Text><Text style={s.val}>{show(v)}</Text></View>
    <Slider style={{ height: 44 }} accessibilityLabel={label} minimumValue={min} maximumValue={max} step={step} value={v} onValueChange={on} minimumTrackTintColor={R} maximumTrackTintColor={L} thumbTintColor={R} /></View>;
}
const Field = ({ label, v, on, ...p }: { label: string; v: string; on: (t: string) => void } & Record<string, unknown>) => (
  <View style={{ gap: 6 }}><Text style={s.lab}>{label}</Text><TextInput accessibilityLabel={label} value={v} onChangeText={on} style={s.inp} {...p} /></View>
);

function Check({ d, put, go }: { d: Saved; put: (p: Partial<Saved>) => void; go: (i: number) => void }) {
  const [i, setI] = useState(0), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const id = useRef('DPA-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8).toUpperCase());
  const l = d.lead, set = (p: Partial<Lead>) => { setErr(''); put({ lead: { ...l, ...p } }); };
  if (d.result !== null) {
    const ok = parts(l), rows: [string, boolean, string][] = [['Credit', ok.credit, 'Many programs look for a 640 score.'], ['Income', ok.income, 'We look at your income and monthly debts together.'], ['Work history', ok.job, 'Lenders look for a steady two years.'], ['Tax returns', ok.taxes, 'Have your last two years filed.']];
    if (l.first === 'no') return <View style={s.col}><H>Thanks, {l.fn}. We have your information.</H><Text style={s.p}>FT Homebuyers is only for first-time buyers. Our team at DPA Help Center will look at what's open to you and reach out.</Text><Btn t="Book my call" on={() => open(DPA + '/book')} /><Btn line t="Start over" on={() => { put({ result: null }); setI(0); }} /></View>;
    return <View style={s.col}><Text style={s.mut}>Your readiness score</Text><Text style={s.huge}>{d.result}%</Text><H>{d.result === 100 ? "You're DPA ready." : `You're ${d.result}% ready, and we're here to help you get to 100%.`}</H>
      <Text style={s.p}>On a {money(l.price)} home, you could get up to {money(help(l.price))} toward your down payment / closing costs if you qualify.</Text>
      <View>{rows.map(([t, y, why]) => <View key={t} style={s.row}><View style={{ flex: 1 }}><Text style={s.b}>{t}</Text>{!y && <Text style={s.mut}>{why}</Text>}</View><Text style={[s.b, { color: y ? N : R }]}>{y ? 'Ready' : 'Needs work'}</Text></View>)}</View>
      <Btn t="Book my call" on={() => open(DPA + '/book')} /><Btn line t="Open my checklist" on={() => go(3)} /><Btn line t="Take it again" on={() => { put({ result: null }); setI(0); }} /></View>;
  }
  const steps: { h: string; ui: ReactNode; ok?: () => string; auto?: boolean; go?: string }[] = [
    { h: 'Will this be your first home?', auto: true, ui: <><Opt t="Yes, my first home" sel={l.first === 'yes'} on={() => { set({ first: 'yes' }); setI(1); }} /><Opt t="No, I've owned a home" sel={l.first === 'no'} on={() => { set({ first: 'no' }); setI(1); }} /><Text style={s.mut}>Haven't owned a home in the last three years? Many programs still count you as a first-time buyer, so choose yes.</Text></> },
    { h: 'Where in Florida do you want to live?', ui: <><Field label="City" v={l.city} on={(city) => set({ city })} textContentType="addressCity" /><Field label="ZIP code" v={l.zip} on={(zip) => set({ zip })} keyboardType="number-pad" maxLength={5} /></>, ok: () => (l.city.trim().length < 2 ? 'Enter the city.' : /^3[234]\d{3}$/.test(l.zip) ? '' : 'Enter a Florida ZIP code.') },
    { h: 'About what is your credit score?', ui: <><Slide label="Credit score" v={l.credit} min={500} max={800} step={1} show={String} on={(credit) => set({ credit })} /><Text style={s.mut}>Your best guess is fine. We don't pull your credit here.</Text></> },
    { h: 'What is your household income?', ui: <Slide label="Income a year" v={l.income} min={30000} max={200000} step={1000} show={money} on={(income) => set({ income })} /> },
    { h: 'How have the last two years of work looked?', auto: true, ui: <>{JOBS.map(([v, t]) => <Opt key={v} t={t} sel={l.job === v} on={() => { set({ job: v }); setI(5); }} />)}</> },
    { h: 'Which tax returns have you filed?', ui: <>{taxYears().offered.map((y) => <Opt key={y} t={String(y)} sel={!!l.taxes?.includes(y)} on={() => { const t = l.taxes || []; set({ taxes: t.includes(y) ? t.filter((x) => x !== y) : [...t, y] }); }} />)}<Opt t="I didn't file" sel={!!l.taxes && !l.taxes.length} on={() => set({ taxes: [] })} /></>, ok: () => (l.taxes ? '' : 'Tap every year you filed.') },
    { h: 'Where should we send your results?', go: 'Get my results', ui: <><Field label="First name" v={l.fn} on={(fn) => set({ fn })} textContentType="givenName" /><Field label="Last name" v={l.ln} on={(ln) => set({ ln })} textContentType="familyName" /><Field label="Mobile number" v={l.ph} on={(ph) => set({ ph })} keyboardType="phone-pad" textContentType="telephoneNumber" /><Field label="Email" v={l.em} on={(em) => set({ em })} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} textContentType="emailAddress" />
      <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: l.ok }} onPress={() => set({ ok: !l.ok })} style={s.ck}><View style={[s.box, l.ok && { backgroundColor: N }]}>{l.ok && <Svg width={14} height={14} viewBox="0 0 14 14"><Path d="m2 7 3.5 3.5L12 4" stroke="#fff" strokeWidth={2.2} fill="none" /></Svg>}</View><Text style={[s.lab, { flex: 1, fontWeight: '400' }]}>{CONSENT}</Text></Pressable>
      <Text style={s.small}>By tapping Get my results, you agree to our <Text style={s.a} accessibilityRole="link" onPress={() => open(DPA + '/terms/')}>Terms</Text> and <Text style={s.a} accessibilityRole="link" onPress={() => open(DPA + '/privacy/')}>Privacy Policy</Text>.</Text></>,
      ok: () => (!l.fn.trim() || !l.ln.trim() ? 'Enter your first and last name.' : !/^[2-9]\d{9}$/.test(phone10(l.ph)) ? 'Enter a 10-digit mobile number.' : /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(l.em.trim()) ? '' : 'Enter your email.') },
  ], st = steps[i];
  const next = async () => {
    const e = st.ok?.() || ''; setErr(e); if (e) return; if (!st.go) return setI(i + 1);
    setBusy(true); try { await send(l, id.current); put({ result: score(l) }); } catch (x) { setErr((x as Error).message); } setBusy(false);
  };
  return <View style={s.col}><View style={s.bar}><View style={[s.fill, { width: `${((i + 1) / steps.length) * 100}%` }]} /></View>
    {i > 0 && <Pressable accessibilityRole="button" style={s.link} onPress={() => { setErr(''); setI(i - 1); }}><Text style={s.a}>Back</Text></Pressable>}
    <H>{st.h}</H>{st.ui}{!!err && <Text accessibilityRole="alert" style={s.err}>{err}</Text>}{busy ? <ActivityIndicator color={R} /> : !st.auto && <Btn t={st.go || 'Continue'} on={next} />}</View>;
}

const LIST: [string, string[]][] = [
  ['Papers to gather', ['Photo ID', 'Last 30 days of pay stubs', 'Last two years of W-2s or 1099s', 'Last two years of tax returns', 'Last two months of bank statements', 'Addresses for the last two years']],
  ['While you get ready', ['Pay every bill on time', "Don't open new credit cards or car loans", 'Keep your credit card balances low', 'Save for a home inspection and moving', 'Take a homebuyer education class']],
];

export default function App() {
  const [tab, setTab] = useState(0), [d, setD] = useState<Saved | null>(null), page = useRef<ScrollView>(null);
  useEffect(() => { AsyncStorage.getItem('ft').then((t) => { const o = t ? JSON.parse(t) : {}; setD({ ...START, ...o, lead: { ...blank, ...o.lead } }); }).catch(() => setD(START)); }, []);
  const put = (p: Partial<Saved>) => setD((o) => { const n = { ...(o || START), ...p }; AsyncStorage.setItem('ft', JSON.stringify(n)).catch(() => {}); return n; });
  const go = (i: number) => { setTab(i); page.current?.scrollTo({ y: 0, animated: false }); };
  if (!d) return <View style={{ flex: 1, backgroundColor: '#fff' }} />;
  const l = d.lead, price = (n: number) => put({ lead: { ...l, price: n } });
  const loan = l.price * (1 - d.down / 100), m = d.rate / 1200, pay = (loan * m) / (1 - Math.pow(1 + m, -360)), all = LIST.flatMap((x) => x[1]).length;
  return <SafeAreaProvider><SafeAreaView style={s.root} edges={['top', 'left', 'right', 'bottom']}><StatusBar style="dark" />
    <View style={s.top} accessible accessibilityLabel="FT Homebuyers, First-Time Homebuyers"><Text style={s.logo}>FT <Text style={{ color: R }}>HOMEBUYERS</Text></Text><Text style={s.sub}>First-Time Homebuyers</Text></View>
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}><ScrollView ref={page} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 36 }}>
      {tab === 0 && <><Street /><View style={s.col}><H big>First-time homebuyers, get up to <Text style={{ color: R }}>$35K</Text></H><Text style={s.p}>You're in the right place. We only help people buy their first home, from getting ready to getting the keys.</Text>
        <Slide label="Home price" v={l.price} min={200000} max={700000} step={5000} show={money} on={price} /><View><Text style={s.mut}>You could get up to</Text><Text style={s.huge}>{money(help(l.price))}</Text><Text style={s.mut}>Toward your down payment / closing costs</Text></View>
        <Btn t={d.result === null ? 'Check my DPA eligibility' : 'See my results'} on={() => go(1)} /><View style={s.only}><Text style={s.b}>Only buyers. Only your first home.</Text><Text style={s.mut}>FT stands for First-Time. We don't list homes for sellers or handle rentals.</Text></View>
        <Text style={s.small}>For those who qualify, program rules apply. Amounts are estimates, not a loan offer or an approval. FT Homebuyers is part of The Down Payment Assistance Help Center LLC. Company NMLS #2927423. Florida Mortgage Broker License MBR8865. Equal Housing Opportunity.</Text>
        <View style={{ flexDirection: 'row', gap: 24 }}>{[['Privacy', DPA + '/privacy/'], ['Terms', DPA + '/terms/'], ['Call us', 'tel:+18333028953']].map(([t, u]) => <Pressable key={t} accessibilityRole="link" style={s.link} onPress={() => open(u)}><Text style={s.a}>{t}</Text></Pressable>)}</View></View></>}
      {tab === 1 && <Check d={d} put={put} go={go} />}
      {tab === 2 && <View style={s.col}><H>What would your first home cost a month?</H><View><Text style={s.huge}>{money(pay + d.extra)}</Text><Text style={s.mut}>{money(pay)} for the loan, plus {money(d.extra)} for taxes and insurance</Text></View>
        <Slide label="Home price" v={l.price} min={200000} max={700000} step={5000} show={money} on={price} /><Slide label="Interest rate" v={d.rate} min={3} max={10} step={0.125} show={(n) => n.toFixed(3).replace(/0$/, '') + '%'} on={(rate) => put({ rate })} />
        <Slide label="Down payment" v={d.down} min={0} max={20} step={0.5} show={(n) => n + '%'} on={(down) => put({ down })} /><Slide label="Taxes and insurance a month" v={d.extra} min={0} max={2000} step={25} show={money} on={(extra) => put({ extra })} />
        <View style={s.only}><Text style={s.b}>Down payment: {money((l.price * d.down) / 100)}</Text><Text style={s.mut}>You could get up to {money(help(l.price))} in help if you qualify.</Text></View>
        <Btn line t="Share this budget" on={() => { Share.share({ message: `First home budget: ${money(l.price)} home, about ${money(pay + d.extra)} a month at ${d.rate}% with ${d.down}% down.` }).catch(() => {}); }} />
        <Text style={s.small}>An estimate for a 30-year loan. The rate is one you choose, not a quote. Mortgage insurance and HOA fees are extra.</Text></View>}
      {tab === 3 && <View style={s.col}><H>Your first home checklist</H><Text style={s.mut}>{d.done.length} of {all} done. Saved on this phone.</Text><View style={s.bar}><View style={[s.fill, { width: `${(d.done.length / all) * 100}%` }]} /></View>
        {LIST.map(([t, items]) => <View key={t}><Text style={[s.b, { fontSize: 21, marginTop: 10 }]}>{t}</Text>{items.map((x) => { const y = d.done.includes(x); return <Pressable key={x} accessibilityRole="checkbox" accessibilityState={{ checked: y }} style={s.item} onPress={() => put({ done: y ? d.done.filter((z) => z !== x) : [...d.done, x] })}><View style={[s.box, y && { backgroundColor: N }]}>{y && <Svg width={14} height={14} viewBox="0 0 14 14"><Path d="m2 7 3.5 3.5L12 4" stroke="#fff" strokeWidth={2.2} fill="none" /></Svg>}</View><Text style={[s.p, { flex: 1 }, y && { color: M, textDecorationLine: 'line-through' }]}>{x}</Text></Pressable>; })}</View>)}
        <Btn line t="Erase what's saved on this phone" on={() => { const wipe = () => { setD(START); AsyncStorage.removeItem('ft').catch(() => {}); }; Platform.OS === 'web' ? wipe() : Alert.alert('Erase everything?', 'Your answers, budget and checklist will be removed from this phone.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Erase', style: 'destructive', onPress: wipe }]); }} /></View>}
    </ScrollView></KeyboardAvoidingView>
    <View style={s.tabs} accessibilityRole="tablist">{TABS.map((t, i) => <Pressable key={t} accessibilityRole="tab" accessibilityState={{ selected: tab === i }} style={s.tab} onPress={() => go(i)}><View style={[s.dot, tab === i && { backgroundColor: R }]} /><Text style={[s.tabT, tab === i && { color: N, fontWeight: '700' }]}>{t}</Text></Pressable>)}</View>
  </SafeAreaView></SafeAreaProvider>;
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#fff' }, top: { paddingHorizontal: 24, paddingTop: 10, paddingBottom: 12 }, logo: { fontSize: 21, fontWeight: '800', letterSpacing: -0.5, color: N }, sub: { fontSize: 14, fontWeight: '500', color: M },
  col: { paddingHorizontal: 24, paddingTop: 20, gap: 16 }, h1: { fontSize: 38, lineHeight: 42, fontWeight: '700', letterSpacing: -1.4, color: N }, h2: { fontSize: 29, lineHeight: 34, fontWeight: '700', letterSpacing: -0.9, color: N },
  huge: { fontSize: 58, lineHeight: 64, fontWeight: '700', letterSpacing: -2.4, color: R, fontVariant: ['tabular-nums'] }, p: { fontSize: 17, lineHeight: 25, color: N }, mut: { fontSize: 16, lineHeight: 23, color: M }, small: { fontSize: 14, lineHeight: 20, color: M }, b: { fontSize: 18, lineHeight: 25, fontWeight: '700', color: N },
  pair: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }, val: { fontSize: 23, fontWeight: '700', color: N, fontVariant: ['tabular-nums'] },
  btn: { minHeight: 58, borderRadius: 4, backgroundColor: R, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20 }, btnT: { color: '#fff', fontSize: 18, fontWeight: '700' }, line: { backgroundColor: '#fff', borderWidth: 1, borderColor: N, minHeight: 54 }, off: { backgroundColor: '#E6EAF1' },
  opt: { minHeight: 60, borderWidth: 1, borderColor: N, borderRadius: 4, paddingHorizontal: 18, paddingVertical: 14, justifyContent: 'center' }, optT: { fontSize: 17, fontWeight: '600', color: N },
  lab: { fontSize: 15, lineHeight: 21, fontWeight: '600', color: N }, inp: { height: 54, borderWidth: 1, borderColor: '#7A869C', borderRadius: 4, paddingHorizontal: 14, fontSize: 17, color: N }, err: { fontSize: 16, lineHeight: 23, fontWeight: '600', color: '#A5141E' },
  ck: { flexDirection: 'row', gap: 12, alignItems: 'center', minHeight: 44 }, box: { width: 24, height: 24, borderWidth: 1.5, borderColor: N, borderRadius: 4, alignItems: 'center', justifyContent: 'center' }, a: { fontSize: 16, color: N, textDecorationLine: 'underline' }, link: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  bar: { height: 4, backgroundColor: L }, fill: { height: 4, backgroundColor: R }, row: { flexDirection: 'row', alignItems: 'center', gap: 12, borderBottomWidth: 1, borderBottomColor: L, paddingVertical: 14 }, item: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 56, borderBottomWidth: 1, borderBottomColor: L, paddingVertical: 10 },
  only: { backgroundColor: W, padding: 18, gap: 4 }, tabs: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: L }, tab: { flex: 1, minHeight: 54, alignItems: 'center', justifyContent: 'center', gap: 6 }, dot: { width: 6, height: 6, borderRadius: 3 }, tabT: { fontSize: 12, fontWeight: '500', color: M },
});
