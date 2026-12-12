(() => {
  const section = document.querySelector("[data-doug-approvals]");
  if (!section) return;
  const status = section.querySelector("[data-doug-approval-status]");
  const rows = section.querySelector("[data-doug-approval-rows]");
  const refresh = section.querySelector("[data-doug-approval-refresh]");
  const dateTime = new Intl.DateTimeFormat("en-US", {
    dateStyle: "short", timeStyle: "short", timeZone: "America/New_York",
  });
  let generation = 0;

  function rowFor(record) {
    const row = document.createElement("tr");
    const action = row.insertCell();
    action.textContent = record.summary;
    const worker = row.insertCell();
    worker.textContent = record.worker;
    const state = row.insertCell();
    if (record.decision === "PENDING") {
      const labels = [record.reminder_due ? "Reminder due" : "Pending"];
      if (record.urgency === "critical") labels.push("Critical", record.code);
      labels.push("expires " + dateTime.format(new Date(record.expires_at)));
      state.textContent = labels.join(" · ");
    } else {
      state.textContent = [record.decision, record.decision_source,
        record.decided_at ? dateTime.format(new Date(record.decided_at)) : null,
      ].filter(Boolean).join(" · ");
    }
    const controls = row.insertCell();
    if (record.decision === "PENDING") {
      for (const decision of ["YES", "NO"]) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = decision === "YES" ? "primary" : "secondary";
        button.textContent = decision;
        button.setAttribute("aria-label", decision + ": " + record.summary);
        button.addEventListener("click", async () => {
          for (const control of controls.children) control.disabled = true;
          const result = await supabaseClient.rpc("doug_approvals_decide", {
            p_id: record.id, p_decision: decision,
          });
          if (result.error) {
            status.textContent = "The decision could not be saved. Try again.";
            for (const control of controls.children) control.disabled = false;
            return;
          }
          await load(result.data?.decision ? "Decision recorded: " + result.data.decision : "");
        });
        controls.append(button);
      }
    }
    return row;
  }

  async function load(message = "") {
    const request = ++generation;
    refresh.disabled = true;
    const result = await supabaseClient.rpc("doug_approvals_list");
    if (request !== generation) return;
    refresh.disabled = false;
    if (result.error) {
      if (result.error.code === "42501" || result.error.code === "PGRST202") {
        section.hidden = true;
        rows.replaceChildren();
        return;
      }
      status.textContent = "Could not load approvals. Try again.";
      return;
    }
    section.hidden = false;
    const items = result.data ?? [];
    rows.replaceChildren(...items.map(rowFor));
    status.textContent = message || (items.length ? "" : "No approvals yet.");
  }

  refresh.addEventListener("click", () => load());
  window.addEventListener("prephub-manager-authenticated", () => load());
  if (managerSession) load();
})();
