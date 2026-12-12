const status = document.querySelector("#status");
const signIn = document.querySelector("#sign-in");
const connect = document.querySelector("#connect");
const token = new URLSearchParams(location.hash.slice(1)).get("link");

async function init() {
  if (!token || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(token)) {
    status.textContent = "Open the connection link from your Instagram chat.";
    return;
  }
  const client = window.supabase.createClient(
    "https://fklchtsxahepzfzgcqdp.supabase.co",
    "sb_publishable_TUIi5-8ISzGLtdFKxO-k6g_HCHz7nOk",
    { auth: { storageKey: "dpa-prephub-auth-v2", detectSessionInUrl: false } },
  );
  const { data, error } = await client.auth.getUser();
  if (error || !data.user) {
    status.textContent = "Sign in with your assessment email. Then reopen the Instagram connection link in this browser.";
    signIn.hidden = false;
    return;
  }
  status.textContent = "Connect the Instagram chat that sent you this link to your signed-in PREPHUB account.";
  connect.hidden = false;
  connect.addEventListener("click", async () => {
    connect.disabled = true;
    const { data: linked, error: linkError } = await client.rpc("dot_confirm_prephub_link", { p_token: token });
    if (linkError || !linked) {
      status.textContent = "This link could not be confirmed. Check that you are signed in with your assessment email or ask Doug for help.";
      connect.disabled = false;
      return;
    }
    history.replaceState(null, "", location.pathname);
    connect.hidden = true;
    status.textContent = "Account connected. Return to Instagram and ask Dot to check your PREPHUB status.";
  });
}
init().catch(() => { status.textContent = "PREPHUB could not open the connection. Try again in a moment."; });
