FROM node:22-bookworm-slim
RUN apt-get update \
    && apt-get install --no-install-recommends -y chromium fonts-inter \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY manager/prephub-webinar-schedule.mjs manager/
COPY scripts/prephub-readiness-card.html scripts/render-prephub-live-cards.mjs scripts/render-prephub-readiness-card.mjs scripts/
COPY supabase/functions/instagram-dm-backbone/flow.mjs supabase/functions/instagram-dm-backbone/
USER node
CMD ["node", "scripts/render-prephub-readiness-card.mjs"]
