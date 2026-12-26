import { useState } from 'react';
import { Image, KeyboardAvoidingView, Linking, Pressable, ScrollView, StyleSheet, Text, TextInput } from 'react-native';
import { ask, C, SITE } from './shared';

export default function SignIn({ onCode, onSample }: { onCode: () => void; onSample: () => void }) {
  const [form, setForm] = useState(false), [email, setEmail] = useState(''), [password, setPassword] = useState(''), [said, setSaid] = useState(''), [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true); setSaid('');
    try { if ((await ask({ action: 'review', email, password })).demo) onSample(); } catch (e: any) { setSaid(e.message); setBusy(false); }
  };
  return (
    <KeyboardAvoidingView behavior="padding" style={[StyleSheet.absoluteFill, { backgroundColor: '#fff' }]}>
      <ScrollView contentContainerStyle={s.page} keyboardShouldPersistTaps="handled">
        <Image source={require('./assets/splash.png')} style={s.logo} resizeMode="contain" accessibilityLabel="DPA Help Center" />
        <Text style={s.title}>Your clients, calls and meetings</Text>
        {form ? <>
          <TextInput style={s.box} value={email} onChangeText={setEmail} placeholder="Email" placeholderTextColor={C.GREY} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" textContentType="username" accessibilityLabel="Email" />
          <TextInput style={s.box} value={password} onChangeText={setPassword} placeholder="Password" placeholderTextColor={C.GREY} secureTextEntry textContentType="password" accessibilityLabel="Password" onSubmitEditing={go} />
          {!!said && <Text style={s.said}>{said}</Text>}
          <Pressable style={[s.btn, busy && { opacity: 0.6 }]} disabled={busy} onPress={go} accessibilityRole="button"><Text style={s.btnText}>Sign in</Text></Pressable>
          <Pressable style={s.link} onPress={() => setForm(false)} accessibilityRole="button"><Text style={s.linkText}>Back</Text></Pressable>
        </> : <>
          <Pressable style={s.btn} onPress={onCode} accessibilityRole="button"><Text style={s.btnText}>Email me a sign-in code</Text></Pressable>
          <Pressable style={s.link} onPress={() => setForm(true)} accessibilityRole="button"><Text style={s.linkText}>Sign in with a password</Text></Pressable>
        </>}
        <Pressable style={s.link} onPress={() => Linking.openURL(SITE + 'privacy/')} accessibilityRole="link"><Text style={s.small}>Privacy policy</Text></Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
const s = StyleSheet.create({
  page: { flexGrow: 1, justifyContent: 'center', padding: 28 }, logo: { width: 260, height: 100, alignSelf: 'center' },
  title: { fontSize: 32, lineHeight: 37, fontWeight: '600', letterSpacing: -1, color: C.NAVY, textAlign: 'center', marginTop: 8, marginBottom: 28 },
  box: { borderBottomWidth: 1, borderColor: C.NAVY, fontSize: 18, paddingVertical: 14, color: C.NAVY, marginBottom: 12 }, said: { color: C.RED, fontSize: 16, marginTop: 4 },
  btn: { marginTop: 16, backgroundColor: C.RED, borderRadius: 3, paddingVertical: 18, alignItems: 'center' }, btnText: { color: '#fff', fontSize: 17, fontWeight: '600' },
  link: { paddingVertical: 16, alignItems: 'center' }, linkText: { fontSize: 17, fontWeight: '600', color: C.NAVY }, small: { fontSize: 15, color: C.GREY },
});
