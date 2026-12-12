(() => {
  const allowed = new Map(["Special 1","Special 2","Family","Neighbors","Business"].map((v) => [v.toLowerCase(), v]));
  const label = (value) => String(value ?? "").replace(/\s+/g, " ").trim();
  const listSelector = '#side button, #side [role="tab"], #side [role="button"][aria-pressed]';
  const listName = (node) => label(node?.getAttribute("aria-label") || node?.innerText || node?.textContent);
  const isSelected = (node) => node?.getAttribute("aria-selected") === "true" ||
    node?.getAttribute("aria-pressed") === "true" || node?.getAttribute("data-state") === "active";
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

  function selectedFilter(doc) {
    const selected = Array.from(doc.querySelectorAll(listSelector)).filter(isSelected);
    return selected.length === 1 ? listName(selected[0]) : null;
  }

  function filterButton(doc, name) {
    const buttons = Array.from(doc.querySelectorAll(listSelector)).filter((node) =>
      listName(node).toLowerCase() === name.toLowerCase() && !node.closest("#pane-side"));
    return buttons.length === 1 ? buttons[0] : null;
  }

  function conversationName(doc) {
    const title = doc.querySelector("#main header")?.querySelector(
      '[data-testid="conversation-info-header-chat-title"],span[dir="auto"][title]');
    return label(title?.getAttribute("title") || title?.textContent);
  }

  function rows(doc) {
    const sidebar = doc.querySelector("#pane-side");
    if (!sidebar) return [];
    const found = new Map();
    for (const row of sidebar.querySelectorAll(rowSelector)) {
      if (row.matches('[role="row"]') && row.querySelector('[data-testid="cell-frame-container"]')) continue;
      const title = row.querySelector('[data-testid="cell-frame-title"] [title], [data-testid="cell-frame-title"][title], span[dir="auto"][title]');
      const name = label(title?.getAttribute("title"));
      if (!name || name.length > 150) continue;
      if (found.has(name)) { found.set(name, null); continue; }
      const preview = row.querySelector('[data-testid="last-msg-status"] + span, [data-testid="last-msg-content"], [data-testid="cell-frame-secondary"]');
      const time = row.querySelector('[data-testid="cell-frame-time"], time, [datetime]');
      const unread = row.querySelector('[data-testid="icon-unread-count"], [aria-label*="unread" i], [aria-label*="no leído" i], [aria-label*="não lida" i]');
      const selected = row.closest('[aria-selected="true"],[data-selected="true"]');
      const knownGroup = /@g\.us/.test(row.getAttribute("data-id") || "") ||
        Boolean(row.querySelector('[data-icon="default-group"], [data-testid="default-group"], [data-icon="community"]'));
      const status = label((preview || row).innerText || (preview || row).textContent);
      const when = label(time?.getAttribute("datetime") || time?.getAttribute("title") || time?.textContent);
      const badge = label(unread?.getAttribute("aria-label") || unread?.textContent);
      found.set(name, { row, name, selected: Boolean(selected), knownGroup, when, badge, key: JSON.stringify([status,when,badge]) });
    }
    return [...found.values()].filter(Boolean);
  }

  function newActivity(item, previous, start, now = Date.now()) {
    if (item.knownGroup || item.key === previous || item.key === '["","",""]') return false;
    if (previous !== undefined || item.badge) return true;
    const match = /^(\d{1,2}):(\d{2})\s*([ap]\.?\s*m\.?)?$/i.exec(item.when);
    if (!match) {
      const date = /^\d{4}-\d{2}-\d{2}T/.test(item.when) ? Date.parse(item.when) : NaN;
      return Number.isFinite(date) && date >= start && date <= now;
    }
    const [, hour, minute, ampm] = match;
    const latest = new Date(now);
    latest.setHours(ampm ? Number(hour) % 12 + (ampm.toLowerCase().startsWith("p") ? 12 : 0) :
      Number(hour), Number(minute), 0, 0);
    return latest.getTime() >= start && latest.getTime() <= now;
  }

  function visibleChat(doc) {
    const group = activeList(doc);
    const name = conversationName(doc);
    const main = doc.querySelector("#main");
    if (!group || !name || !main) return null;
    const chats = rows(doc);
    const match = chats.find((row) => row.name === name && !row.knownGroup);
    if (!match || chats.some((row) => row.selected) && !match.selected) return null;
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

  const api = { timestamp, address, activeList, selectedFilter, filterButton, conversationName, rows, newActivity, visibleChat, read, groups: [...allowed.values()] };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else globalThis.waLifestyleDOM = api;
})();
