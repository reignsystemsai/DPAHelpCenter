const openButton = document.createElement("button");
openButton.type = "button";
openButton.className = "secondary";
openButton.textContent = "Owner Reminders";
document.querySelector("#prephubTextsInbox").append(" ", openButton);
const dialog = document.createElement("dialog");
dialog.className = "call-history";
dialog.innerHTML = `
  <header><h2>Owner Reminders</h2><form method="dialog"><button>Close</button></form></header>
  <form data-add-reminder>
    <label>Task <input name="task" maxlength="120" required></label>
    <label>Due date and time (Eastern) <input type="datetime-local" name="due" required></label>
    <button>Add reminder</button>
  </form>
  <p>Texts go to Doug's phone. One reminder waits for a reply at a time.</p>
  <p role="status"></p>
  <h3>Reminders</h3><ul data-reminders></ul>
  <h3>Recent texts and replies</h3><ol data-reminder-log></ol>`;
document.body.append(dialog);

const form = dialog.querySelector("[data-add-reminder]");
const status = dialog.querySelector("[role=status]");
const reminders = dialog.querySelector("[data-reminders]");
const log = dialog.querySelector("[data-reminder-log]");
const eastern = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium", timeStyle: "short", timeZone: "America/New_York",
});
let timer;

async function rpc(name, args = {}) {
  const { data, error } = await supabaseClient.rpc(name, args);
  if (error) throw new Error(error.message);
  return data;
}

function renderList(list, rows) {
  list.replaceChildren(...rows);
  if (!rows.length) {
    const empty = document.createElement("li");
    empty.textContent = "None yet.";
    list.append(empty);
  }
}

async function refresh() {
  const data = await rpc("owner_sms_manager_list");
  renderList(reminders, data.reminders.map(reminder => {
    const item = document.createElement("li");
    item.textContent = `${reminder.task} · Due ${eastern.format(new Date(reminder.due_at))} ET · ${reminder.status}`;
    if (reminder.status === "Open") {
      if (reminder.awaiting_reply) item.textContent += " · Awaiting reply";
      const cancel = document.createElement("button");
      cancel.type = "button";
      cancel.className = "secondary";
      cancel.textContent = "Cancel";
      cancel.setAttribute("aria-label", `Cancel reminder for ${reminder.task}`);
      cancel.onclick = async () => {
        cancel.disabled = true;
        try {
          await rpc("owner_sms_manager_cancel", { p_id: reminder.id });
          status.textContent = "Reminder canceled.";
          await refresh();
        } catch (error) {
          status.textContent = error.message;
          cancel.disabled = false;
        }
      };
      item.append(" ", cancel);
    }
    return item;
  }));
  renderList(log, data.log.map(entry => {
    const item = document.createElement("li");
    const type = entry.kind === "send" ? "Text" : "Reply";
    const context = entry.kind === "reply" && entry.task ? ` on ${entry.task}` : "";
    item.textContent = `${eastern.format(new Date(entry.at))} ET · ${type}${context} · ${entry.status.replaceAll("_", " ")} · ${entry.body}`;
    return item;
  }));
}

function showLoadError(error) {
  status.textContent = error.message;
}

openButton.onclick = () => {
  status.textContent = "";
  dialog.showModal();
  void refresh().catch(showLoadError);
  timer = setInterval(() => void refresh().catch(showLoadError), 15000);
};
dialog.onclose = () => clearInterval(timer);
form.onsubmit = async event => {
  event.preventDefault();
  const values = new FormData(form);
  const button = form.querySelector("button");
  button.disabled = true;
  try {
    await rpc("owner_sms_manager_add", { p_task: values.get("task"), p_due: values.get("due") });
    form.reset();
    status.textContent = "Reminder added.";
    await refresh();
  } catch (error) {
    showLoadError(error);
  } finally {
    button.disabled = false;
  }
};
