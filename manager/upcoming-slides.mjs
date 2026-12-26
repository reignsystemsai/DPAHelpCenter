// Webinar section: the presentation saved for each upcoming monthly live (last Tuesday). The Live Room opens the one for its own date.
const PRACTICE = "a11ce000-0000-4000-8000-000000000001", BUCKET = "webinar-slides", NAME = "PREPHUB Live";
export function upcomingLives(count = 4, now = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "numeric", day: "numeric" }).formatToParts(now).map(x => [x.type, +x.value]));
  const today = Date.UTC(p.year, p.month - 1, p.day), out = [];
  for (let i = 0; out.length < count; i++) {
    const d = new Date(Date.UTC(p.year, p.month + i, 0));
    d.setUTCDate(d.getUTCDate() - (d.getUTCDay() + 5) % 7);
    if (d.getTime() >= today) out.push(d.toISOString().slice(0, 10));
  }
  return out;
}
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const store = () => (typeof supabaseClient !== "undefined" ? supabaseClient : window.supabaseClient).storage.from(BUCKET);

async function row(day) {
  const title = new Date(day + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
  const note = el("span", { className: "up-note", textContent: "Checking…" });
  note.setAttribute("role", "status");
  const view = el("a", { className: "secondary up-btn", textContent: "Practice", target: "_blank", rel: "noopener", hidden: true, href: `/manager/live-room/?id=${PRACTICE}&day=${day}` });
  view.setAttribute("aria-label", "Practice " + title);
  const file = el("input", { type: "file", accept: "application/pdf", hidden: true });
  const words = el("span", { textContent: "Upload PDF" });
  const pick = el("button", { type: "button", className: "secondary up-btn", onclick: () => file.click() }, words);
  const box = el("li", { className: "up-row" }, el("div", {}, el("strong", { textContent: title }), note), el("div", { className: "up-acts" }, view, pick, file));
  async function load() {
    const { data, error } = await store().list(day);
    if (error) { note.textContent = "Couldn’t check this month. Refresh to try again."; return; }
    const ready = data.some(f => /\.(pdf|png|jpe?g|webp)$/i.test(f.name));
    let slides = 0;
    if (data.some(f => f.name === NAME + ".json")) slides = await store().download(`${day}/${NAME}.json`).then(r => r.data?.text()).then(t => JSON.parse(t).slides.length).catch(() => 0);
    note.textContent = !ready ? "No slides yet" : slides ? `Ready · ${slides} slides with notes` : "Ready · slides only, no notes";
    box.classList.toggle("ready", ready); view.hidden = !ready; words.textContent = ready ? "Replace PDF" : "Upload PDF";
  }
  file.onchange = async () => {
    const f = file.files[0]; file.value = "";
    if (!f) return;
    if (box.classList.contains("ready") && !confirm(`Replace the slides and notes saved for ${title}?`)) return;
    pick.disabled = true; note.textContent = "Uploading…";
    // Save the new file before clearing the old ones, so a failed upload loses nothing.
    const old = (await store().list(day)).data || [], name = `${NAME} ${Date.now()}.pdf`;
    const { error } = await store().upload(`${day}/${name}`, f, { contentType: "application/pdf" });
    if (!error && old.length) await store().remove(old.map(o => `${day}/${o.name}`));
    pick.disabled = false;
    if (error) note.textContent = "That didn’t upload: " + error.message; else load();
  };
  load();
  return box;
}
let shown = false;
async function show() {
  const list = document.getElementById("upcomingSlides");
  if (!list || shown) return;
  shown = true;
  list.replaceChildren(...await Promise.all(upcomingLives().map(row)));
}
if (typeof document !== "undefined") {
  const view = document.getElementById("view-webinar");
  if (view) new IntersectionObserver(e => { if (e.some(x => x.isIntersecting)) show(); }).observe(view);
}
