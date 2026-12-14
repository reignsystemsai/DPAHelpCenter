const signature = [137, 80, 78, 71, 13, 10, 26, 10];
const liveName = /^DPA_Live_(?:FL|GA)_(\d{4}-\d{2}-\d{2})\.png$/;
const programName = /^DPA_Card_(?:Florida|Georgia)\.png$/;

export function isCardName(name, now = Date.now()) {
  if (programName.test(name)) return true;
  const match = liveName.exec(name);
  if (!match) return false;
  const date = Date.parse(match[1] + "T23:00:00Z");
  if (!Number.isFinite(date) || new Date(date).toISOString().slice(0, 10) !== match[1]) return false;
  return date >= now - 24 * 3600_000 && date <= now + 370 * 24 * 3600_000;
}

export function isExpectedPng(bytes) {
  if (bytes.length < 33 || bytes.length > 2_000_000 || !signature.every((byte, index) => bytes[index] === byte)) return false;
  const fields = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return fields.getUint32(8) === 13 && fields.getUint32(12) === 0x49484452
    && fields.getUint32(16) === 1170 && fields.getUint32(20) === 2532;
}

export function isSchedule(value, now = Date.now()) {
  const rows = value.trim().split("\n");
  if (rows.length !== 25 || rows.shift() !== "state,event_date,starts_at,active_from,active_through,filename") return false;
  const names = new Set();
  for (const row of rows) {
    const [state, date, startsAt, from, through, name, extra] = row.split(",");
    if (!["FL", "GA"].includes(state) || extra !== undefined || !isCardName(name ?? "", now)
      || name !== `DPA_Live_${state}_${date}.png` || through !== date
      || !/^\d{4}-\d{2}-\d{2}$/.test(from ?? "") || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(startsAt ?? "")) {
      return false;
    }
    names.add(name);
  }
  return names.size === 24;
}
