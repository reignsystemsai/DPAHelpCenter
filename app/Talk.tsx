import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Msg, Problem, call } from './api';
import { Btn, Field, H, N, W, s } from './ui';

export default function Talk({ title, me, get, say, auth, back, start = '', about }: { start?: string; about?: string; title: string; me: 'client' | 'agent'; get: string; say: string; auth: Record<string, unknown>; back: () => void }) {
  const [list, setList] = useState<Msg[] | null>(null), [t, setT] = useState(start), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const load = (a: string, b = {}) => call<{ talk: Msg[] }>(a, { ...auth, ...b }).then((r) => { setList(r.talk); setErr(''); return true; }).catch((e: Problem) => { setErr(e.message); return false; });
  useEffect(() => { load(get); const i = setInterval(() => load(get), 15000); return () => clearInterval(i); }, []);
  return <View style={s.col}><Pressable accessibilityRole="button" onPress={back} style={s.link}><Text style={s.a}>Back</Text></Pressable><H>{title}</H>
    {list?.map((m, i) => <View key={i} style={{ alignSelf: m.me === me ? 'flex-end' : 'flex-start', maxWidth: '84%', gap: 2 }}><View style={{ backgroundColor: m.me === me ? N : W, borderRadius: 8, padding: 14 }}><Text style={[s.p, m.me === me && { color: '#fff' }]}>{m.body}</Text></View><Text style={[s.small, m.me === me && { textAlign: 'right' }]}>{m.at}</Text></View>)}{list && !list.length && <Text style={s.mut}>Say hello, or ask a question.</Text>}{!list && !err && <Text style={s.mut}>Loading</Text>}
    <Field label="Your message" v={t} on={setT} maxLength={1000} multiline style={[s.inp, { height: 96, paddingTop: 14, textAlignVertical: 'top' }]} />{!!err && <Text accessibilityRole="alert" style={s.err}>{err}</Text>}<Btn off={!t.trim() || busy} t={busy ? 'Sending' : 'Send'} on={async () => { setBusy(true); if (await load(say, { body: t, about })) setT(''); setBusy(false); }} /></View>;
}
