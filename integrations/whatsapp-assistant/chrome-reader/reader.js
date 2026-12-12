(() => {
  if (globalThis.top !== globalThis.self) return;
  const dom = waLifestyleDOM;
  const seen = new Map();
  const activity = new Map();
  let start = 0;
  let running = false;
  let timer;
  let nextPairCheck = 0;
  let lastBeat = 0;
  let nextSweep = 0;
  let lastInteraction = 0;
  let listIndex = 0;
  let changed = false;

  const wait = (duration) => new Promise((resolve) => setTimeout(resolve, duration));

  function canNavigate() {
    const active = document.activeElement;
    const editor = active?.isContentEditable || active?.matches("input,textarea,[role=textbox]");
    const unsent = [...document.querySelectorAll('#main footer [contenteditable="true"]')]
      .some((node) => (node.innerText ?? node.textContent).trim());
    return !editor && !unsent && Date.now() - lastInteraction > 4000;
  }

  for (const type of ["keydown", "beforeinput", "compositionstart", "pointerdown", "wheel"]) {
    document.addEventListener(type, (event) => {
      if (event.isTrusted) lastInteraction = Date.now();
    }, { capture: true, passive: true });
  }

  async function began(predicate, currentInteraction) {
    for (let attempt = 0; attempt < 16; attempt++) {
      if (currentInteraction !== lastInteraction || !canNavigate()) return false;
      if (predicate()) return true;
      await wait(140);
    }
    return false;
  }

  async function publish(events) {
    const items = events
      .map((event) => ({ event, key: JSON.stringify([event.chat, event.at, event.text]) }))
      .filter(({ key }) => !seen.has(key));
    if (!items.length && Date.now() - lastBeat < 4 * 60000) return true;
    for (let index = 0; index < items.length || index === 0; index += 20) {
      const batch = items.slice(index, index + 20);
      const result = await chrome.runtime.sendMessage({ action: "observe", events: batch.map(({ event }) => event) });
      if (!result?.ok) return false;
      lastBeat = Date.now();
      for (const { key } of batch) seen.set(key, true);
      while (seen.size > 400) seen.delete(seen.keys().next().value);
    }
    return true;
  }

  const readHere = () => dom.read(document, navigator.language || "en-US", start);

  function open(row) {
    // Dispatch only native navigation. No composer focus, keyboard events or message writes.
    (row.querySelector('[role="gridcell"]') || row).click();
  }

  async function selectFilter(name, interaction) {
    if (dom.selectedFilter(document) === name) return true;
    const button = dom.filterButton(document, name);
    if (!button || !canNavigate()) return false;
    button.click();
    return await began(() => dom.selectedFilter(document) === name, interaction);
  }

  async function sweep() {
    const originalFilter = dom.selectedFilter(document);
    const originalChat = dom.conversationName(document);
    const nav = dom.rows(document);
    // Only leave a chat when it has an unambiguous, reachable restoration target.
    if (!originalFilter || !dom.filterButton(document, originalFilter) ||
        (document.querySelector("#main") && !nav.some((item) => item.name === originalChat))) return [];
    const interaction = lastInteraction;
    const group = dom.groups[listIndex++ % dom.groups.length];
    let visited = false;
    const captured = [];
    try {
      if (!await selectFilter(group, interaction)) return [];
      await wait(350);
      if (!canNavigate() || interaction !== lastInteraction) return [];
      const pending = dom.rows(document).filter((item) => {
        const key = JSON.stringify([group, item.name]);
        const previous = activity.get(key);
        if (dom.newActivity(item, previous, start)) return true;
        if (previous === undefined && !item.knownGroup) activity.set(key, item.key);
        return false;
      });
      for (const candidate of pending.slice(0, 5)) {
        if (!canNavigate() || interaction !== lastInteraction) break;
        const { name } = candidate;
        const live = dom.rows(document).find((item) => item.name === name && !item.knownGroup);
        if (!live) continue;
        if (dom.conversationName(document) !== name) {
          visited = true;
          open(live.row);
        }
        if (!await began(() => dom.visibleChat(document)?.name === name, interaction)) continue;
        await wait(300);
        if (interaction !== lastInteraction || !canNavigate()) break;
        const here = dom.visibleChat(document);
        if (here?.name !== name || here.group !== group) continue;
        const events = readHere();
        const settled = dom.rows(document).find((item) => item.name === name);
        const key = JSON.stringify([group, name]);
        captured.push({ key, preview: settled?.key || live.key, events });
      }
    } finally {
      if (interaction === lastInteraction && canNavigate() && await selectFilter(originalFilter, interaction)) {
        if (visited && originalChat && dom.conversationName(document) !== originalChat) {
          if (await began(() => dom.rows(document).some((item) => item.name === originalChat), interaction)) {
            const previous = dom.rows(document).find((item) => item.name === originalChat);
            if (previous && interaction === lastInteraction && canNavigate()) open(previous.row);
          }
        } else if (visited && !originalChat) {
          const close = document.querySelector('#main header [data-testid="close-chat"]');
          if (close && canNavigate()) close.click();
        }
      }
    }
    return captured;
  }

  const scan = async () => {
    if (running || !document.querySelector("#pane-side")) return;
    running = true;
    try {
      if (Date.now() >= nextPairCheck) {
        nextPairCheck = Date.now() + 15000;
        const status = await chrome.runtime.sendMessage({ action: "status" });
        const updated = Date.parse(status?.start) || 0;
        if (updated !== start) { seen.clear(); activity.clear(); start = updated; }
      }
      if (!start) return;
      let captured = [];
      // Restore the owner view before contacting Supabase.
      if (canNavigate() && Date.now() >= nextSweep) {
        nextSweep = Date.now() + (changed ? 7000 : 16000);
        changed = false;
        captured = await sweep();
      }
      if (await publish([...captured.flatMap(({ events }) => events), ...readHere()])) {
        for (const { key, preview } of captured) { activity.delete(key); activity.set(key, preview); }
        while (activity.size > 600) activity.delete(activity.keys().next().value);
      }
    } catch { /* A closed tab, changed view or temporary network issue sends nothing. */ }
    finally { running = false; }
  };

  const schedule = () => { if (!timer) timer = setTimeout(() => { timer = null; scan(); }, 500); };
  new MutationObserver((records) => {
    if (!running && records.some(({ target }) => (target.parentElement || target).closest?.("#pane-side"))) changed = true;
    schedule();
  }).observe(document.documentElement, {
    childList: true, characterData: true, subtree: true, attributes: true,
    attributeFilter: ["aria-pressed", "aria-selected", "aria-label", "data-state", "data-id"],
  });
  setInterval(scan, 8000);
  schedule();
})();
