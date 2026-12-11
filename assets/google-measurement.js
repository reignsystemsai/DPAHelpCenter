(() => {
  if (parent === window) return;
  const ga = "G-JVLKW4EY56";
  const ads = "AW-16982694134";
  const conversion = ads + "/BVHJCPeeq8waEPax_aE_";
  const source = new URLSearchParams(location.search);
  const pages = new Set([
    "/", "/application/", "/credit/", "/dti/", "/dti/calculator/", "/employment/",
    "/employment/guide/", "/j/", "/prephub/", "/prephub/call-permission.html",
    "/prephub/open.html", "/prephub/video.html", "/privacy/", "/sms-terms/",
    "/taxes/", "/taxes/guide/", "/webinar/", "/webinar/live/", "/webinar/prephub-live/",
  ]);
  const page = source.get("page");
  if (!pages.has(page)) return;
  const privatePage = /^\/(application|prephub|credit|dti|employment|taxes)(\/|$)/.test(page);
  const personalized = !privatePage && source.get("gpc") !== "1";
  const pageUrl = new URL(page, location.origin);
  for (const key of ["gclid", "gbraid", "wbraid"]) {
    const value = source.get(key);
    if (/^[A-Za-z0-9_-]{16,200}$/.test(value || "")) pageUrl.searchParams.set(key, value);
  }

  window.dataLayer = window.dataLayer || [];
  function gtag() { window.dataLayer.push(arguments); }
  const regional = ["AT","BE","BG","CH","CY","CZ","DE","DK","EE","ES","FI","FR","GB","GR","HR","HU","IE","IS","IT","LI","LT","LU","LV","MT","NL","NO","PL","PT","RO","SE","SI","SK"];
  gtag("consent", "default", {ad_user_data: "denied", ad_personalization: personalized ? "granted" : "denied"});
  gtag("consent", "default", {region: regional, ad_storage: "denied", analytics_storage: "denied", ad_user_data: "denied", ad_personalization: "denied"});
  gtag("js", new Date());
  const config = {
    page_location: pageUrl.href,
    page_referrer: "",
    page_title: "DPA Help Center",
    send_page_view: false,
    allow_ad_personalization_signals: personalized,
    allow_enhanced_conversions: false,
  };
  gtag("config", ga, config);
  gtag("config", ads, config);
  gtag("event", "page_view", {send_to: ga});

  const tag = document.createElement("script");
  tag.async = true;
  tag.src = "https://www.googletagmanager.com/gtm.js?id=GTM-M82GDJLJ";
  document.head.append(tag);

  const funnelEvents = {
    "/": ["results_view"],
    "/application/": ["begin_application", "application_submitted"],
    "/prephub/": ["prephub_login"],
    "/prephub/open.html": ["prephub_login"],
    "/webinar/": ["webinar_play", "webinar_complete"],
    "/webinar/live/": ["webinar_play"],
  };
  window.addEventListener("message", ({origin, source: sender, data}) => {
    if (origin !== location.origin || sender !== parent || !data) return;
    if (data.name === "generate_lead" && page === "/") {
      const fields = {send_to: ga, allow_ad_personalization_signals: false};
      if (["FL", "GA"].includes(data.state)) fields.state = data.state;
      if (["0-50", "75", "100"].includes(data.scoreBand)) fields.score_band = data.scoreBand;
      gtag("event", "generate_lead", fields);
      gtag("event", "conversion", {
        send_to: conversion,
        allow_ad_personalization_signals: false,
        event_timeout: 750,
        event_callback: () => parent.postMessage({type: "dpa-measurement-sent", request: data.request}, location.origin),
      });
    } else if (funnelEvents[page]?.includes(data.name)) {
      gtag("event", data.name, {send_to: ga, allow_ad_personalization_signals: false});
    }
  });
  parent.postMessage("dpa-measurement-ready", location.origin);
})();
