const formats = new Map([
  ["audio/m4a", "m4a"], ["audio/mp4", "m4a"], ["audio/x-m4a", "m4a"],
  ["audio/mpeg", "mp3"], ["audio/mp3", "mp3"],
  ["audio/wav", "wav"], ["audio/x-wav", "wav"], ["audio/webm", "webm"],
  ["audio/ogg", "ogg"], ["audio/flac", "flac"],
]);
const maxBytes = 6 * 1024 * 1024;

export function helixVoiceMedia(input, account, sid) {
  if (input.get("NumMedia") !== "1") return null;
  const format = (input.get("MediaContentType0") ?? "").split(";")[0].trim().toLowerCase();
  const extension = formats.get(format);
  if (!extension) return null;
  let uri;
  try { uri = new URL(input.get("MediaUrl0") ?? ""); } catch { return null; }
  const expected = "/2010-04-01/Accounts/" + account + "/Messages/" + sid + "/Media/";
  if (uri.origin !== "https://api.twilio.com" || uri.username || uri.password || uri.search || uri.hash ||
      !uri.pathname.startsWith(expected) || !/^ME[0-9a-f]{32}$/i.test(uri.pathname.slice(expected.length)))
    return null;
  return { url: uri.href, extension, format };
}

export async function transcribeHelixVoice(media, username, password, openaiKey) {
  let response = await fetch(media.url, {
    headers: { Authorization: "Basic " + btoa(username + ":" + password) },
    redirect: "manual", signal: AbortSignal.timeout(12000),
  });
  if ([301, 302, 303, 307, 308].includes(response.status)) {
    const location = response.headers.get("Location");
    if (!location) throw new Error("Voice media redirect missing");
    const target = new URL(location, media.url);
    if (target.origin !== "https://mms.twiliocdn.com" || target.username || target.password || target.hash)
      throw new Error("Unexpected voice media redirect");
    await response.body?.cancel();
    // The signed URL authorizes this download. Do not forward Twilio credentials.
    response = await fetch(target, { redirect: "error", signal: AbortSignal.timeout(12000) });
  }
  if (!response.ok || !response.body || Number(response.headers.get("Content-Length")) > maxBytes)
    throw new Error("Voice media unavailable");
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > maxBytes) {
      await reader.cancel();
      throw new Error("Voice media too large");
    }
    chunks.push(value);
  }
  const payload = new FormData();
  payload.set("file", new Blob(chunks, { type: media.format }), "voice." + media.extension);
  payload.set("model", "gpt-4o-mini-transcribe");
  const result = await fetch("https://api.openai.com/v1/audio/transcriptions", {
    method: "POST", headers: { Authorization: "Bearer " + openaiKey }, body: payload,
    redirect: "error", signal: AbortSignal.timeout(45000),
  });
  if (!result.ok) throw new Error("Voice transcription unavailable");
  const { text } = await result.json();
  if (typeof text !== "string" || !text.trim() || Array.from(text.trim()).length > 2000)
    throw new Error("Invalid voice transcript");
  return text.trim();
}
