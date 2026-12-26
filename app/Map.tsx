import { StyleSheet, Text, View } from 'react-native';
import MapView, { Marker, Polyline } from 'react-native-maps';
import type { Home } from './api';
import { N, R } from './ui';

export const short = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(2).replace(/0$/, '')}M` : `$${Math.round(n / 1000)}K`);
export default function Map({ list, red, tap, nums }: { list: Home[]; red: boolean; tap: (h: Home) => void; nums?: boolean }) {
  const p = list.filter((h) => h.lat && h.lng).slice(0, 60); if (!p.length) return null;
  const a = p.map((h) => h.lat!).sort((x, y) => x - y), b = p.map((h) => h.lng!).sort((x, y) => x - y), mid = (v: number[]) => v[Math.floor(v.length / 2)], wide = (v: number[]) => Math.min(1.2, Math.max(0.06, (v[v.length - 1] - v[0]) * 1.3));
  return <MapView key={nums ? p.map((h) => h.id).join() : `${p.length}${p[0].id}`} style={{ height: 250 }} initialRegion={{ latitude: mid(a), longitude: mid(b), latitudeDelta: wide(a), longitudeDelta: wide(b) }}>
    {nums && p.length > 1 && <Polyline coordinates={p.map((h) => ({ latitude: h.lat!, longitude: h.lng! }))} strokeColor={N} strokeWidth={3} lineDashPattern={[8, 6]} />}
    {p.map((h, i) => <Marker key={h.id} coordinate={{ latitude: h.lat!, longitude: h.lng! }} onPress={() => tap(h)} accessibilityLabel={`${short(h.price)}, ${h.address}`}><View style={[m.pin, { backgroundColor: red ? R : N }]}><Text style={m.t}>{nums ? i + 1 : short(h.price)}</Text></View></Marker>)}</MapView>;
}
const m = StyleSheet.create({ pin: { height: 32, paddingHorizontal: 10, borderRadius: 4, justifyContent: 'center' }, t: { color: '#fff', fontSize: 14, fontWeight: '700' } });
