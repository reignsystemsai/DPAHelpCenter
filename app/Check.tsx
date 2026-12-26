// My DPA: the readiness questions and score. Leads go to PrepHub.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { CONSENT, DPA, JOBS, Lead, help, money, parts, phone10, score, send, taxYears } from './lead';
import { Btn, Field, H, N, Opt, R, Slide, open, s } from './ui';

export default function Check({ d, put, top }: { top: () => void; d: { lead: Lead; result: number | null }; put: (p: Partial<{ lead: Lead; result: number | null }>) => void }) {
  const [i, setI] = useState(0), [err, setErr] = useState(''), [busy, setBusy] = useState(false), [edit, setEdit] = useState(false);
  const id = useRef('DPA-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8).toUpperCase());
  const l = d.lead, set = (p: Partial<Lead>) => { setErr(''); put({ lead: { ...l, ...p } }); };
  useEffect(top, [i, edit, d.result]); // every screen opens at the top
  if (d.result !== null && !edit) {
    const back = <Btn line t="Back" on={() => { setErr(''); setI(5); setEdit(true); }} />; // back to their answers; the score stays saved
    const ok = parts(l), rows: [string, boolean, string][] = [['Credit', ok.credit, 'Many programs look for a 640 score.'], ['Income', ok.income, 'We look at your income and monthly debts together.'], ['Work history', ok.job, 'Lenders look for a steady two years.'], ['Tax returns', ok.taxes, 'Have your last two years filed.']];
    if (l.first === 'no') return <View style={s.col}><H>Thanks, {l.fn}. We have your information.</H><Text style={s.p}>FT Homebuyers is only for first-time buyers. Our team at DPA Help Center will look at what's open to you and reach out.</Text><Btn t="Book my call" on={() => open(DPA + '/book')} />{back}</View>;
    return <View style={s.col}><Text style={s.mut}>Your readiness score</Text><Text style={s.huge}>{d.result}%</Text><H>{d.result === 100 ? "You're DPA ready." : `You're ${d.result}% ready, and we're here to help you get to 100%.`}</H>
      <Text style={s.p}>On a {money(l.price)} home, you could get up to {money(help(l.price))} toward your down payment / closing costs if you qualify.</Text>
      <View>{rows.map(([t, y, why]) => <View key={t} style={s.row}><View style={{ flex: 1 }}><Text style={s.b}>{t}</Text>{!y && <Text style={s.mut}>{why}</Text>}</View><Text style={[s.b, { color: y ? N : R }]}>{y ? 'Ready' : 'Needs work'}</Text></View>)}</View>
      <Btn t="Book my call" on={() => open(DPA + '/book')} />{back}</View>;
  }
  const steps: { h: string; ui: ReactNode; ok?: () => string; auto?: boolean; go?: string }[] = [
    { h: 'Will this be your first home?', auto: true, ui: <><Opt t="Yes, my first home" sel={l.first === 'yes'} on={() => { set({ first: 'yes' }); setI(1); }} /><Opt t="No, I've owned a home" sel={l.first === 'no'} on={() => { set({ first: 'no' }); setI(1); }} /><Text style={s.mut}>Haven't owned a home in the last three years? Many programs still count you as a first-time buyer, so choose yes.</Text></> },
    { h: 'Where in Florida do you want to live?', ui: <><Field label="City" v={l.city} on={(city) => set({ city })} textContentType="addressCity" /><Field label="ZIP code" v={l.zip} on={(zip) => set({ zip })} keyboardType="number-pad" maxLength={5} /></>, ok: () => (l.city.trim().length < 2 ? 'Enter the city.' : /^3[234]\d{3}$/.test(l.zip) ? '' : 'Enter a Florida ZIP code.') },
    { h: 'About what is your credit score?', ui: <><Slide label="Credit score" v={l.credit} min={500} max={800} step={1} show={String} on={(credit) => set({ credit })} /><Text style={s.mut}>Your best guess is fine. We don't pull your credit here.</Text></> },
    { h: 'What is your household income?', ui: <Slide label="Income a year" v={l.income} min={30000} max={200000} step={1000} show={money} on={(income) => set({ income })} /> },
    { h: 'How have the last two years of work looked?', auto: true, ui: <>{JOBS.map(([v, t]) => <Opt key={v} t={t} sel={l.job === v} on={() => { set({ job: v }); setI(5); }} />)}</> },
    { h: 'Which tax returns have you filed?', ui: <>{taxYears().offered.map((y) => <Opt key={y} t={String(y)} sel={!!l.taxes?.includes(y)} on={() => { const t = l.taxes || []; set({ taxes: t.includes(y) ? t.filter((x) => x !== y) : [...t, y] }); }} />)}<Opt t="I didn't file" sel={!!l.taxes && !l.taxes.length} on={() => set({ taxes: [] })} /></>, ok: () => (l.taxes ? '' : 'Tap every year you filed.') },
    { h: 'Get your readiness score', go: 'Get my readiness score', ui: <><Text style={s.mut}>See how close you are to buying your first home and how much help you could get.</Text><View style={{ flexDirection: 'row', gap: 12 }}><View style={{ flex: 1 }}><Field label="First name" v={l.fn} on={(fn) => set({ fn })} textContentType="givenName" /></View><View style={{ flex: 1 }}><Field label="Last name" v={l.ln} on={(ln) => set({ ln })} textContentType="familyName" /></View></View><Field label="Mobile number" v={l.ph} on={(ph) => set({ ph })} keyboardType="phone-pad" textContentType="telephoneNumber" /><Field label="Email" v={l.em} on={(em) => set({ em })} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} textContentType="emailAddress" />
      <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: l.ok }} onPress={() => set({ ok: !l.ok })} style={s.ck}><View style={[s.box, l.ok && { backgroundColor: N }]}>{l.ok && <Svg width={14} height={14} viewBox="0 0 14 14"><Path d="m2 7 3.5 3.5L12 4" stroke="#fff" strokeWidth={2.2} fill="none" /></Svg>}</View><Text style={[s.lab, { flex: 1, fontWeight: '400' }]}>{CONSENT}</Text></Pressable>
      <Text style={s.small}>By tapping Get my readiness score, you agree to our <Text style={s.a} accessibilityRole="link" onPress={() => open(DPA + '/terms/')}>Terms</Text> and <Text style={s.a} accessibilityRole="link" onPress={() => open(DPA + '/privacy/')}>Privacy Policy</Text>.</Text></>,
      ok: () => (!l.fn.trim() || !l.ln.trim() ? 'Enter your first and last name.' : !/^[2-9]\d{9}$/.test(phone10(l.ph)) ? 'Enter a 10-digit mobile number.' : /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(l.em.trim()) ? '' : 'Enter your email.') },
  ], st = steps[i];
  const next = async () => {
    const e = st.ok?.() || ''; setErr(e); if (e) return; if (!st.go) return setI(i + 1);
    setBusy(true); try { await send(l, id.current); put({ result: score(l) }); setEdit(false); } catch (x) { setErr((x as Error).message); } setBusy(false);
  };
  return <View style={s.col}><View style={s.bar}><View style={[s.fill, { width: `${((i + 1) / steps.length) * 100}%` }]} /></View>
    {i > 0 && <Pressable accessibilityRole="button" style={s.link} onPress={() => { setErr(''); setI(i - 1); }}><Text style={s.a}>Back</Text></Pressable>}
    <H>{st.h}</H>{st.ui}{!!err && <Text accessibilityRole="alert" style={s.err}>{err}</Text>}{busy ? <ActivityIndicator color={R} /> : !st.auto && <Btn t={st.go || 'Continue'} on={next} />}</View>;
}

