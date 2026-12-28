// The realtor tools on their own, opened over RealtorLeve or the Manager. The page that opens this says who is signed in; nothing is typed here.
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import OfferDesk from './Offer';
import { call, offer } from './api';
import { Btn, Field, G, H, L, N, Phone, R, Wait, s } from './ui';

type Row = { client?: string; lead?: string; name: string; note: string };
type List = { brand: string; sample: boolean; mine: Row[]; find: Row[] };
const FROM = ['https://leadleve.com', 'https://www.leadleve.com', 'https://www.dpahelpcenter.com', 'https://dpahelpcenter.com'];
export default function Leve() {
  const [who, setWho] = useState<Record<string, unknown> | null>(null), [list, setList] = useState<List | null>(null), [at, setAt] = useState(''), [q, setQ] = useState(''), [err, setErr] = useState(''), [add, setAdd] = useState<{ first: string; last: string; phone: string } | null>(null), page = useRef<ScrollView>(null), asked = useRef('');
  const demo = new URLSearchParams(globalThis.location?.search || '').get('desk') === 'sample', auth = { ...who, desk: true }, top = () => page.current?.scrollTo({ y: 0, animated: false });
  const look = (x: string, w = who) => offer<List>('pro_clients', { ...w, desk: true, q: x }).then((r) => { if (asked.current === x) { setList(r); setErr(''); } }).catch((e) => setErr(e.message));
  const openIt = (x: Row, w = who) => { if (x.client) { setAt(x.client); return; } setErr(''); offer<{ client: { id: string } }>('pro_open', { ...w, desk: true, lead: x.lead }).then((r) => setAt(r.client.id)).catch((e) => setErr(e.message)); };
  useEffect(() => { if (demo) { call<{ token: string }>('pro_login', { phone: '3055550111', code: 'SAMPLE' }).then((r) => { const w = { pro_token: r.token }; setWho(w); look('', w); }).catch((e) => setErr(e.message)); return; }
    const hear = (e: MessageEvent) => { if (!FROM.includes(e.origin) || e.data?.type !== 'realtor-tools') return; const w = e.data.manager ? { manager: String(e.data.manager) } : { session: String(e.data.session || '') }; setWho(w); if (e.data.lead) openIt({ lead: String(e.data.lead), name: '', note: '' }, w); look('', w); };
    globalThis.addEventListener?.('message', hear as never); globalThis.parent?.postMessage({ type: 'realtor-tools-ready' }, '*'); return () => globalThis.removeEventListener?.('message', hear as never); }, []);
  useEffect(() => { if (!who) return; asked.current = q; const t = setTimeout(() => look(q), 300); return () => clearTimeout(t); }, [q]);
  const Rows = ({ t, l }: { t: string; l: Row[] }) => (l.length ? <View><Text style={s.b}>{t}</Text>{l.map((x) => <Pressable key={x.client || x.lead} accessibilityRole="button" onPress={() => { openIt(x); top(); }} style={{ flexDirection: 'row', alignItems: 'center', minHeight: 64, borderBottomWidth: 1, borderBottomColor: L, gap: 12 }}><View style={{ flex: 1 }}><Text style={[s.p, { fontWeight: '600' }]}>{x.name}</Text><Text style={s.mut}>{x.note}</Text></View><Text style={{ fontSize: 16, fontWeight: '700', color: R }}>Open</Text></Pressable>)}</View> : null);
  return <SafeAreaProvider><View style={{ flex: 1, backgroundColor: '#fff' }}><ScrollView ref={page} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ width: '100%', maxWidth: 720, alignSelf: 'center', paddingTop: 10, paddingBottom: 60 }}>
    {at ? <OfferDesk key={at} auth={{ ...auth, client: at }} top={top} back={() => { setAt(''); look(q); top(); }} /> : <View style={[s.col, { gap: 18 }]}><View style={{ gap: 4 }}><H big>Realtor tools</H>{!!list && <Text style={s.mut}>{list.brand}</Text>}</View>{!!err && <Text accessibilityRole="alert" style={s.err}>{err}</Text>}
      {list ? <><TextInput accessibilityLabel="Find a client" value={q} onChangeText={setQ} placeholder="Find a client by name or number" placeholderTextColor={G} autoCorrect={false} style={[{ height: 52, borderRadius: 26, paddingHorizontal: 20, fontSize: 17, color: N, backgroundColor: '#EEF3FB' }, { outlineStyle: 'none', outlineWidth: 0 } as object]} />
        <Rows t="Your clients" l={list.mine} /><Rows t={q ? 'Found' : 'DPA Department'} l={list.find} />{!list.mine.length && !list.find.length && <Text style={s.p}>No one matches that.</Text>}
        {add ? <View style={{ gap: 12 }}><Text style={s.b}>Someone new</Text><Field label="First name" v={add.first} on={(first) => setAdd({ ...add, first })} /><Field label="Last name" v={add.last} on={(last) => setAdd({ ...add, last })} /><Phone v={add.phone} on={(phone) => setAdd({ ...add, phone })} /><Btn t="Add them" on={() => { setErr(''); offer<{ client: { id: string } }>('pro_add', { ...auth, ...add }).then((r) => { setAdd(null); setAt(r.client.id); top(); }).catch((e) => setErr(e.message)); }} /></View> : <Btn line t="Add someone new" on={() => setAdd({ first: '', last: '', phone: '' })} />}</> : !err && <Wait rows={5} />}</View>}</ScrollView></View></SafeAreaProvider>;
}
