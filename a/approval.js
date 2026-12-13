const token = window.location.hash.slice(1);
const endpoint = "https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/doug-approval-worker";
const summary = document.getElementById("summary");
const effect = document.getElementById("effect");
const google = document.getElementById("google-approval-next");
const choices = document.getElementById("choices");
const status = document.getElementById("status");
const buttons = [...choices.querySelectorAll("button")];
const effects = {
  instagram_dm_cutover: "YES lets the waiting worker proceed with the Instagram DM cutover.",
  partner_referral_release: "YES lets the waiting worker release the partner referral.",
  release_business_feature: "YES lets the waiting worker proceed with the release described above.",
  publish_business_content: "YES lets the waiting worker publish the content described above.",
  approve_invoice_draft: "YES approves the invoice draft described above.",
  approval_link_test: "YES records your test tap. No business action will run.",
};

async function approval(action, decision) {
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=UTF-8" },
    body: JSON.stringify({ action, token, decision }),
    cache: "no-store",
    referrerPolicy: "no-referrer",
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("Approval unavailable");
  return (await response.json()).approval;
}

async function load() {
  try {
    const item = /^[A-Za-z0-9_-]{22}$/.test(token) ? await approval("tap_view") : null;
    if (!item) {
      status.textContent = "This link has expired or the request was already answered.";
      return;
    }
    summary.textContent = item.summary;
    effect.textContent = item.test ? effects.approval_link_test : effects[item.action] ?? "YES lets the waiting worker proceed with the action above.";
    status.textContent = "";
    choices.hidden = false;
  } catch {
    status.textContent = "The approval could not load. Refresh the page to try again.";
  }
}

for (const button of buttons) {
  button.addEventListener("click", async () => {
    for (const choice of buttons) choice.disabled = true;
    try {
      const result = await approval("tap_decide", button.dataset.decision);
      choices.hidden = true;
      google.hidden = !(result?.google_reconnect && result.decision === "YES");
      status.textContent = result ? result.decision + " recorded." : "This request is no longer open.";
      window.history.replaceState(null, "", window.location.pathname);
    } catch {
      status.textContent = "The decision could not be verified. You can try again.";
      for (const choice of buttons) choice.disabled = false;
    }
  });
}
load();
