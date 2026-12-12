(() => {
  const panel = document.querySelector("#whatsapp-messages");
  if (!panel) return;
  const list = panel.querySelector("#whatsapp-messages-list");
  const unknown = panel.querySelector("#whatsapp-messages-unknown");
  const status = panel.querySelector("#whatsapp-messages-status");
  const groupOptions = ["Partner", "Family", "Neighbors", "Business", "Notifications", "Miscellaneous",
    "Friends", "Cartagena Amigos", "Someone New", "Networking", "Services"];
  let running = false;
  let snapshot = "";
  let activeEdit = null;
  let timer;

  function element(tag, label, className) {
    const node = document.createElement(tag);
    if (label) node.textContent = label;
    if (className) node.className = className;
    return node;
  }

  async function request(data) {
    const result = await fetch("/api/whatsapp-messages", {
      cache: "no-store", credentials: "same-origin",
      ...(data ? { method: "POST", keepalive: data.action === "open",
        headers: { "content-type": "application/json" }, body: JSON.stringify(data) } : {}),
    });
    const payload = await result.json();
    if (!result.ok) throw Error(result.status === 409 ? "Draft changed. Refresh Messages and try again." : "Messages are temporarily unavailable.");
    return payload;
  }

  function age(value) {
    const minutes = Math.max(0, Math.floor((Date.now() - Date.parse(value)) / 60000));
    if (minutes < 1) return "Just now";
    if (minutes < 60) return minutes + " min ago";
    if (minutes < 1440) return Math.floor(minutes / 60) + " hr ago";
    return new Intl.DateTimeFormat("en-US", { dateStyle: "medium" }).format(new Date(value));
  }

  function control(label, action) {
    const button = element("button", label, "button outline");
    button.type = "button";
    button.addEventListener("click", action);
    return button;
  }

  function contactRow(person) {
    const row = element("div", undefined, "wa-message");
    const label = element("label", "Group for " + person.name);
    const select = element("select");
    select.append(new Option("Choose a group", ""), ...groupOptions.map((group) => new Option(group, group)));
    label.append(select);
    const save = control("Save group", async () => {
      if (!select.value) return;
      save.disabled = true;
      try {
        await request({ action: "classify", id: person.id, group: select.value });
        await load(true);
      } catch (error) { status.textContent = error.message; }
      finally { save.disabled = false; }
    });
    row.append(label, save);
    return row;
  }

  function draftRow(draft) {
    const person = draft.wa_contacts;
    const row = element("article", undefined, "wa-message");
    const meta = element("small", person.list_group + " · " + age(draft.wa_messages.sent_at));
    row.append(element("h4", person.name), meta, element("p", draft.wa_messages.text, "wa-incoming"));
    if (!draft.draft_text) {
      row.append(element("p", "Preparing draft…"));
      return row;
    }
    const preview = element("blockquote", draft.draft_text);
    const edit = element("textarea");
    edit.hidden = true;
    edit.value = draft.draft_text;
    edit.maxLength = 1200;
    edit.setAttribute("aria-label", "Edit reply to " + person.name);
    const actions = element("div", undefined, "wa-actions");
    const redoArea = element("div", undefined, "wa-actions");
    redoArea.hidden = true;
    const note = element("input");
    note.placeholder = "How should the draft change?";
    note.setAttribute("aria-label", "Redo instructions");
    note.maxLength = 250;
    const send = element("a", "Send", "button primary");
    send.target = "_blank";
    send.rel = "noopener noreferrer";
    const updateLink = () => {
      const text = (edit.hidden ? draft.draft_text : edit.value).trim();
      if (/^[1-9][0-9]{7,14}$/.test(person.phone || "") && text) {
        send.href = "https://wa.me/" + person.phone + "?text=" + encodeURIComponent(text);
      } else send.removeAttribute("href");
    };
    updateLink();
    edit.addEventListener("input", updateLink);
    send.addEventListener("click", (event) => {
      if (!send.hasAttribute("href")) { event.preventDefault(); return; }
      const data = { action: "open", id: draft.id, revision: draft.revision };
      if (!edit.hidden) data.text = edit.value.trim();
      request(data).then(() => {
        activeEdit = null;
        return load(true);
      }).catch((error) => { status.textContent = error.message; });
    });
    const redo = async (instruction) => {
      actions.querySelectorAll("button").forEach((button) => { button.disabled = true; });
      try {
        await request({ action: "redo", id: draft.id, revision: draft.revision, note: instruction });
        activeEdit = null;
        await load(true);
      } catch (error) { status.textContent = error.message; }
      finally { actions.querySelectorAll("button").forEach((button) => { button.disabled = false; }); }
    };
    actions.append(send, control("Redo", () => {
      redoArea.hidden = !redoArea.hidden;
      activeEdit = redoArea.hidden && edit.hidden ? null : draft.id;
      if (activeEdit) note.focus();
    }), control("Edit", () => {
      edit.hidden = !edit.hidden;
      preview.hidden = !edit.hidden;
      activeEdit = edit.hidden && redoArea.hidden ? null : draft.id;
      if (!edit.hidden) edit.focus();
      updateLink();
    }));
    for (const [label, value] of [["Warmer", "warmer"], ["Shorter", "shorter"], ["Talk tonight", "say let’s talk tonight"]]) {
      redoArea.append(control(label, () => redo(value)));
    }
    redoArea.append(note, control("Redo draft", () => redo(note.value)));
    const reason = draft.flags.length ? draft.why + " · " + draft.flags.join(", ") : draft.why;
    row.append(preview, edit, element("small", reason), actions, redoArea,
      element("small", "Send opens WhatsApp. Tap Send there to deliver."));
    return row;
  }

  async function load(force = false) {
    if (running || !panel.open || (activeEdit && !force) || document.hidden) return;
    running = true;
    try {
      const data = await request();
      status.textContent = data.state?.status === "disconnected" ? "WhatsApp connection dropped." :
        data.state?.status !== "connected" ? "WhatsApp is awaiting connection." :
        data.drafts.length ? "" : "No new WhatsApp drafts.";
      const next = JSON.stringify([data.drafts, data.unknown]);
      if (snapshot !== next || force) {
        list.replaceChildren(...data.drafts.map(draftRow));
        unknown.replaceChildren(...data.unknown.map(contactRow));
        snapshot = next;
      }
    } catch (error) { status.textContent = error.message; }
    finally { running = false; }
  }

  panel.querySelector("#whatsapp-messages-refresh").addEventListener("click", () => load(true));
  panel.addEventListener("toggle", () => {
    clearInterval(timer);
    if (panel.open) { load(true); timer = setInterval(load, 15000); }
  });
})();
