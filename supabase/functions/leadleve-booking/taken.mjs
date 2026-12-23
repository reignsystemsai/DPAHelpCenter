// Keep only the start times (ISO) whose call would not overlap a booked call. taken = [[start, end], ...] in ms.
export function openTimes(list, taken, minutes) {
  return list.filter((iso) => { const t = Date.parse(iso), end = t + minutes * 60000; return !taken.some(([s, e]) => t < e && end > s); });
}
