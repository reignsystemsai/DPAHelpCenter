// Live Room slides: shows the deck uploaded for tonight's (or the next) monthly live webinar.
// Present by clicking "Share screen" in the studio and choosing this tab.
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
  const day = nextWebinarDay();
  panel.querySelector("[data-day]").textContent = new Date(day + "T12:00:00").toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
  let db, pages = [], index = 0, pdf;

  async function draw() {
    counter.textContent = pages.length ? `${index + 1} / ${pages.length}` : "0 / 0";
    const page = pages[index];
    if (!page) { canvas.hidden = img.hidden = true; return; }
    if (page.type === "image") { canvas.hidden = true; img.hidden = false; img.src = page.src; return; }
    img.hidden = true; canvas.hidden = false;
    const p = await page.doc.getPage(page.n);
    const vp = p.getViewport({ scale: 1 });
    const scale = Math.min(1920 / vp.width, 1080 / vp.height);
    const v = p.getViewport({ scale });
    canvas.width = v.width; canvas.height = v.height;
    await p.render({ canvasContext: canvas.getContext("2d"), viewport: v }).promise;
  }
  async function openFile(name) {
    pages = []; index = 0; status.textContent = "Loading " + name + "…";
    const { data, error } = await db.storage.from("webinar-slides").createSignedUrl(`${day}/${name}`, 3600);
    if (error) { status.textContent = error.message; return; }
    if (/\.pdf$/i.test(name)) {
      if (!window.pdfjsLib) { status.textContent = "PDF viewer did not load."; return; }
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js";
      pdf = await window.pdfjsLib.getDocument(data.signedUrl).promise;
      for (let n = 1; n <= pdf.numPages; n++) pages.push({ type: "pdf", doc: pdf, n });
    } else pages.push({ type: "image", src: data.signedUrl });
    status.textContent = "";
    draw();
  }
  async function load() {
    const { data, error } = await db.storage.from("webinar-slides").list(day, { sortBy: { column: "name", order: "asc" } });
    if (error) { status.textContent = error.message; return; }
    const files = (data || []).filter(f => f.name && !f.name.startsWith("."));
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
  addEventListener("load", () => { db = window.supabase.createClient(url, key); panel.hidden = false; load(); });
})();
