#!/bin/sh
set -eu
preview=staging/facelift
mkdir -p "$preview/manager" "$preview/booking"
cp manager/premium-panels.css manager/doug-booking.js manager/nancy-nurture.js manager/prephub-eod.js "$preview/manager/"
cp booking/booking.css booking/booking.js "$preview/booking/"
cp supabase/functions/doug-live-booking/confirmation.mjs "$preview/confirmation.mjs"
sed '/<script defer src="\/booking\/booking.js/i\  <script defer src="/booking-fixture.js"></script>' booking/index.html > "$preview/booking/index.html"
mkdir -p "$preview/current/booking"
current_booking=2948503ac190859c82e28634f6541a043ee0fb77
for file in booking.js booking.css; do
  git show "$current_booking:booking/$file" > "$preview/current/booking/$file"
done
git show "$current_booking:booking/index.html" |
  sed -e 's|/booking/booking|/current/booking/booking|g' \
      -e '/<script defer src="\/current\/booking\/booking.js/i\  <script defer src="/booking-fixture.js"></script>' \
  > "$preview/current/booking/index.html"
