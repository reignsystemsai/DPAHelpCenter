// The map in a browser: real streets, with prices, or numbered stops in driving order. The iPhone app uses Apple Maps.
import { useEffect, useRef } from 'react';
import { View } from 'react-native';
import type { Home } from './api';
import { N, R } from './ui';

const short = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(2).replace(/0$/, '')}M` : `$${Math.round(n / 1000)}K`), CDN = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min';
let lib: Promise<any> | undefined;
const leaflet = () => (lib ||= new Promise((ok, no) => { const c = document.createElement('link'); c.rel = 'stylesheet'; c.href = CDN + '.css'; const j = document.createElement('script'); j.src = CDN + '.js'; j.onload = () => ok((globalThis as any).L); j.onerror = no; document.head.append(c, j); }));
export default function Map({ list, red, tap, nums }: { list: Home[]; red: boolean; tap: (h: Home) => void; nums?: boolean }) {
  const box = useRef<View>(null), on = useRef(tap), p = list.filter((h) => h.lat && h.lng).slice(0, 100), key = p.map((h) => h.id).join() + red; on.current = tap;
  useEffect(() => {
    let m: any, gone = false; if (!p.length) return;
    leaflet().then((L) => { const el = box.current as unknown as HTMLElement; if (gone || !el) return; const at = p.map((h) => [Number(h.lat), Number(h.lng)]);
      m = L.map(el, { scrollWheelZoom: false }); m.attributionControl.setPrefix(''); L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '© OpenStreetMap contributors' }).addTo(m); if (nums && at.length > 1) L.polyline(at, { color: N, weight: 4, dashArray: '9 8' }).addTo(m);
      p.forEach((h, i) => { const t = nums ? String(i + 1) : short(h.price), w = nums ? 36 : 62; L.marker(at[i], { title: `${nums ? `Stop ${i + 1}, ` : ''}${short(h.price)}, ${h.address}`, icon: L.divIcon({ className: '', iconSize: [w, nums ? 36 : 32], html: `<div style="width:${w}px;height:${nums ? 36 : 32}px;border-radius:${nums ? 18 : 4}px;background:${red ? R : N};color:#fff;font:700 15px Inter,Arial,sans-serif;display:grid;place-items:center">${t}</div>` }) }).on('click', () => on.current(h)).addTo(m); });
      m.fitBounds(at, { padding: [44, 44], maxZoom: 14 }); }).catch(() => {});
    return () => { gone = true; m?.remove(); };
  }, [key]);
  return p.length ? <View ref={box} key={key} style={{ height: 270, backgroundColor: '#EEF2F8', zIndex: 0 }} /> : null;
}
