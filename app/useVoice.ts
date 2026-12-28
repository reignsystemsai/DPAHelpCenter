// The phone's microphone and speaker for Daisy. Recording stops by itself when the buyer stops talking.
import { useEffect, useRef } from 'react';
import { AudioPlayer, RecordingPresets, createAudioPlayer, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder } from 'expo-audio';
import { File, Paths } from 'expo-file-system';

export type Clip = { audio: string; mime: string };
export const useVoice = () => {
  const rec = useAudioRecorder({ ...RecordingPresets.HIGH_QUALITY, sampleRate: 24000, numberOfChannels: 1, bitRate: 48000, isMeteringEnabled: true }), stopper = useRef<((keep: boolean) => void) | null>(null), player = useRef<AudioPlayer | null>(null);
  const hush = () => { player.current?.remove(); player.current = null; };
  useEffect(() => () => { stopper.current?.(false); hush(); }, []);
  const listen = async (level: (n: number) => void, rest = 1400, most = 20000): Promise<Clip | null> => {
    hush(); const p = await requestRecordingPermissionsAsync(); if (!p.granted) throw new Error('Turn on the microphone for FT Homebuyers in Settings, or type to Daisy instead.');
    await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true }); await rec.prepareToRecordAsync(); rec.record();
    const keep = await new Promise<boolean>((done) => { let spoke = false, quiet = 0; const t0 = Date.now(), t = setInterval(() => { const db = rec.getStatus().metering ?? -60, loud = db > -34; level(Math.max(0, Math.min(1, (db + 55) / 45))); if (loud) { spoke = true; quiet = 0; } else quiet += 100; if ((spoke && quiet > rest) || Date.now() - t0 > most) end(true); else if (!spoke && Date.now() - t0 > 8000) end(false); }, 100); const end = (k: boolean) => { clearInterval(t); stopper.current = null; done(k); }; stopper.current = end; });
    await rec.stop(); await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }); if (!keep || !rec.uri) return null;
    const f = new File(rec.uri), audio = await f.base64(); try { f.delete(); } catch {} return { audio, mime: 'audio/m4a' };
  };
  const speak = async (url: string) => { hush(); const f = new File(Paths.cache, `daisy-${Date.now()}.mp3`); await File.downloadFileAsync(url, f); player.current = createAudioPlayer(f.uri); player.current.play(); };
  return { listen, stop: () => stopper.current?.(true), cancel: () => stopper.current?.(false), speak, hush, ready: () => {} };
};
