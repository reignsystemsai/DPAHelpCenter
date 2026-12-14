#!/bin/sh
set -eu
preview=staging/facelift
mkdir -p "$preview/manager" "$preview/booking"
cp manager/premium-panels.css manager/doug-booking.js manager/nancy-nurture.js manager/prephub-eod.js "$preview/manager/"
cp booking/booking.css booking/booking.js "$preview/booking/"
cp supabase/functions/doug-live-booking/confirmation.mjs "$preview/confirmation.mjs"
sed '/<script defer src="\/booking\/booking.js/i\  <script defer src="/booking-fixture.js"></script>' booking/index.html > "$preview/booking/index.html"
