const status = document.querySelector("#status");
const form = document.querySelector("form");
const code = document.querySelector("#code");
chrome.runtime.sendMessage({ action: "status" }).then((data) => {
  status.textContent = !data?.start ? "Chrome is awaiting pairing." :
    data.last ? "Last seen " + new Date(data.last).toLocaleTimeString() + "." : "Paired. Open WhatsApp Web to start.";
}).catch(() => { status.textContent = "Reader status is unavailable."; });
form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = form.querySelector("button");
  button.disabled = true;
  try {
    const result = await chrome.runtime.sendMessage({ action: "pair", code: code.value.trim() });
    status.textContent = result?.ok ? "Paired. Open or refresh WhatsApp Web." : "Pairing failed. Generate a fresh code in Messages.";
    if (result?.ok) code.value = "";
  } catch {
    status.textContent = "Unable to pair. Try again when online.";
  } finally { button.disabled = false; }
});
