// The time they said out loud wins over the time she worked out. "7 PM" is always saved as 19:00.
export function heardTime(when, said) {
  const w = String(when || ""), d = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/.exec(w), t = String(said || "").toLowerCase().replace(/\./g, "");
  if (!d) return w;
  if (/\bnoon\b/.test(t)) return d[1] + "T12:00";
  const m = /\b(\d{1,2})(?::(\d{2}))?\s*(am|pm|in the morning|in the afternoon|in the evening|at night)?/.exec(t); if (!m) return w;
  let h = Number(m[1]); const min = m[2] || "00", part = m[3] || ""; if (h > 23 || Number(min) > 59) return w;
  if (h > 12) return `${d[1]}T${String(h).padStart(2, "0")}:${min}`;
  // No AM or PM said: calls only happen 9 AM to 7:45 PM, so 1 to 7 means afternoon or evening, and 8 is taken as morning.
  const pm = /pm|afternoon|evening|night/.test(part) || !part && (h === 12 || h < 8);
  h = h % 12 + (pm ? 12 : 0);
  return `${d[1]}T${String(h).padStart(2, "0")}:${min}`;
}
