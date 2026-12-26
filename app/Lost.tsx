// Under the code box: no code yet starts an application, a forgotten code gets sent again.
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { call } from './api';
import { Btn, Field, L, N, R, open, s } from './ui';

const APPLY = 'https://www.dpahelpcenter.com/application/';
type Out = { outcome: 'sent' | 'waiting' | 'none' | 'failed'; told?: boolean };
const Way = ({ t, go, tap, down }: { t: string; go: string; tap: () => void; down?: boolean }) => <Pressable accessibilityRole="button" accessibilityLabel={`${t} ${go}`} accessibilityState={{ expanded: down }} onPress={tap} style={({ pressed }) => [{ minHeight: 68, flexDirection: 'row', alignItems: 'center', gap: 12, borderTopWidth: 1, borderTopColor: L, paddingVertical: 10 }, pressed && { opacity: 0.6 }]}>
  <View style={{ flex: 1 }}><Text style={{ fontSize: 16, lineHeight: 22, color: N }}>{t}</Text><Text style={{ fontSize: 17, lineHeight: 24, fontWeight: '700', color: R }}>{go}</Text></View><Svg width={18} height={18} viewBox="0 0 24 24"><Path d={down ? 'm5 9 7 7 7-7' : 'm9 5 7 7-7 7'} stroke={R} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" fill="none" /></Svg></Pressable>;

export default function Lost(p: { first: string; last: string; email: string; call: () => void; preview: boolean; alone?: () => void }) {
  const [on, setOn] = useState(!!p.alone), [f, setF] = useState(p.first), [l, setL] = useState(p.last), [e, setE] = useState(p.email), [busy, setBusy] = useState(false), [err, setErr] = useState(''), [r, setR] = useState<Out | null>(null);
  const send = async () => { setErr(''); setR(null); if (!f.trim() || !l.trim() || !/^\S+@\S+\.\S+$/.test(e.trim())) return setErr('Enter your first name, last name and email.'); setBusy(true); try { setR(await call<Out>('resend', { first: f.trim(), last: l.trim(), email: e.trim() })); } catch (x) { setErr((x as Error).message); } setBusy(false); };
  const say = r && ({ sent: ['Your code is on the way.', 'We texted it to the mobile number on your application.' + (p.alone ? '' : ' Enter it above.')], waiting: ["Your pre-approval hasn't been finalized.", `Please contact your loan officer.${r.told ? ' We let them know you asked.' : ''}`], failed: ["We couldn't text your code.", `Please contact your loan officer.${r.told ? ' We let them know you asked.' : ''}`], none: ["We couldn't find you.", 'Check your name and email, or start an application.'] })[r.outcome];
  return <View style={{ marginTop: p.alone ? 0 : 8 }}>{!p.alone && <Way t="Lost your code?" go="Resend my code" down={on} tap={() => { setOn(!on); setR(null); setErr(''); }} />}
    {on && <View style={{ gap: 14, paddingTop: p.alone ? 0 : 6, paddingBottom: p.alone ? 0 : 18 }}><Text style={s.mut}>Use the name and email on your application.</Text><Field label="First name" v={f} on={setF} autoComplete="given-name" textContentType="givenName" /><Field label="Last name" v={l} on={setL} autoComplete="family-name" textContentType="familyName" /><Field label="Email" v={e} on={setE} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" textContentType="emailAddress" />
      {!!err && <Text accessibilityLiveRegion="polite" style={s.err}>{err}</Text>}{say && <View accessibilityLiveRegion="polite" style={{ backgroundColor: '#EAF1FB', borderRadius: 10, padding: 16, gap: 4 }}><Text style={s.b}>{say[0]}</Text><Text style={s.p}>{say[1]}</Text></View>}
      {r && r.outcome !== 'sent' && r.outcome !== 'none' ? <Btn line t="Call (833) 302-8953" on={p.call} /> : r?.outcome !== 'sent' && <Btn dark off={busy} t={busy ? 'One moment' : 'Resend my code'} on={send} />}
      {p.alone && r?.outcome === 'sent' && <Btn t="Enter my code" on={p.alone} />}
      {p.preview && <Text style={[s.small, { textAlign: 'center' }]}>In this preview, nothing is sent. An email with the word wait shows the other answer.</Text>}</View>}{!p.alone && <Way t="Don't have a pre-approval code?" go="Start your application" tap={() => open(APPLY)} />}</View>;
}
