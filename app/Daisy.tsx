// Daisy: say what you want once, then decide home by home. Keep it, skip it, or see it in person.
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path, Rect } from 'react-native-svg';
import { Pic } from './Art';
import Logo from './Logo';
import { Feed, Home, facts } from './api';
import { money } from './lead';
import { useVoice } from './useVoice';
import { Btn, G, L, N, R, W, s } from './ui';

export const URL_ = process.env.EXPO_PUBLIC_DAISY || 'https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/ft-daisy';
export type Want = { places: string[]; min: number | null; max: number | null; beds: number | null; baths: number | null; sqft: number | null; words: string[]; sort: string } & Plus;
export type Plus = { pay?: number | null; hoa?: number | null; no_hoa?: boolean | null; built?: number | null; garage?: number | null; lot?: number | null; days?: number | null; kind?: string | null; pool?: boolean | null; open?: boolean | null; cut?: boolean | null; tour?: boolean | null; box?: number[] | null; shape?: number[][] | null };
export const ANY: Want = { places: [], min: null, max: null, beds: null, baths: null, sqft: null, words: [], sort: 'newest' };
type Said = { heard: string; act: string; want: Want; pick: number | null; say: string; place?: string | null; voice: string | null; homes: Home[] | null; feeds: Feed[]; error?: string };
export const wantLine = (w: Want) => [w.places.slice(0, 3).join(' or '), w.min && w.max ? `${money(w.min)} to ${money(w.max)}` : w.max ? `up to ${money(w.max)}` : w.min ? `from ${money(w.min)}` : '', w.beds && `${w.beds}+ beds`, w.baths && `${w.baths}+ baths`, w.sqft && `${w.sqft.toLocaleString('en-US')}+ sq ft`, ...w.words].filter(Boolean).join(', ');
export const Mic = ({ c = '#fff', size = 26 }: { c?: string; size?: number }) => <Svg width={size} height={size} viewBox="0 0 24 24"><Rect x={8.500} y={2.500} width={7} height={11.500} rx={3.500} fill={c} /><Path d="M5 11.500a7 7 0 0 0 14 0M12 18.500V22" stroke={c} strokeWidth={2} strokeLinecap="round" fill="none" /></Svg>;

export default function Daisy({ show, close, want, setWant, fresh, has, keep, view, book, dpa, go }: { show: boolean; close: () => void; want: Want; setWant: (w: Want) => void; fresh: Home[]; has: (id: string) => boolean; keep: (h: Home) => void; view: (h: Home) => void; book: (h: Home) => void; dpa: () => void; go: (place: string) => void }) {
  const voice = useVoice(), [mode, setMode] = useState<'rest' | 'hear' | 'think'>('rest'), [say, setSay] = useState(''), [heard, setHeard] = useState(''), [list, setList] = useState<Home[] | null>(null), [i, setI] = useState(0), [feeds, setFeeds] = useState<Feed[]>([]), [t, setT] = useState(''), [loud, setLoud] = useState(0), [err, setErr] = useState(''), alive = useRef(false), last = useRef('');
  const h = list?.[i];
  const hello = () => { const line = wantLine(want); setSay(fresh.length ? `${fresh.length === 1 ? 'One new home' : `${fresh.length} new homes`} since you were last here. Keep or skip?` : line ? `I remember you're looking for ${line}. Want to change anything, or tap Show me?` : 'Tell me what you want in a home. Try "three bedrooms in Fort Lauderdale under six hundred fifty thousand."'); setList(fresh.length ? fresh : null); setI(0); setHeard(''); setErr(''); };
  useEffect(() => { alive.current = show; if (show) hello(); else { voice.cancel(); voice.hush(); setMode('rest'); } }, [show]);
  const done = () => { setList(null); setSay("That's everything that matches. Change something, or look at your favorites when you're ready to book."); };
  const next = (n = i + 1) => { if (!list || n >= list.length) return done(); setI(n); };
  const leave = (f: () => void) => { close(); setTimeout(f, 350); };
  const send = async (b: Record<string, unknown>) => {
    setMode('think'); setErr('');
    try {
      const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 30000), r = await fetch(URL_, { method: 'POST', signal: stop.signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ app: true, want, home: h?.id, last: last.current, ...b }) }).finally(() => clearTimeout(timer)), j: Said = await r.json(); if (!r.ok) throw Error(j.error); if (!alive.current) return;
      const x = (j.pick && list?.[j.pick - 1]) || h; setHeard(j.heard); let line = j.say;
      if (j.act === 'search') { setWant(j.want); setList(j.homes?.length ? j.homes : null); setFeeds(j.feeds || []); setI(0); }
      else if (['next', 'save', 'book', 'open'].includes(j.act) && !x) line = 'Tell me what you want first, and I\'ll find some homes.';
      else if (j.act === 'next') { next(); line = ''; } else if (j.act === 'save' && x) { if (!has(x.id)) keep(x); if (x === h) next(); }
      else if (j.act === 'book' && x) return leave(() => book(x)); else if (j.act === 'open' && x) return leave(() => view(x)); else if (j.act === 'dpa') return leave(dpa); else if (j.act === 'go' && j.place) return leave(() => go(j.place!));
      if (line) { setSay(line); last.current = line; if (line === j.say && j.voice && b.audio) voice.speak(URL_ + j.voice).catch(() => {}); }
    } catch (e) { setErr((e as Error).message && !/abort|fetch|network/i.test((e as Error).message) ? (e as Error).message : "Daisy couldn't connect. Try again."); }
    setMode('rest'); setLoud(0);
  };
  const talk = async () => { voice.ready(); if (mode === 'hear') return voice.stop(); if (mode === 'think') return; setErr(''); setHeard(''); setMode('hear'); try { const c = await voice.listen(setLoud); if (!alive.current) return; if (c) return send(c); setErr("I didn't hear anything. Tap the microphone and try again."); } catch (e) { setErr((e as Error).message); } setMode('rest'); setLoud(0); };
  const type = () => { const x = t.trim(); if (!x || mode !== 'rest') return; setT(''); send({ text: x }); };
  const feed = h && feeds.find((f) => f.id === h.feed_id), line = wantLine(want);
  return <Modal visible={show} animationType="slide" onRequestClose={close}><SafeAreaProvider><SafeAreaView edges={['top']} style={{ backgroundColor: N }} /><SafeAreaView edges={['left', 'right', 'bottom']} style={{ flex: 1, backgroundColor: '#fff' }}><KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, width: '100%', maxWidth: 640, alignSelf: 'center' }}>
    <View style={{ backgroundColor: N, paddingHorizontal: 20, paddingTop: 14, paddingBottom: 18, gap: 14 }}><View style={[s.pair, { alignItems: 'center' }]}><Logo navy height={34} /><Pressable accessibilityRole="button" onPress={close} style={{ minHeight: 44, justifyContent: 'center' }}><Text style={{ fontSize: 17, fontWeight: '600', color: '#fff' }}>Done</Text></Pressable></View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}><View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: R, alignItems: 'center', justifyContent: 'center' }}><Mic size={26} /></View><View><Text accessibilityRole="header" style={{ fontSize: 30, lineHeight: 34, fontWeight: '700', letterSpacing: -0.9, color: '#fff' }}>Daisy</Text><Text style={{ fontSize: 16, color: '#CBDAF0' }}>Home search assistance</Text></View></View></View>
    <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 18, paddingBottom: 16, gap: 14 }}>
      {!!heard && <View style={{ alignSelf: 'flex-end', maxWidth: '84%', backgroundColor: N, borderRadius: 16, paddingHorizontal: 16, paddingVertical: 10 }}><Text style={[s.p, { color: '#fff' }]}>{heard}</Text></View>}
      <View accessibilityLiveRegion="polite" style={{ alignSelf: 'flex-start', maxWidth: '92%', backgroundColor: W, borderRadius: 16, paddingHorizontal: 16, paddingVertical: 12 }}><Text style={[s.p, { fontWeight: '600' }]}>{say}</Text></View>
      {!!err && <Text accessibilityRole="alert" style={s.err}>{err}</Text>}
      {h ? <View style={{ gap: 12 }}><Pressable accessibilityRole="button" accessibilityLabel={`${money(h.price)}, ${h.address}. Open details`} onPress={() => leave(() => view(h))} style={{ borderRadius: 8, overflow: 'hidden', borderWidth: 1, borderColor: L }}><View style={{ height: 168, overflow: 'hidden', justifyContent: 'center' }} pointerEvents="none"><Pic h={h} /></View><View style={{ padding: 16, gap: 2 }}><View style={s.pair}><Text style={{ fontSize: 28, fontWeight: '700', letterSpacing: -0.8, color: N }}>{money(h.price)}</Text><Text style={s.small}>{i + 1} of {list!.length >= 100 ? '100+' : list!.length}</Text></View><Text style={s.p}>{facts(h)}</Text><Text style={s.mut}>{h.address}, {h.city}</Text>{!h.sample && <Text style={s.small}>{h.brokerage}</Text>}</View></Pressable>
        <View style={{ flexDirection: 'row', gap: 10 }}><View style={{ flex: 1 }}><Btn line t="Skip" on={() => next()} /></View><View style={{ flex: 1 }}><Btn dark t={has(h.id) ? 'Saved, next' : 'Keep it'} on={() => { if (!has(h.id)) keep(h); next(); }} /></View></View><Btn t="Schedule a showing" on={() => leave(() => book(h))} />{!!feed?.note && <Text style={s.small}>{feed.note}</Text>}</View>
        : !!line && <Btn t="Show me" off={mode !== 'rest'} on={() => send({ text: 'Show me homes that match my search' })} />}
      {!h && !line && mode === 'rest' && <View style={{ gap: 10, alignItems: 'flex-start' }}>{['3 bedrooms in Fort Lauderdale under $650,000', 'Homes in Hollywood with a pool', 'The cheapest homes you have'].map((x) => <Pressable key={x} accessibilityRole="button" onPress={() => send({ text: x })} style={{ minHeight: 46, paddingHorizontal: 16, borderRadius: 23, borderWidth: 1, borderColor: L, justifyContent: 'center' }}><Text style={{ fontSize: 16, fontWeight: '600', color: N }}>{x}</Text></Pressable>)}</View>}
      {!!line && <View style={[s.pair, { alignItems: 'center', gap: 12 }]}><Text style={[s.mut, { flex: 1 }]}>{line}</Text><Pressable accessibilityRole="button" onPress={() => { setWant(ANY); setList(null); setHeard(''); setSay('Fresh start. What are you looking for?'); }} style={s.link2}><Text style={s.a}>Start over</Text></Pressable></View>}
    </ScrollView>
    <View style={{ paddingHorizontal: 20, paddingTop: 10, paddingBottom: 12, gap: 6, borderTopWidth: 1, borderTopColor: L }}><Text style={[s.small, { textAlign: 'right' }]}>{mode === 'hear' ? "Listening. I'll stop when you do." : mode === 'think' ? 'Looking' : t.trim() ? ' ' : 'Tap and talk'}</Text>
      <View style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}><TextInput accessibilityLabel="Type to Daisy" placeholder="Or type it here" placeholderTextColor={G} value={t} onChangeText={setT} onSubmitEditing={type} returnKeyType="send" maxLength={300} style={[s.inp, { flex: 1, minWidth: 0 }]} />
        {t.trim() && mode === 'rest' ? <Pressable accessibilityRole="button" onPress={type} style={{ height: 54, paddingHorizontal: 20, borderRadius: 4, backgroundColor: N, justifyContent: 'center' }}><Text style={{ fontSize: 17, fontWeight: '700', color: '#fff' }}>Send</Text></Pressable>
        : <Pressable accessibilityRole="button" accessibilityLabel={mode === 'hear' ? 'Stop and send' : 'Talk to Daisy'} onPress={talk} disabled={mode === 'think'} style={{ width: 66, height: 66, alignItems: 'center', justifyContent: 'center' }}><View style={{ position: 'absolute', width: 66, height: 66, borderRadius: 33, backgroundColor: R, opacity: mode === 'hear' ? 0.22 : 0, transform: [{ scale: 1.05 + loud * 0.4 }] }} /><View style={{ width: 62, height: 62, borderRadius: 31, backgroundColor: mode === 'think' ? N : R, alignItems: 'center', justifyContent: 'center' }}>{mode === 'think' ? <ActivityIndicator color="#fff" /> : <Mic size={28} />}</View></Pressable>}</View>
    </View>
  </KeyboardAvoidingView></SafeAreaView></SafeAreaProvider></Modal>;
}
