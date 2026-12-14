FROM node:22-bookworm-slim
RUN apt-get update \
    && apt-get install --no-install-recommends -y chromium fonts-inter \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY manager/prephub-webinar-schedule.mjs manager/
COPY scripts/render-prephub-live-cards.mjs scripts/prephub-live-card.html scripts/prephub-program-card.html scripts/
COPY webinar/prephub-live/doug.jpg webinar/prephub-live/
USER node
ENTRYPOINT ["node", "scripts/render-prephub-live-cards.mjs"]
CMD ["--publish"]
