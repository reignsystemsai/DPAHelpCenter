const input = document.querySelector("#key");
const status = document.querySelector("#status");

async function showStatus() {
  const { stallWatchKey, lastStatus } = await chrome.storage.local.get(["stallWatchKey", "lastStatus"]);
  status.textContent = stallWatchKey ? (lastStatus || "Key saved. Open or reload a ChatGPT or Claude tab.") : "Paste your extension access key.";
}

document.querySelector("form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const key = input.value.trim();
  if (!/^[A-Za-z0-9_-]{43,128}$/.test(key)) {
    status.textContent = "Enter a valid Stall Watch access key.";
    return;
  }
  await chrome.storage.local.remove("lastStatus");
  await chrome.storage.local.set({ stallWatchKey: key });
  input.value = "";
  await showStatus();
});

document.querySelector("#forget").addEventListener("click", async () => {
  input.value = "";
  await chrome.storage.local.remove(["stallWatchKey", "lastStatus", "outbox"]);
  await showStatus();
});
void showStatus();
