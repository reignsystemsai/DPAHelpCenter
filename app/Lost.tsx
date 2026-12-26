// No code yet starts an application. A lost code gets sent again.
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { call } from './api';
import { Btn, Field, L, N, R, open, s } from './ui';

const APPLY = 'https://www.dpahelpcenter.com/application/';
type Out = { outcome: 'sent' | 'waiting' | 'none' | 'failed'; told?: boolean };
const Way = ({ t, go, tap, down }: { t: string; go: string; tap: () => void; down?: boolean }) => <Pressable accessibilityRole="button" accessibilityLabel={`${t} ${go}`} accessibilityState={{ expanded: down }} onPress={tap} style={({ pressed }) => [{ minHeight: 68, flexDirection: 'row', alignItems: 'center', gap: 12, borderTopWidth: 1, borderTopColor: L, paddingVertical: 10 }, pressed && { opacity: 0.6 }]}>
  <View style={{ flex: 1 }}><Text style={{ fontSize: 16, lineHeight: 22, color: N }}>{t}</Text><Text style={{ fontSize: 17, lineHeight: 24, fontWeight: '700', color: R }}>{go}</Text></View><Svg width={18} height={18} viewBox="0 0 24 24"><Path d={down ? 'm5 9 7 7 7-7' : 'm9 5 7 7-7 7'} stroke={R} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" fill="none" /></Svg></Pressable>;

export const Apply = () => <View style={{ marginTop: 4 }}><Way t="Don't have a pre-approval code?" go="Start your application" tap={() => open(APPLY)} /></View>;

export default function Lost(p: { first: string; last: string; email: string; call: () => void; preview: boolean; next: () => void; token?: string }) {
  const [f, setF] = useState(p.first), [l, setL] = useState(p.last), [e, setE] = useState(p.email), [busy, setBusy] = useState(false), [err, setErr] = useState(''), [r, setR] = useState<Out | null>(null);
  const send = async () => { setErr(''); setR(null); if (!p.token && (!f.trim() || !l.trim() || !/^\S+@\S+\.\S+$/.test(e.trim()))) return setErr('Enter your first name, last name and email.'); setBusy(true); try { setR(await call<Out>('resend', p.token ? { token: p.token } : { first: f.trim(), last: l.trim(), email: e.trim() })); } catch (x) { setErr((x as Error).message); } setBusy(false); };
  const say = r && ({ sent: ['Your code is on the way.', 'We texted it to the mobile number on your application.' + (p.token ? ' Use it to sign in on another phone.' : '')], waiting: ["Your pre-approval hasn't been finalized.", `Please contact your loan officer.${r.told ? ' We let them know you asked.' : ''}`], failed: ["We couldn't text your code.", `Please contact your loan officer.${r.told ? ' We let them know you asked.' : ''}`], none: ["We couldn't find you.", 'Check your name and email, or start an application.'] })[r.outcome];
  return <View style={{ gap: 14 }}><Text style={s.mut}>{p.token ? "You're signed in, so there's nothing to look up. We'll text a new code to the mobile number on your application." : 'Use the name and email on your application.'}</Text>{!p.token && <><Field label="First name" v={f} on={setF} autoComplete="given-name" textContentType="givenName" /><Field label="Last name" v={l} on={setL} autoComplete="family-name" textContentType="familyName" /><Field label="Email" v={e} on={setE} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" textContentType="emailAddress" /></>}
      {!!err && <Text accessibilityLiveRegion="polite" style={s.err}>{err}</Text>}{say && <View accessibilityLiveRegion="polite" style={{ backgroundColor: '#EAF1FB', borderRadius: 10, padding: 16, gap: 4 }}><Text style={s.b}>{say[0]}</Text><Text style={s.p}>{say[1]}</Text></View>}
      {r && r.outcome !== 'sent' && r.outcome !== 'none' ? <Btn line t="Call (833) 302-8953" on={p.call} /> : r?.outcome !== 'sent' && <Btn dark off={busy} t={busy ? 'One moment' : 'Resend my code'} on={send} />}
      {!p.token && r?.outcome === 'sent' && <Btn t="Enter my code" on={p.next} />}
      {p.preview && !p.token && <Text style={[s.small, { textAlign: 'center' }]}>In this preview, nothing is sent. An email with the word wait shows the other answer.</Text>}</View>;
}
