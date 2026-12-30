// Which words go with this moment, by where their application is.
export function pick({ touch, status }) {
  const open = status?.state === "opened";
  if (touch === "done") return status?.booked ? "donebooked" : "done";
  if (touch === "back") return "back";
  if (touch === "missed") return open ? "missedopen" : "missed";
  if (touch === "day2") return open ? "d2open" : "d2new";
  if (touch === "day3") return open ? "d3open" : "d3new";
  throw new RangeError("Unknown moment: " + touch);
}
