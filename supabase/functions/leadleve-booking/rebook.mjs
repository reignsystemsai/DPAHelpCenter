// The booking that still counts, if any. A missed call never blocks a new time.
// Still counts: coming up (or under an hour past, since callers can run late), answered, finished,
// or already paid for by a member, so nobody is charged twice for one client.
export function blockingBooking(rows, now) {
  return rows.find((r) => Date.parse(r.starts_at) > now - 3600000) ||
    rows.find((r) => r.first_connected_at || r.status === "completed" || Number(r.charged_cents) > 0) || null;
}
