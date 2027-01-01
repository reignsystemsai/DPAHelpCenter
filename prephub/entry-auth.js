"use strict";

window.dpaPersonalEntry = (() => {
  const service = "https://fklchtsxahepzfzgcqdp.supabase.co";
  const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

  async function redeem(client, token, destination) {
    if (!uuid.test(token || "")) throw Error("Open the personal sign-in link from your message.");
    // Already signed in on this browser? Say so, and nothing about their sign-in changes.
    const have = (await client.auth.getSession().catch(() => null))?.data?.session?.access_token;
    const response = await fetch(service + "/functions/v1/prephub-entry", {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify(have ? {token, have} : {token}),
    });
    const entry = await response.json();
    if (!response.ok) throw Object.assign(Error(entry.error || "Could not open your account."), {resume: entry.resume || null, signin: entry.signin || null});
    if (!entry.lead_id || !["prephub", "application"].includes(entry.destination) ||
        (destination && entry.destination !== destination)) {
      throw Error("This sign-in link does not open this page. Use the link from your message.");
    }
    // Auth can issue a confirmation token for a new buyer or a login token for a returning buyer.
    const {data, error} = await client.auth.verifyOtp({token_hash: entry.otp, type: "email"});
    if (error || !data.session) throw Error("Could not open your account. Request a fresh link.");
    // Opening an application links the record on the server, so only PREPHUB waits for it here.
    const claimed = entry.destination === "application" ? {} : await client.rpc("claim_prephub_lead", {p_lead_id: entry.lead_id});
    if (claimed.error) throw Error("Your account was authenticated, but your record could not be opened.");
    try {
      localStorage.setItem("dpa_prephub_here", String(Date.now()));
      localStorage.removeItem("dpa_prephub_require_email");
      localStorage.removeItem("dpa_prephub_next_view");
      if (data.user?.email) localStorage.setItem("dpa_prephub_email", data.user.email);
      localStorage.setItem("dpa_prephub_lead_id", entry.lead_id);
    } catch {}
    return {session: data.session, leadId: entry.lead_id, destination: entry.destination};
  }

  function trackEmailTouch(touch) {
    if (!uuid.test(touch || "")) return;
    void fetch(service + "/functions/v1/prephub-email-activity?id=" + encodeURIComponent(touch), {
      method: "POST",
      keepalive: true,
    }).catch(() => {});
  }

  return {redeem, trackEmailTouch};
})();
