// Runs in a hidden page of its own, so Google never sees the form, a name, a phone number or an email.
(() => {
  if (parent === window) return;
  const ads = "AW-16982694134", conversion = ads + "/BVHJCPeeq8waEPax_aE_";
  const query = new URLSearchParams(location.search), page = new URL("/", location.origin);
  for (const key of ["gclid", "gbraid", "wbraid"]) {
    const value = query.get(key);
    if (/^[A-Za-z0-9_-]{16,200}$/.test(value || "")) page.searchParams.set(key, value);
  }
  window.dataLayer = window.dataLayer || [];
  function gtag() { window.dataLayer.push(arguments); }
  const regional = ["AT","BE","BG","CH","CY","CZ","DE","DK","EE","ES","FI","FR","GB","GR","HR","HU","IE","IS","IT","LI","LT","LU","LV","MT","NL","NO","PL","PT","RO","SE","SI","SK"];
  gtag("consent", "default", {ad_user_data: "denied", ad_personalization: "denied"});
  gtag("consent", "default", {region: regional, ad_storage: "denied", analytics_storage: "denied", ad_user_data: "denied", ad_personalization: "denied"});
  gtag("js", new Date());
  gtag("config", ads, {page_location: page.href, page_referrer: "", page_title: "FT Homebuyers", allow_ad_personalization_signals: false, allow_enhanced_conversions: false});
  const tag = document.createElement("script");
  tag.async = true;
  tag.src = "https://www.googletagmanager.com/gtag/js?id=" + ads;
  document.head.append(tag);
  window.addEventListener("message", ({origin, source, data}) => {
    if (origin !== location.origin || source !== parent || data !== "ft-lead") return;
    gtag("event", "conversion", {send_to: conversion, allow_ad_personalization_signals: false});
  });
  parent.postMessage("ft-measurement-ready", location.origin);
})();
