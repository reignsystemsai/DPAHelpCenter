(() => {
  const allowed = new Map(["Special 1","Special 2","Family","Neighbors","Business"].map((v) => [v.toLowerCase(), v]));
  const label = (value) => String(value ?? "").replace(/\s+/g, " ").trim();
  const rowSelector = '[role="row"],[data-testid="cell-frame-container"]';

  function timestamp(value, locale) {
    const m = /^\[\s*(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([ap]\.?\s*m\.?)?\s*,\s*(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})\s*\]/i.exec(value ?? "");
    if (!m) return null;
    const [, h, minute, second, ampm, first, secondDate, fullYear] = m;
    const tokens = new Intl.DateTimeFormat(locale, { day: "numeric", month: "numeric", year: "numeric" })
      .formatToParts(new Date(2026, 2, 21));
    const dayFirst = tokens.find(({ type }) => type === "day" || type === "month")?.type === "day";
    const month = Number(dayFirst ? secondDate : first);
    const day = Number(dayFirst ? first : secondDate);
    const year = Number(fullYear) + (fullYear.length === 2 ? 2000 : 0);
    const hour = ampm ? Number(h) % 12 + (ampm.toLowerCase().startsWith("p") ? 12 : 0) : Number(h);
    const date = new Date(year, month - 1, day, hour, Number(minute), Number(second ?? 0));
    if (date.getDate() !== day || date.getMonth() + 1 !== month || date.getHours() !== hour ||
        date.getMinutes() !== Number(minute)) return null;
    return date.toISOString();
  }

  function address(value) {
    const match = /^(true|false)_([1-9][0-9]{5,24}@(c\.us|s\.whatsapp\.net|lid))_[^_]+/.exec(value ?? "");
    return match ? { chat: match[2], direction: match[1] === "true" ? "out" : "in" } : null;
  }

  function activeList(doc) {
    const candidates = doc.querySelectorAll('#side button[aria-pressed="true"], #side [role="tab"][aria-selected="true"], #side [role="button"][aria-pressed="true"], #side button[data-state="active"]');
    const groups = new Set(Array.from(candidates, (node) =>
      allowed.get(label(node.getAttribute("aria-label") || node.innerText || node.textContent).toLowerCase())).filter(Boolean));
    return groups.size === 1 ? [...groups][0] : null;
  }

  function visibleChat(doc) {
    const group = activeList(doc);
    if (!group) return null;
    const main = doc.querySelector("#main");
    const header = main?.querySelector("header");
    const title = header?.querySelector('[data-testid="conversation-info-header-chat-title"],span[dir="auto"][title]');
    const name = label(title?.getAttribute("title") || title?.textContent);
    const sidebar = doc.querySelector("#pane-side");
    if (!name || !sidebar || !main || name.length > 150) return null;
    const titles = Array.from(sidebar.querySelectorAll('[title]')).filter((item) =>
      item.getAttribute("title") === name && item.closest(rowSelector));
    const rows = new Set(titles.map((item) => item.closest(rowSelector)));
    if (rows.size !== 1) return null;
    const [row] = rows;
    const selected = sidebar.querySelectorAll('[role="row"][aria-selected="true"],[role="row"][data-selected="true"]');
    if (selected.length && !Array.from(selected).some((node) => row === node || node.contains(row))) return null;
    return { main, name, group };
  }

  function read(doc, locale, start) {
    const current = visibleChat(doc);
    if (!current) return [];
    const candidates = [];
    for (const node of current.main.querySelectorAll("[data-id]")) {
      const room = address(node.getAttribute("data-id"));
      if (!room) continue;
      if (node.closest(".message-in") && room.direction !== "in" || node.closest(".message-out") && room.direction !== "out") continue;
      const bodies = node.querySelectorAll("[data-pre-plain-text]");
      if (!bodies.length) continue;
      // The last native message text container is the current bubble, after a quote if present.
      const body = bodies[bodies.length - 1];
      const content = Array.from(body.querySelectorAll(".selectable-text")).filter((part) =>
        part.closest("[data-pre-plain-text]") === body && !part.querySelector(".selectable-text"));
      const text = content.map((part) => part.innerText ?? part.textContent).join("\n").trim();
      const at = timestamp(body.getAttribute("data-pre-plain-text"), locale);
      if (!at || Date.parse(at) < start || !text || text.length > 12000) continue;
      candidates.push({ ...room, group: current.group, name: current.name, at, text });
    }
    // A transitioning chat view or an unsupported mixed transcript fails closed.
    return new Set(candidates.map(({ chat }) => chat)).size > 1 ? [] : candidates;
  }

  const api = { timestamp, address, activeList, read };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else globalThis.waLifestyleDOM = api;
})();
