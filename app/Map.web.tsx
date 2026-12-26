// The browser preview draws a simple map for the made-up homes. The iPhone app uses Apple Maps.
import { Pressable, Text, View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import type { Home } from './api';
import { N, R } from './ui';

const short = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(2).replace(/0$/, '')}M` : `$${Math.round(n / 1000)}K`), AT = [[24, 58], [166, 98], [70, 188], [206, 178], [196, 16]];
export default function Map({ list, red, tap, nums }: { list: Home[]; red: boolean; tap: (h: Home) => void; nums?: boolean }) {
  const p = list.filter((h) => h.sample); if (!p.length) return null;
  return <View style={{ height: 250, backgroundColor: '#EEF2F8', alignItems: 'center', overflow: 'hidden' }}><View style={{ width: 390, height: 250 }}><Svg width={390} height={250} viewBox="0 0 390 250" accessibilityLabel="Map of made-up homes"><Rect width={390} height={250} fill="#EEF2F8" /><Path d="M306 0c-16 60 16 110-6 160-12 36 10 66-2 90h92V0Z" fill="#C6DAF2" /><Path d="M60 150h70v52H60zM196 24h56v44h-56z" fill="#D7E6D9" /><Path d="M0 84h304M0 214h298M150 0v250M0 20l300 156" stroke="#fff" strokeWidth={9} /><Path d="M0 132h300M48 0v250M96 0v250M206 0v250M256 0v250M0 44h300M0 174h298" stroke="#fff" strokeWidth={4} />{nums && p.length > 1 && <Path d={'M' + p.map((h) => { const [x, y] = AT[(Number(h.id.slice(1)) - 1) % 5] || AT[0]; return `${x + 18} ${y + 17}`; }).join('L')} stroke={N} strokeWidth={3} strokeDasharray="8 6" fill="none" />}</Svg>
    {p.map((h, i) => { const [x, y] = AT[(Number(h.id.slice(1)) - 1) % 5] || AT[0]; return <Pressable key={h.id} accessibilityRole="button" accessibilityLabel={`${short(h.price)}, ${h.address}`} hitSlop={8} onPress={() => tap(h)} style={{ position: 'absolute', left: x, top: y, height: 34, paddingHorizontal: nums ? 13 : 11, borderRadius: nums ? 17 : 4, backgroundColor: red ? R : N, justifyContent: 'center' }}><Text style={{ color: '#fff', fontSize: 15, fontWeight: '700' }}>{nums ? i + 1 : short(h.price)}</Text></Pressable>; })}</View></View>;
}
