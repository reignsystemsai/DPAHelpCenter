// The browser's microphone and speaker for Daisy. Recording stops by itself when the buyer stops talking.
import { useEffect, useRef } from 'react';

export type Clip = { audio: string; mime: string };
const QUIET = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=';
export const useVoice = () => {
  const stopper = useRef<((keep: boolean) => void) | null>(null), el = useRef<HTMLAudioElement | null>(null);
  const hush = () => el.current?.pause();
  useEffect(() => () => { stopper.current?.(false); hush(); }, []);
  // Browsers only let sound play later if it started from a tap, so the first tap plays silence.
  const ready = () => { if (!el.current) { el.current = new Audio(QUIET); el.current.play().catch(() => {}); } };
  const listen = async (level: (n: number) => void, rest = 1400, most = 20000): Promise<Clip | null> => {
    hush(); const mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }).catch(() => { throw new Error('Allow the microphone in your browser, or type to Daisy instead.'); });
    const mime = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find((m) => MediaRecorder.isTypeSupported(m)) || '', r = new MediaRecorder(mic, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: 48000 }), parts: Blob[] = []; r.ondataavailable = (e) => parts.push(e.data);
    const ctx = new AudioContext(), an = ctx.createAnalyser(), buf = new Float32Array(an.fftSize); ctx.createMediaStreamSource(mic).connect(an); const over = new Promise((x) => (r.onstop = x)); r.start();
    const keep = await new Promise<boolean>((done) => { let spoke = false, quiet = 0; const t0 = Date.now(), t = setInterval(() => { an.getFloatTimeDomainData(buf); let s = 0; for (const v of buf) s += v * v; const rms = Math.sqrt(s / buf.length), loud = rms > 0.018; level(Math.min(1, rms * 9)); if (loud) { spoke = true; quiet = 0; } else quiet += 100; if ((spoke && quiet > rest) || Date.now() - t0 > most) end(true); else if (!spoke && Date.now() - t0 > 8000) end(false); }, 100); const end = (k: boolean) => { clearInterval(t); stopper.current = null; done(k); }; stopper.current = end; });
    r.stop(); await over; mic.getTracks().forEach((t) => t.stop()); ctx.close(); if (!keep) return null;
    const blob = new Blob(parts, { type: r.mimeType }), audio = await new Promise<string>((ok) => { const f = new FileReader(); f.onload = () => ok(String(f.result).split(',')[1]); f.readAsDataURL(blob); }); return { audio, mime: r.mimeType };
  };
  const speak = async (url: string) => { ready(); el.current!.src = url; await el.current!.play(); };
  return { listen, stop: () => stopper.current?.(true), cancel: () => stopper.current?.(false), speak, hush, ready };
};
