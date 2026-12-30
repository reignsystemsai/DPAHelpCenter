const endpoint = "https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/prephub-journey-link";
const labels = {workshop:"Get my assistance", application:"Start my application", reel:"Watch the reel"};
const state = location.hash.match(/^#([A-Za-z0-9_-]{22})(?:[.](workshop|application|reel))?$/);
const status = document.querySelector("#journey-status");
const container = document.querySelector("#journey-actions");
if (location.hash) history.replaceState(null, "", location.pathname);

async function request(values) {
  const response = await fetch(endpoint, {
    method: "POST", cache: "no-store", credentials: "omit",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify({token: state[1], ...values})
  });
  if (!response.ok) throw Error(response.status === 404 ? "This link has expired." : "Please try again in a moment.");
  return response.json();
}

async function load() {
  if (!state) throw Error("Open the original link in your message.");
  let resolved = await request({operation:"resolve"});
  if (!Array.isArray(resolved.actions) || !resolved.actions.length ||
    resolved.actions.length > 3 || resolved.actions.some(action => !Object.hasOwn(labels, action))) {
    throw Error("This link has no available actions.");
  }
  const requested = state[2];
  const ordered = requested && resolved.actions.includes(requested)
    ? [requested, ...resolved.actions.filter(action => action !== requested)] : resolved.actions;
  status.textContent = ordered.length > 1 ? "Choose where to go next." : "";
  for (const action of ordered) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = labels[action];
    button.addEventListener("click", async event => {
      if (!event.isTrusted || navigator.userActivation?.isActive === false || button.disabled) return;
      button.disabled = true;
      let tab = null;
      try {
        if (ordered.length > 1) {
          tab = window.open("about:blank", "_blank");
          if (tab) tab.opener = null;
        }
        const {url} = await request({operation:"click", action, challenge:resolved.challenge});
        const destination = new URL(url);
        const approved = action === "reel"
          ? destination.href === "https://www.instagram.com/reel/Dgb3AwNxzg7/"
          : destination.origin === "https://www.dpahelpcenter.com";
        if (!approved) throw Error("This action is unavailable.");
        if (tab) tab.location.replace(destination.href);
        else location.assign(destination.href);
      } catch(error) {
        tab?.close();
        status.textContent = error.message || "Please try again in a moment.";
        if (error.message === "This link has expired.") {
          try {
            const refreshed = await request({operation:"resolve"});
            if (refreshed.actions?.includes(action)) {
              resolved = refreshed;
              status.textContent = "Ready. Choose your next step again.";
            }
          } catch { /* Keep the expired-link message. */ }
        }
      } finally {
        button.disabled = false;
      }
    });
    container.append(button);
  }
  // One place to go, and it's the application: open it without another tap.
  if (ordered.length === 1 && ordered[0] === "application") {
    status.textContent = "Opening your application…";
    if (document.visibilityState !== "visible") await new Promise(done => document.addEventListener("visibilitychange", function seen() {
      if (document.visibilityState !== "visible") return;
      document.removeEventListener("visibilitychange", seen); done();
    }));
    const {url} = await request({operation:"click", action:"application", challenge:resolved.challenge});
    const destination = new URL(url);
    if (destination.origin !== "https://www.dpahelpcenter.com") throw Error("This action is unavailable.");
    location.replace(destination.href);
  }
}

load().catch(error => { status.textContent = error.message || "This link is unavailable."; });
