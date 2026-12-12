(() => {
  if (globalThis.top !== globalThis.self) return;
  let start = 0;
  let running = false;
  let timer;
  let nextPairCheck = 0;
  let lastBeat = 0;
  const seen = new Map();

  const scan = async () => {
    if (running || !document.querySelector("#pane-side")) return;
    running = true;
    try {
      if (Date.now() >= nextPairCheck) {
        nextPairCheck = Date.now() + 15000;
        const status = await chrome.runtime.sendMessage({ action: "status" });
        const updated = Date.parse(status?.start) || 0;
        if (updated !== start) { seen.clear(); start = updated; }
      }
      if (!start) return;
      const events = waLifestyleDOM.read(document, navigator.language || "en-US", start)
        .map((event) => ({ event, key: JSON.stringify([event.chat, event.at, event.text]) }))
        .filter(({ key }) => !seen.has(key)).slice(-20);
      if (!events.length && Date.now() - lastBeat < 4 * 60000) return;
      const result = await chrome.runtime.sendMessage({ action: "observe", events: events.map(({ event }) => event) });
      if (!result?.ok) return;
      lastBeat = Date.now();
      for (const { key } of events) seen.set(key, true);
      while (seen.size > 400) seen.delete(seen.keys().next().value);
    } catch { /* A closed tab or temporary network issue sends nothing. */ }
    finally { running = false; }
  };

  const schedule = () => { if (!timer) timer = setTimeout(() => { timer = null; scan(); }, 400); };
  new MutationObserver(schedule).observe(document.documentElement, {
    childList: true, characterData: true, subtree: true, attributes: true,
    attributeFilter: ["aria-pressed","aria-selected","data-state","data-id"],
  });
  setInterval(scan, 15000);
  schedule();
})();
