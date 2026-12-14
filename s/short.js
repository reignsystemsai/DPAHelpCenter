const publicKey = "sb_publishable_TUIi5-8ISzGLtdFKxO-k6g_HCHz7nOk";
const status = document.querySelector("[role=status]");
const action = document.querySelector("#continue");
const kind = location.pathname.split("/")[2];
const code = location.hash.slice(1);
if (location.hash) history.replaceState(null, "", location.pathname);

async function continueToPrepHub() {
  action.disabled = true;
  try {
    if (!/^[A-Za-z0-9_-]{22}$/.test(code) || !["p","a"].includes(kind)) throw Error("Open the original link in your text.");
    const response = await fetch("https://fklchtsxahepzfzgcqdp.supabase.co/rest/v1/rpc/prephub_credit_sms_open", {
      method:"POST", cache:"no-store", credentials:"omit",
      headers:{"Content-Type":"application/json","apikey":publicKey},
      body:JSON.stringify({p_kind:kind,p_code:code}),
    });
    if (!response.ok) throw Error("Try opening your text again in a moment.");
    const result = await response.json();
    if (!result) throw Error("This link is no longer available.");
    const url = new URL(result);
    if (url.origin !== location.origin || url.pathname !== (kind === "a" ? "/application/" : "/prephub/open.html")) {
      throw Error("This link is unavailable.");
    }
    location.replace(url.href);
  } catch (error) {
    status.textContent = error.message;
    action.disabled = false;
  }
}
action.addEventListener("click", event => {
  if (event.isTrusted) continueToPrepHub();
});
