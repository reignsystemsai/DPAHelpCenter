// Distance and drive-time rules. Pure, so they can be tested without the network.
export const FAR = 600, BUFFER = 15, HOUR = 60;
const rad = (d) => d * Math.PI / 180;
export function miles(a, b) {
  const x = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 3958.8 * 2 * Math.asin(Math.sqrt(x));
}
// Minutes behind the wheel, or Infinity when it can't be driven.
export function drive(a, b) {
  const m = miles(a, b);
  return m > FAR ? Infinity : m <= 15 ? m * 1.35 / 25 * 60 : m * 1.2 / 60 * 60;
}
const mins = (ms) => ms / 60000;
// Can the realtor be at `to` by `slot`, from where the phone is and around the meetings already booked?
export function reachable(slot, to, phone, others, now) {
  if (now + (drive(phone, to) + BUFFER) * 60000 > slot) return false;
  return others.every((o) => {
    const gap = mins(Math.abs(slot - o.at)) - HOUR;
    return gap >= drive(o, to) + (gap > 0 ? BUFFER : 0) && gap >= 0;
  });
}
// Too late to make it: the drive is longer than the time left. Not drivable at all: say so a day ahead.
export function late(slot, to, phone, now) {
  const left = mins(slot - now), d = drive(phone, to);
  return d === Infinity ? left <= 1440 : d > left;
}
// Up to five times: the first and last of each day.
export function pick(slots, day) {
  return slots.filter((s, i) => i === 0 || i === slots.length - 1 || day(slots[i - 1]) !== day(s) || day(slots[i + 1]) !== day(s)).slice(0, 5);
}
