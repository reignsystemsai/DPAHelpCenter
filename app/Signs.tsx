// The buyer's offers: read it, sign it with a finger, and it goes to the seller. The same signature pad saves the realtor's signature.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Modal, PanResponder, Platform, ScrollView, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { Deal, Offer, Person, Shown, offer } from './api';
import { money } from './lead';
import { Back, Btn, Field, H, L, M, N, R, W, open, s } from './ui';

// Strokes are kept in a 300 by 100 box, so they print the same size from any phone.
export function Pad({ v, on }: { v: string; on: (m: string) => void }) {
  const w = useRef(300), now = useRef(v), last = useRef(''); now.current = v;
  const pan = useMemo(() => { const pt = (e: { nativeEvent: { locationX: number; locationY: number } }) => { const k = 300 / w.current, f = (n: number, top: number) => Math.max(0, Math.min(top, Math.round(n * k))); return `${f(e.nativeEvent.locationX, 300)} ${f(e.nativeEvent.locationY, 100)}`; }, add = (c: string, p: string) => { if (now.current.length > 11800 || p === last.current) return; last.current = p; now.current += c + p; on(now.current); };
    return PanResponder.create({ onStartShouldSetPanResponder: () => true, onStartShouldSetPanResponderCapture: () => true, onMoveShouldSetPanResponder: () => true, onPanResponderTerminationRequest: () => false, onShouldBlockNativeResponder: () => true, onPanResponderGrant: (e) => { last.current = ''; add('M', pt(e)); }, onPanResponderMove: (e) => add('L', pt(e)) }); }, []);
  return <View style={{ gap: 6 }}><View style={s.pair}><Text style={s.lab}>Sign with your finger</Text>{!!v && <Text accessibilityRole="button" onPress={() => on('')} style={[s.a, { fontSize: 15 }]}>Clear</Text>}</View>
    <View accessibilityLabel="Signature box" onLayout={(e) => { w.current = e.nativeEvent.layout.width; }} {...pan.panHandlers} style={[{ width: '100%', aspectRatio: 3, backgroundColor: W, borderRadius: 10 }, { touchAction: 'none', userSelect: 'none', cursor: 'crosshair' } as object]}><View pointerEvents="none" style={{ flex: 1 }}><Svg width="100%" height="100%" viewBox="0 0 300 100"><Path d="M24 78H276" stroke={L} strokeWidth={1.2} />{!!v && <Path d={v} stroke={N} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" fill="none" />}</Svg></View></View></View>;
}
export const Terms = ({ rows }: { rows: [string, string][] }) => <View>{rows.map(([k, v]) => <View key={k} style={{ flexDirection: 'row', gap: 14, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: L }}><Text style={[s.mut, { flex: 1 }]}>{k}</Text><Text style={{ flex: 1.2, fontSize: 16, lineHeight: 22, fontWeight: '600', color: N }}>{v}</Text></View>)}</View>;
// The contract, right inside the app.
const READ = (u: string) => `${Platform.OS === 'web' ? '' : 'https://ft-homebuyers.onrender.com'}/offer/read/#${encodeURIComponent(u)}`;
export const reading = (x: Shown, set: (x: Shown) => void) => (x.paper || Platform.OS === 'web' ? set(x) : open(READ(x.url)));
export function Contract({ x, close }: { x: Shown | null; close: () => void }) {
  const p = x?.paper, Frame = 'iframe' as unknown as React.ComponentType<Record<string, unknown>>;
  return <Modal visible={!!x} animationType="slide" onRequestClose={close}><SafeAreaProvider><SafeAreaView style={{ flex: 1, backgroundColor: '#fff' }}><View style={{ flexDirection: 'row', alignItems: 'center', gap: 16, paddingHorizontal: 20, paddingVertical: 12, width: '100%', maxWidth: 760, alignSelf: 'center' }}><Back on={close} /><Text style={[s.b, { fontSize: 20, flex: 1 }]}>{x?.name || 'Contract'}</Text></View>
    {!!x && !p && <Frame src={READ(x.url)} title={x.name || 'Contract'} style={{ flex: 1, border: 0, width: '100%' }} />}
    {!!p && <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 24, paddingBottom: 60, gap: 22, width: '100%', maxWidth: 760, alignSelf: 'center' }}><View style={{ gap: 6 }}><Text style={{ fontSize: 15, fontWeight: '700', color: R }}>Sample, not a real contract</Text><H big>{p.title}</H><Text style={s.p}>{p.home.address}, {p.home.city}, {p.home.state} {p.home.zip || ''}</Text></View>
      {p.parts.map((y, i) => <View key={y.h} style={{ gap: 4 }}><Text style={s.b}>{i + 1}. {y.h}</Text><Text style={s.p}>{y.t}</Text></View>)}
      <View style={{ gap: 18 }}><H>Signatures</H>{[['buyer', 'Buyer'], ['seller', 'Seller'], ['agent', "Buyer's agent"]].map(([k, t]) => { const g = p.signs.find((y) => y.who === k); return <View key={k}><View style={{ height: 76, justifyContent: 'flex-end' }}>{!!g?.mark ? <Svg width={210} height={70} viewBox="0 0 300 100"><Path d={g.mark} stroke={N} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" fill="none" /></Svg> : !!g && <Text style={{ fontSize: 26, fontStyle: 'italic', color: N }}>{g.name}</Text>}</View><View style={{ height: 1, backgroundColor: N }} /><View style={{ paddingTop: 6 }}><Text style={s.mut}>{t}{g ? `: ${g.name}` : ''}</Text><Text style={s.small}>{g?.on || 'Not signed yet'}</Text></View></View>; })}</View></ScrollView>}</SafeAreaView></SafeAreaProvider></Modal>;
}
const SAY: Record<string, string> = { buyer: 'Ready for you to sign', seller: 'You signed. The seller is next.', signed: 'Signed by everyone', declined: 'The seller said no to this one', hold: 'On hold' };
export type Mine = { offers: Offer[]; deal: Deal; seller?: string };
let kept: { token: string; d: Mine } | null = null;
export const useMine = (token: string) => { const [d, setD] = useState<Mine | null>(kept?.token === token ? kept.d : null), set = (x: Mine) => { kept = { token, d: x }; setD(x); }; useEffect(() => { if (token) offer<Mine>('offers', { token }).then(set).catch(() => {}); }, [token]); return [d, set] as const; };

export default function Signs({ token, name: known = '', done }: { token: string; name?: string; done?: () => void }) {
  const [d, set] = useMine(token), [at, setAt] = useState(''), [name, setName] = useState(known), [mark, setMark] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false), [doc, setDoc] = useState<Shown | null>(null);
  if (!d?.offers.length) return null;
  const run = async (f: () => Promise<void>) => { setBusy(true); setErr(''); try { await f(); } catch (e) { setErr((e as Error).message); } setBusy(false); };
  return <View style={{ gap: 14 }}><Contract x={doc} close={() => setDoc(null)} /><H>{d.offers.length === 1 ? 'Your offer' : 'Your offers'}</H>{d.offers.map((o) => { const on = at === o.id; return <View key={o.id} style={{ backgroundColor: '#fff', borderRadius: 12, padding: 18, gap: 12, shadowColor: N, shadowOpacity: 0.12, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 4 }}>
    <View><Text style={{ fontSize: 15, fontWeight: '700', color: o.status === 'buyer' ? R : M }}>{SAY[o.status]}</Text><Text style={{ fontSize: 22, lineHeight: 28, fontWeight: '700', letterSpacing: -0.5, color: N }}>{o.home.address}</Text><Text style={s.mut}>{o.home.city}, {o.home.state}{o.terms.price ? `, ${money(Number(o.terms.price))}` : ''}</Text></View>
    {o.status === 'buyer' && !on && <Btn t="Read and sign" on={() => { setAt(o.id); setErr(''); if (!name) setName(o.buyer); }} />}
    {on && <><Terms rows={o.rows} /><Btn line off={busy} t="Read the full contract" on={() => run(async () => reading(await offer<Shown>('offer_view', { token, id: o.id }), setDoc))} />
      {o.status === 'buyer' && <><Field label="Your full name" v={name} on={setName} textContentType="name" autoComplete="name" /><Pad v={mark} on={setMark} /><Text style={s.small}>By signing, you agree to this contract and to sign it electronically. Your agent and your lender get a signed copy.</Text>{!!err && <Text accessibilityRole="alert" style={s.err}>{err}</Text>}<Btn off={busy || !mark} t={busy ? 'One moment' : 'Sign my offer'} on={() => run(async () => { set(await offer<Mine>('offer_sign', { token, id: o.id, sha: o.sha, name, mark })); setAt(''); done?.(); })} /></>}</>}
    {o.status !== 'buyer' && !on && <Btn line t="See the terms" on={() => setAt(o.id)} />}</View>; })}
    {!!d.seller && <Btn dark t="Preview only: see the seller's side" on={() => open('https://ft-homebuyers.onrender.com' + d.seller)} />}</View>;
}
// Who is handling title or the loan, with one tap to call or email.
export const Contact = ({ t, p }: { t: string; p: Person }) => <View style={{ backgroundColor: W, borderRadius: 12, padding: 16, gap: 10 }}><View><Text style={s.mut}>{t}</Text><Text style={[s.b, { fontSize: 20 }]}>{p.company}</Text>{!!p.person && <Text style={s.p}>{p.person}</Text>}{!!p.phone && <Text style={s.mut}>{p.phone.replace(/(\d{3})(\d{3})(\d{4})/, '($1) $2-$3')}</Text>}{!!p.email && <Text style={s.mut}>{p.email}</Text>}</View><View style={{ flexDirection: 'row', gap: 10 }}>{!!p.phone && <View style={{ flex: 1 }}><Btn dark t="Call" on={() => open('tel:' + p.phone)} /></View>}{!!p.email && <View style={{ flex: 1 }}><Btn line t="Email" on={() => open('mailto:' + p.email)} /></View>}</View></View>;
