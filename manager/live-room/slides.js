// Live Room slides: shows the deck uploaded for tonight's (or the next) monthly live webinar.
// "Show slides to viewers" sends the slide straight to them, from a phone or a computer. The script and outline stay with the host.
(() => {
  const url = "https://fklchtsxahepzfzgcqdp.supabase.co";
  const key = "sb_publishable_TUIi5-8ISzGLtdFKxO-k6g_HCHz7nOk";
  const panel = document.getElementById("slides-panel");
  if (!panel) return;
  const stage = panel.querySelector("[data-stage]"), canvas = panel.querySelector("canvas"), img = panel.querySelector("img");
  const counter = panel.querySelector("[data-count]"), status = panel.querySelector("[data-status]"), picker = panel.querySelector("select");
  const pad = n => String(n).padStart(2, "0");
  const etParts = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "numeric", day: "numeric" });
  function nextWebinarDay() {
    const p = Object.fromEntries(etParts.formatToParts(new Date()).map(x => [x.type, x.value]));
    const today = new Date(+p.year, +p.month - 1, +p.day);
    for (let i = 0; i < 2; i++) {
      const d = new Date(today.getFullYear(), today.getMonth() + 1 + i, 0);
      while (d.getDay() !== 2) d.setDate(d.getDate() - 1);
      if (d >= today) return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    }
  }
  // ?day=2027-01-26 opens another month, for practice.
  const asked = new URLSearchParams(location.search).get("day");
  const day = /^\d{4}-\d\d-\d\d$/.test(asked || "") ? asked : nextWebinarDay();
  panel.querySelector("[data-day]").textContent = new Date(day + "T12:00:00").toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
  const q = s => panel.querySelector(s), out = document.createElement("canvas"), pen = out.getContext("2d");
  out.width = 1280; out.height = 720;
  let db, pages = [], index = 0, pdf, notes = [], began = 0, ticking, turn = 0;
  // The slide the viewers get. It is repainted twice a second so someone who joins late sees it right away.
  function paint() {
    pen.fillStyle = "#fff"; pen.fillRect(0, 0, 1280, 720);
    const from = !canvas.hidden ? canvas : !img.hidden && img.complete && img.naturalWidth ? img : null; if (!from) return;
    const w = from.width && from === canvas ? canvas.width : img.naturalWidth, h = from === canvas ? canvas.height : img.naturalHeight, k = Math.min(1280 / w, 720 / h);
    pen.drawImage(from, (1280 - w * k) / 2, (720 - h * k) / 2, w * k, h * k);
  }
  const room = () => window.liveRoomSlides;
  function showing() {
    const on = !!room()?.on, b = q("[data-show]");
    b.setAttribute("aria-pressed", on); b.disabled = !room() || !pages.length;
    b.textContent = on ? (room().live ? "Viewers can see your slides. Tap to stop" : "Slides are ready. They show when you go live") : "Show slides to viewers";
    if (on && !ticking) ticking = setInterval(paint, 500); if (!on && ticking) { clearInterval(ticking); ticking = null; }
  }
  q("[data-show]").onclick = async () => {
    if (room().on) { room().stop(); return showing(); }
    paint(); const track = out.captureStream?.(5).getVideoTracks()[0];
    if (!track) { status.textContent = "This browser can’t send slides. Use Share screen instead."; return; }
    try { await room().start(track); status.textContent = ""; } catch (e) { room().stop(); status.textContent = "The slides didn’t go out. Tap it again. (" + e.message + ")"; }
    showing();
  };
  document.addEventListener("live-room", showing);
  // Minutes into the hour from "7:25 to 7:40".
  const mins = t => { const m = /(\d+):(\d\d)/.exec(t || ""); return m ? (m[1] - 7) * 60 + +m[2] : null; };
  const parts = () => { const o = []; notes.forEach((n, i) => { const p = o.at(-1); if (p && p.time === n.time) p.to = i; else o.push({ time: n.time, part: n.part, from: i, to: i, at: mins(n.time) }); }); return o; };
  function clock() {
    const s = began ? Math.floor((Date.now() - began) / 1000) : 0, now = q("[data-now]"), P = parts();
    q("[data-clock]").textContent = Math.floor(s / 60) + ":" + pad(s % 60);
    const here = P.find(p => index >= p.from && index <= p.to), should = began && P.filter(p => p.at !== null && p.at * 60 <= s).at(-1);
    now.hidden = !here; if (!here) return;
    now.textContent = here.at === null ? "Extra slide, only if someone asks" : here.time + " · " + here.part + (began && s > 3600 ? " · The hour is up" : should && should.from > here.to ? " · Time to move to " + should.part.toLowerCase() : "");
    now.classList.toggle("late", !!(began && (s > 3600 || should && should.from > here.to)));
    q("[data-outline] ol")?.querySelectorAll("li").forEach((li, i) => li.classList.toggle("on", P[i] === here || P[i]?.from === here.from));
  }
  q("[data-timer]").onclick = e => { began = began ? 0 : Date.now(); e.target.textContent = began ? "Start over" : "Start the hour"; clock(); };
  setInterval(clock, 1000);
  function words() {
    const n = notes.length === pages.length ? notes[index] : null, box = q("[data-say]"); box.hidden = !n; if (!n) return clock();
    box.lastElementChild.replaceChildren(...n.say.split(/\n{2,}/).map(t => Object.assign(document.createElement("p"), { textContent: t }))); box.lastElementChild.scrollTop = 0; clock();
  }
  function outline() {
    const has = notes.length && notes.length === pages.length; q("[data-outline]").hidden = !has; if (!has) return;
    q("[data-outline] ol").replaceChildren(...parts().map(p => { const li = document.createElement("li"), b = document.createElement("button"), t = document.createElement("strong"), s = document.createElement("span"); b.type = "button"; t.textContent = p.at === null ? "Extra slides" : p.time; s.textContent = p.at === null ? "Only if someone asks" : p.part + " · " + (p.to - p.from + 1) + (p.to > p.from ? " slides" : " slide"); b.append(t, s); b.onclick = () => { index = p.from; draw(); panel.scrollIntoView({ behavior: "smooth", block: "start" }); }; li.append(b); return li; }));
  }

  async function draw() {
    const mine = ++turn; words();
    counter.textContent = pages.length ? `${index + 1} / ${pages.length}` : "0 / 0";
    const page = pages[index];
    if (!page) { canvas.hidden = img.hidden = true; return; }
    if (page.type === "image") { canvas.hidden = true; img.hidden = false; img.onload = paint; img.src = page.src; return; }
    const p = await page.doc.getPage(page.n); if (mine !== turn) return;
    const vp = p.getViewport({ scale: 1 });
    const scale = Math.min(1920 / vp.width, 1080 / vp.height);
    const v = p.getViewport({ scale });
    const page2 = document.createElement("canvas"); page2.width = v.width; page2.height = v.height;
    await p.render({ canvasContext: page2.getContext("2d"), viewport: v }).promise; if (mine !== turn) return;
    canvas.width = v.width; canvas.height = v.height; canvas.getContext("2d").drawImage(page2, 0, 0); img.hidden = true; canvas.hidden = false; paint();
  }
  async function openFile(name) {
    pages = []; notes = []; index = 0; status.textContent = "Loading " + name + "…";
    const { data, error } = await db.storage.from("webinar-slides").createSignedUrl(`${day}/${name}`, 3600);
    if (error) { status.textContent = error.message; return; }
    if (/\.pdf$/i.test(name)) {
      if (!window.pdfjsLib) { status.textContent = "PDF viewer did not load."; return; }
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js";
      pdf = await window.pdfjsLib.getDocument(data.signedUrl).promise;
      for (let n = 1; n <= pdf.numPages; n++) pages.push({ type: "pdf", doc: pdf, n });
    } else pages.push({ type: "image", src: data.signedUrl });
    const said = await db.storage.from("webinar-slides").download(`${day}/${name.replace(/\.\w+$/, "")}.json`).then(r => r.data?.text()).then(t => t && JSON.parse(t)).catch(() => null);
    notes = said?.slides || [];
    status.textContent = "";
    outline(); draw(); showing();
  }
  async function load() {
    const { data, error } = await db.storage.from("webinar-slides").list(day, { sortBy: { column: "name", order: "asc" } });
    if (error) { status.textContent = error.message; return; }
    const files = (data || []).filter(f => f.name && !f.name.startsWith(".") && !/\.json$/i.test(f.name));
    picker.replaceChildren(...files.map(f => new Option(f.name, f.name)));
    picker.hidden = files.length < 2;
    if (files.length) openFile(files[0].name); else { status.textContent = "No slides uploaded for this webinar yet. Upload them here or from the Calendar."; draw(); }
  }
  picker.onchange = () => openFile(picker.value);
  panel.querySelector("[data-prev]").onclick = () => { if (index > 0) { index--; draw(); } };
  panel.querySelector("[data-next]").onclick = () => { if (index < pages.length - 1) { index++; draw(); } };
  panel.querySelector("[data-full]").onclick = () => stage.requestFullscreen?.();
  document.addEventListener("keydown", e => {
    if (e.target.closest("input,textarea,select")) return;
    if (e.key === "ArrowRight" || e.key === "PageDown") panel.querySelector("[data-next]").click();
    if (e.key === "ArrowLeft" || e.key === "PageUp") panel.querySelector("[data-prev]").click();
  });
  panel.querySelector("input[type=file]").addEventListener("change", async e => {
    const files = [...e.target.files]; e.target.value = "";
    for (const f of files) {
      status.textContent = "Uploading " + f.name + "…";
      const name = f.name.replace(/[^\w.\- ]+/g, "").trim() || "slides";
      const { error } = await db.storage.from("webinar-slides").upload(`${day}/${name}`, f, { upsert: true, contentType: f.type });
      status.textContent = error ? "Upload failed: " + error.message : name + " uploaded.";
    }
    load();
  });
  addEventListener("load", () => { db = window.supabase.createClient(url, key); panel.hidden = false; load(); showing(); });
})();
