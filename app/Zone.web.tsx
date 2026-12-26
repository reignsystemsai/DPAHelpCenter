// The big map in a browser. The iPhone app uses Apple Maps.
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import type { Home } from './api';
import { leaflet, short } from './leaflet';
import { N, R } from './ui';
export type Zoned = { box: () => Promise<number[] | null>; points: (xy: number[][]) => Promise<number[][]> };
export type ZoneProps = { homes: Home[]; shape: number[][] | null; box: number[] | null; pick: string; tap: (h: Home) => void; moved: () => void };
export default forwardRef<Zoned, ZoneProps>(function Zone({ homes, shape, box, pick, tap, moved }, ref) {
  const el = useRef<View>(null), m = useRef<any>(null), pins = useRef<any>(null), LL = useRef<any>(null), on = useRef({ tap, moved, quiet: true }), draw = useRef(() => {}); on.current.tap = tap; on.current.moved = moved;
  draw.current = () => { const L = LL.current; if (!L) return; pins.current.clearLayers(); if (shape) L.polygon(shape, { color: R, weight: 3, fillOpacity: 0.1 }).addTo(pins.current);
    homes.filter((h) => h.lat && h.lng).slice(0, 100).forEach((h) => { const y = h.id === pick; L.marker([h.lat, h.lng], { zIndexOffset: y ? 999 : 0, title: `${short(h.price)}, ${h.address}`, icon: L.divIcon({ className: '', iconSize: [58, 28], html: `<div style="width:58px;height:28px;border-radius:14px;background:${y ? R : N};color:#fff;font:700 13px Inter,Arial,sans-serif;display:grid;place-items:center;box-shadow:0 2px 6px rgba(2,17,36,.3)">${short(h.price)}</div>` }) }).on('click', () => on.current.tap(h)).addTo(pins.current); }); };
  useEffect(() => { let gone = false; leaflet().then((L) => { if (gone || !el.current) return; LL.current = L; const p = homes.filter((h) => h.lat && h.lng).map((h) => [h.lat, h.lng]); const x = (m.current = L.map(el.current as unknown as HTMLElement, { zoomControl: false })); x.attributionControl.setPrefix(''); L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '© OpenStreetMap contributors' }).addTo(x); pins.current = L.layerGroup().addTo(x);
    if (box) x.fitBounds([[box[0], box[1]], [box[2], box[3]]]); else if (shape) x.fitBounds(shape); else if (p.length) x.fitBounds(p, { padding: [40, 40], maxZoom: 14 }); else x.setView([26.14, -80.2], 11); draw.current(); setTimeout(() => { on.current.quiet = false; }, 600); x.on('dragend zoomend', () => { if (!on.current.quiet) on.current.moved(); }); }).catch(() => {}); return () => { gone = true; m.current?.remove(); m.current = null; LL.current = null; }; }, []);
  useEffect(() => draw.current(), [homes, shape, pick]);
  useImperativeHandle(ref, () => ({ box: async () => { const b = m.current?.getBounds(); return b ? [b.getSouth(), b.getWest(), b.getNorth(), b.getEast()] : null; }, points: async (xy) => (m.current ? xy.map((p) => { const c = m.current.containerPointToLatLng(p); return [c.lat, c.lng]; }) : []) }), []);
  return <View ref={el} style={[StyleSheet.absoluteFill, { zIndex: 0, backgroundColor: '#EEF2F8' }]} />;
});
