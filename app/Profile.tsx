// The buyer's profile: their name and a photo they can add, change or delete. Only they see it.
import { useState } from 'react';
import { Image, Pressable, Text, View } from 'react-native';
import { Who, call, mine } from './api';
import { Btn, H, L, N, s } from './ui';

export const Me = ({ who, size }: { who: Who; size: number }) => who.photo ? <Image source={{ uri: who.photo }} accessibilityLabel="Your photo" style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: L }} />
  : <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: N, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#fff', fontSize: size * 0.4, fontWeight: '700' }}>{(who.first || '?').slice(0, 1).toUpperCase()}</Text></View>;

export default function Profile({ who, token, set }: { who: Who; token: string; set: (w: Who) => void }) {
  const [busy, setBusy] = useState(''), [err, setErr] = useState(''), [sure, setSure] = useState(false);
  const run = async (t: string, f: () => Promise<Who | null>) => { setBusy(t); setErr(''); setSure(false); try { const r = await f(); if (r) set(r); } catch (e) { setErr((e as Error).message); } setBusy(''); };
  return <View style={s.col}><H>Your profile</H>
    <View style={{ alignItems: 'center', gap: 14, paddingVertical: 12 }}><Me who={who} size={132} /><Text style={{ fontSize: 22, fontWeight: '700', color: N }}>{who.full || who.first}</Text>{!!who.agent && <Text style={s.mut}>Your realtor: {who.agent.name}</Text>}</View>
    {!!err && <Text accessibilityRole="alert" style={s.err}>{err}</Text>}
    <Btn off={!!busy} t={busy === 'add' ? 'Saving your photo' : who.photo ? 'Change photo' : 'Add a photo'} on={() => run('add', () => mine(token))} />
    {!!who.photo && <Pressable accessibilityRole="button" disabled={!!busy} onPress={() => (sure ? run('del', () => call<Who>('photo', { token, remove: true })) : setSure(true))} style={[s.link2, { alignItems: 'center' }]}><Text style={s.a}>{busy === 'del' ? 'Deleting it' : sure ? 'Tap again to delete your photo' : 'Delete photo'}</Text></Pressable>}</View>;
}
