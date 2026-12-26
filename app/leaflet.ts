// The street map library for browsers, fetched once.
export const short = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(2).replace(/0$/, '')}M` : `$${Math.round(n / 1000)}K`),
  CDN = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min';
let lib: Promise<any> | undefined;
export const leaflet = () => (lib ||= new Promise((ok, no) => { const c = document.createElement('link'); c.rel = 'stylesheet'; c.href = CDN + '.css'; const j = document.createElement('script'); j.src = CDN + '.js'; j.onload = () => ok((globalThis as any).L); j.onerror = no; document.head.append(c, j); }));
