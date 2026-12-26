// DPA Help Center: the Manager and the website in one app, with one login.
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import type { ShouldStartLoadRequest } from 'react-native-webview/lib/WebViewTypes';
import * as loc from './location';
import Meetings from './Meetings';
import SignIn from './SignIn';
import SAMPLE from './sample/script';
import { API, C, SITE } from './shared';

const { NAVY, RED } = C, MANAGER = SITE + 'manager/';

// Each Manager button opens the same page its own menu opens. Meetings is the app's own screen.
const TABS = [
  { name: 'Today', open: '#nav-home' },
  { name: 'Meetings', open: 'meetings' },
  { name: 'PrepHub', open: '[data-view="prephub"]' },
  { name: 'LeadLeve', open: '#nav-leadleve' },
  { name: 'Inbox', open: '#nav-inbox' },
  { name: 'Website', open: '' },
];
// Pages that stay in the app. Everything else opens in Safari.
const IN_APP = /^https:\/\/([a-z0-9-]+\.)*(dpahelpcenter\.com|leadleve\.com|stripe\.com|stripe\.network|supabase\.co)([/:?#]|$)/i;

const go = (sel: string) => `(function(){var n=0,t=setInterval(function(){var b=document.querySelector(${JSON.stringify(sel)});if(b){clearInterval(t);b.click();window.scrollTo(0,0);}else if(++n>40)clearInterval(t);},150);})();true;`;

// Once the owner is signed in to the Manager, the page asks the server for this phone's own key.
// Only that key leaves the page. The login itself never does.
const PAIR = `(function(){if(window.__dpaPair)return;window.__dpaPair=setInterval(function(){try{
  var k=Object.keys(localStorage).find(function(x){return /^sb-.*-auth-token$/.test(x)});if(!k)return;
  var s=JSON.parse(localStorage.getItem(k)),a=s&&s.access_token;if(!a||s.expires_at*1000<Date.now())return;
  clearInterval(window.__dpaPair);
  fetch(${JSON.stringify(API)},{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+a},body:JSON.stringify({action:'device'})})
   .then(function(r){return r.ok?r.json():null}).then(function(j){if(j&&j.device)window.ReactNativeWebView.postMessage(JSON.stringify({device:j.device}))}).catch(function(){window.__dpaPair=0});
}catch(e){}},1500);})();true;`;

SplashScreen.preventAutoHideAsync().catch(() => {});

function Page({ uri, shown, web, before, onLoaded, onMessage }: { uri: string; shown: boolean; web: React.RefObject<WebView | null>; before?: string; onLoaded?: () => void; onMessage?: (e: WebViewMessageEvent) => void }) {
  const [failed, setFailed] = useState(false);
  const allow = useCallback((r: ShouldStartLoadRequest) => {
    if (/^(about|data|blob):/i.test(r.url) || IN_APP.test(r.url) || r.isTopFrame === false) return true;
    Linking.openURL(r.url).catch(() => {}); return false;
  }, []);
  return (
    <View style={[StyleSheet.absoluteFill, !shown && { display: 'none' }]}>
      <WebView
        ref={web} source={{ uri }} style={s.fill} originWhitelist={['*']} injectedJavaScriptBeforeContentLoaded={before} incognito={!!before} applicationNameForUserAgent="DPAHelpCenterApp/1.0"
        sharedCookiesEnabled allowsBackForwardNavigationGestures pullToRefreshEnabled allowsInlineMediaPlayback
        mediaPlaybackRequiresUserAction={false} mediaCapturePermissionGrantType="grantIfSameHostElsePrompt" setSupportMultipleWindows={false} decelerationRate="normal"
        onShouldStartLoadWithRequest={allow} onMessage={onMessage}
        onLoadEnd={() => { SplashScreen.hideAsync().catch(() => {}); onLoaded?.(); }}
        onError={() => { setFailed(true); SplashScreen.hideAsync().catch(() => {}); }}
        onContentProcessDidTerminate={() => web.current?.reload()}
        startInLoadingState renderLoading={() => <View style={[StyleSheet.absoluteFill, s.center]}><ActivityIndicator color={RED} /></View>}
      />
      {failed && <View style={[StyleSheet.absoluteFill, s.center]}>
        <Text style={s.title}>No connection right now.</Text>
        <Pressable style={s.btn} onPress={() => { setFailed(false); web.current?.reload(); }}><Text style={s.btnText}>Try again</Text></Pressable>
      </View>}
    </View>
  );
}

export default function App() {
  const manager = useRef<WebView>(null), site = useRef<WebView>(null);
  const [tab, setTab] = useState(0), [siteOpened, setSiteOpened] = useState(false), [askLocation, setAskLocation] = useState(false);
  // 'in' once this phone has its key; 'code' while the Manager emails a sign-in code; 'sample' for the made-up customers.
  const [who, setWho] = useState<'' | 'out' | 'code' | 'in' | 'sample'>('');
  const inside = who === 'in' || who === 'sample';
  const pick = (i: number) => {
    if (TABS[i].open.startsWith('m')) {} else if (TABS[i].open) manager.current?.injectJavaScript(go(TABS[i].open)); else setSiteOpened(true);
    setTab(i);
  };
  useEffect(() => {
    const t = setTimeout(() => SplashScreen.hideAsync().catch(() => {}), 8000);
    loc.signedIn().then((y) => setWho(y ? 'in' : 'out')).catch(() => setWho('out')).finally(() => SplashScreen.hideAsync().catch(() => {}));
    loc.start().catch(() => {});
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') loc.start().catch(() => {}); });
    return () => { clearTimeout(t); sub.remove(); };
  }, []);
  const out = async () => {
    if (who === 'in') { manager.current?.injectJavaScript(`try{localStorage.clear()}catch(e){}true;`); await loc.forget(); await new Promise((ok) => setTimeout(ok, 300)); }
    setSiteOpened(false); setTab(0); setWho('out');
  };
  const onMessage = useCallback(async (e: WebViewMessageEvent) => {
    if (!e.nativeEvent.url.startsWith(MANAGER)) return;
    try {
      const { device } = JSON.parse(e.nativeEvent.data); if (!/^[a-f0-9]{48}$/.test(device)) return;
      await loc.remember(device); setWho('in');
      if (await loc.allowed()) await loc.start(); else setAskLocation(true);
    } catch {}
  }, []);
  return (
    <SafeAreaProvider>
      <SafeAreaView style={s.root} edges={['top', 'left', 'right', 'bottom']}>
        <StatusBar style="dark" />
        <View style={s.fill}>
          {(inside || who === 'code') && <Page key={who === 'sample' ? 'sample' : 'live'} before={who === 'sample' ? SAMPLE : undefined} uri={MANAGER} shown={tab !== 5 && tab !== 1} web={manager} onMessage={onMessage} onLoaded={() => { if (who !== 'sample') loc.signedIn().then((y) => { if (!y) manager.current?.injectJavaScript(PAIR); }).catch(() => {}); }} />}
          {inside && tab === 1 && <Meetings sample={who === 'sample'} onLocation={() => setAskLocation(true)} onSignOut={out} />}
          {who === 'out' && <SignIn onCode={() => { setTab(0); setWho('code'); }} onSample={() => { setTab(0); setWho('sample'); setAskLocation(true); }} />}
          {siteOpened && <Page uri={SITE} shown={tab === 5} web={site} />}
        </View>
        {who === 'code' && <Pressable style={s.tab} onPress={() => setWho('out')} accessibilityRole="button"><Text style={s.tabText}>Back</Text></Pressable>}
        {inside && <View style={s.bar} accessibilityRole="tablist">
          {TABS.map((t, i) => (
            <Pressable key={t.name} style={s.tab} onPress={() => pick(i)} accessibilityRole="tab" accessibilityState={{ selected: tab === i }}>
              <View style={[s.dot, tab === i && { backgroundColor: RED }]} />
              <Text numberOfLines={1} style={[s.tabText, tab === i && s.tabOn]}>{t.name}</Text>
            </Pressable>
          ))}
        </View>}
        {askLocation && <View style={[StyleSheet.absoluteFill, s.center]}>
          <Text style={s.title}>Clients only see times you can get to</Text>
          <Text style={s.text}>DPA Help Center uses this phone's location, even when the app is closed, to hide times you can't get to. Only your latest location is kept. You can turn it off in Meetings.</Text>
          <Pressable style={s.btn} onPress={async () => { try { await loc.ask(); await loc.start(); } catch {} setAskLocation(false); }}><Text style={s.btnText}>Continue</Text></Pressable>
        </View>}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#fff' }, fill: { flex: 1, backgroundColor: '#fff' },
  center: { alignItems: 'center', justifyContent: 'center', padding: 32, backgroundColor: '#fff' },
  title: { fontSize: 28, lineHeight: 33, fontWeight: '600', letterSpacing: -0.8, color: NAVY, textAlign: 'center' },
  text: { marginTop: 14, fontSize: 17, lineHeight: 25, color: '#4F5C78', textAlign: 'center' },
  btn: { marginTop: 28, backgroundColor: RED, borderRadius: 3, paddingHorizontal: 34, paddingVertical: 17 }, btnText: { color: '#fff', fontSize: 17, fontWeight: '600' },
  bar: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#CFD6E3', backgroundColor: '#fff' },
  tab: { flex: 1, minHeight: 54, alignItems: 'center', justifyContent: 'center', gap: 6 }, dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: 'transparent' },
  tabText: { fontSize: 12, fontWeight: '500', color: '#4F5C78' }, tabOn: { color: NAVY, fontWeight: '700' },
});
