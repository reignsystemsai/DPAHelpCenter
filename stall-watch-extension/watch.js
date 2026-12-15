(() => {
  const site = location.hostname === "claude.ai" ? "Claude" : "ChatGPT";
  const labels = {
    draft: "Unsent draft", stuck: "Response still working",
    approval: "Approval waiting", question: "Question waiting", error: "Chat error",
  };
  const thresholds = { draft: 60, stuck: 600, approval: 180, question: 180, error: 0 };
  const states = new Map();
  let thread = location.origin + location.pathname;
  let draftChangedAt = 0;
  let scanInProgress = false;
  let lastInteraction = 0;

  const visible = (el) => el && el.getClientRects().length > 0 &&
    getComputedStyle(el).visibility === "visible" && !el.closest("[hidden],[inert],[aria-hidden=true]");
  const shown = (selector, parent = document) => [...parent.querySelectorAll(selector)].filter(visible);
  const label = (element) => (element.getAttribute("aria-label") || element.textContent || "").trim();
  const composer = () => shown(
    "#prompt-textarea, textarea, [contenteditable=true][role=textbox], [contenteditable=true].ProseMirror"
  ).filter((el) => el.matches("#prompt-textarea") || !!el.closest("main, form"))
    .filter((el) => !el.closest("[role=dialog]")).at(-1);
  const hasDraft = (el) => !!el && !!(el.value ?? el.textContent ?? "").replace(/[\u200B-\u200D\uFEFF]/g, "").trim();

  document.addEventListener("input", (event) => {
    const editor = composer();
    if (editor?.contains(event.target)) draftChangedAt = Date.now();
  }, true);
  document.addEventListener("click", (event) => {
    if (event.target.closest?.("main button, main [role=button], [role=dialog] button")) {
      lastInteraction = Date.now();
    }
  }, true);

  function signals() {
    const editor = composer();
    const main = document.querySelector("main") || document.body;
    const buttons = shown("button, [role=button]", main);
    const working = buttons.some((el) => el.matches("[data-testid=stop-button],[data-testid=stop-generating-button]") ||
      /^stop (?:generating|response|streaming)$/i.test(label(el)));
    const approval = [...buttons, ...shown("[role=dialog] button")].some((el) =>
      !el.disabled && el.getAttribute("aria-disabled") !== "true" &&
      /^(?:approve(?: once| request| changes)?|allow (?:once|this time|always|for this session)|always allow|run command|confirm (?:action|command))$/i.test(label(el)));
    const turns = shown(
      '[data-message-author-role], [data-testid=user-message], [data-testid=assistant-message], .font-claude-response',
      main
    );
    const latest = turns.at(-1);
    const userTurn = latest?.matches("[data-message-author-role=user], [data-testid=user-message]");
    const question = !!latest && !userTurn && !working && !approval && !hasDraft(editor) &&
      /\?\s*$/.test(latest.innerText || "");
    const error = shown("[role=alert], [data-testid=error-message], [data-testid=conversation-error]", main).some((el) =>
      /something went wrong|error|failed|retry|try again|unable/i.test(label(el)));
    return { draft: hasDraft(editor), stuck: working, approval, question, error };
  }

  async function emit(type, state, event, now, escalate = false) {
    const result = await chrome.runtime.sendMessage({
      kind: "stall-event",
      payload: {
        event, site, type, label: labels[type],
        title: (document.title.trim() || site).slice(0, 160),
        detail: labels[type] + " in Chrome",
        url: thread, at: new Date(now).toISOString(),
        escalate, minutes: Math.max(0, (now - state.since) / 60000),
      },
    });
    return result?.queued === true;
  }

  async function scan() {
    if (scanInProgress) return;
    scanInProgress = true;
    try {
      const now = Date.now();
      const current = location.origin + location.pathname;
      const moved = current !== thread;
      const active = moved ? {} : signals();
      for (const [type, threshold] of Object.entries(thresholds)) {
        let state = states.get(type);
        if (!active[type]) {
          if (!state?.opened || await emit(type, state, "stall_cleared", now)) states.delete(type);
          continue;
        }
        if (!state) {
          state = { since: now, opened: false, escalated: false };
          states.set(type, state);
        }
        if (!state.opened) {
          if (type === "draft") state.since = Math.max(state.since, draftChangedAt);
          if (type === "approval" || type === "question") state.since = Math.max(state.since, lastInteraction);
          if (now - state.since >= threshold * 1000) state.opened = await emit(type, state, "stall_open", now);
        } else if (now - state.since >= 600000 && !state.escalated) {
          state.escalated = await emit(type, state, "stall_open", now, true);
        }
      }
      if (moved && states.size === 0) thread = current;
    } catch {
      // Recheck while the tab and extension are active.
    } finally {
      scanInProgress = false;
    }
  }

  setInterval(scan, 1000);
  document.addEventListener("visibilitychange", scan);
  scan();
})();
