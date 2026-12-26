// The big map on iPhone. It can say what area is showing, and turn a drawing into a place on the map.
import { forwardRef, useImperativeHandle, useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import MapView, { Marker, Polygon } from 'react-native-maps';
import type { Home } from './api';
import { short } from './Map';
import { N, R } from './ui';

export type Zoned = { box: () => Promise<number[] | null>; points: (xy: number[][]) => Promise<number[][]> };
export type ZoneProps = { homes: Home[]; shape: number[][] | null; box: number[] | null; pick: string; tap: (h: Home) => void; moved: () => void };
const START = { latitude: 26.14, longitude: -80.2, latitudeDelta: 0.42, longitudeDelta: 0.34 };
export default forwardRef<Zoned, ZoneProps>(function Zone({ homes, shape, box, pick, tap, moved }, ref) {
  const map = useRef<MapView>(null), p = homes.filter((h) => h.lat && h.lng).slice(0, 80), at = box || (shape ? [Math.min(...shape.map((x) => x[0])), Math.min(...shape.map((x) => x[1])), Math.max(...shape.map((x) => x[0])), Math.max(...shape.map((x) => x[1]))] : null);
  const first = useRef(at ? { latitude: (at[0] + at[2]) / 2, longitude: (at[1] + at[3]) / 2, latitudeDelta: (at[2] - at[0]) * 1.1, longitudeDelta: (at[3] - at[1]) * 1.1 } : p.length && p.length < 80 ? { latitude: (Math.min(...p.map((h) => h.lat!)) + Math.max(...p.map((h) => h.lat!))) / 2, longitude: (Math.min(...p.map((h) => h.lng!)) + Math.max(...p.map((h) => h.lng!))) / 2, latitudeDelta: Math.max(0.05, (Math.max(...p.map((h) => h.lat!)) - Math.min(...p.map((h) => h.lat!))) * 1.3), longitudeDelta: Math.max(0.05, (Math.max(...p.map((h) => h.lng!)) - Math.min(...p.map((h) => h.lng!))) * 1.3) } : START);
  useImperativeHandle(ref, () => ({ box: async () => { const b = await map.current?.getMapBoundaries(); return b ? [b.southWest.latitude, b.southWest.longitude, b.northEast.latitude, b.northEast.longitude] : null; },
    points: async (xy) => { const out: number[][] = []; for (const [x, y] of xy) { const c = await map.current?.coordinateForPoint({ x, y }); if (c) out.push([c.latitude, c.longitude]); } return out; } }), []);
  return <MapView ref={map} style={StyleSheet.absoluteFill} initialRegion={first.current} onRegionChangeComplete={(_, d) => { if (d?.isGesture !== false) moved(); }} rotateEnabled={false} pitchEnabled={false}>
    {shape && <Polygon coordinates={shape.map(([latitude, longitude]) => ({ latitude, longitude }))} strokeColor={R} strokeWidth={3} fillColor="rgba(210,38,48,0.10)" />}
    {p.map((h) => <Marker key={h.id + (pick === h.id)} coordinate={{ latitude: h.lat!, longitude: h.lng! }} zIndex={pick === h.id ? 9 : 1} onPress={() => tap(h)} accessibilityLabel={`${short(h.price)}, ${h.address}`}><View style={{ height: 28, paddingHorizontal: 9, borderRadius: 14, justifyContent: 'center', backgroundColor: pick === h.id ? R : N }}><Text style={{ color: '#fff', fontSize: 13, fontWeight: '700' }}>{short(h.price)}</Text></View></Marker>)}</MapView>;
});
