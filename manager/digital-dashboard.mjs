const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
const numbers = new Intl.NumberFormat("en-US");
const sections = new Map();
const animations = new WeakMap();
const histories = new WeakMap();
const storageKey = "dpa-manager-sections-v1";

try {
  for (const [key, open] of Object.entries(JSON.parse(localStorage.getItem(storageKey) || "{}"))) {
    sections.set(key, open === true);
  }
} catch {
  // The controls still work when browser storage is unavailable.
}

export function initSection(section) {
  const key = section.dataset.digitalSection;
  section.open = sections.get(key) === true;
  section.addEventListener("toggle", () => {
    if (section.open === (sections.get(key) === true)) return;
    sections.set(key, section.open);
    try {
      localStorage.setItem(storageKey, JSON.stringify(Object.fromEntries(sections)));
    } catch {
      // Keep the current session's preference in memory.
    }
  });
}

export function makeSection(key, title) {
  const section = document.createElement("details");
  section.className = "digital-section";
  section.dataset.digitalSection = key;
  const summary = document.createElement("summary");
  summary.textContent = title;
  const body = document.createElement("div");
  body.className = "digital-section-body";
  section.append(summary, body);
  initSection(section);
  return { section, body };
}

export function metric(element, display, percent) {
  const text = String(display ?? "—");
  const old = animations.get(element);
  if (old?.text !== text || element.dataset.metricText !== text) {
    if (old) cancelAnimationFrame(old.frame);
    element.dataset.metricText = text;
    const parsed = text.match(/^([^\d−-]*)([−-]?[\d,]+(?:\.\d+)?)(.*)$/u);
    const value = parsed && Number(parsed[2].replaceAll(",", "").replace("−", "-"));
    const visible = element.getClientRects().length > 0 && !document.hidden;
    if (!parsed || !Number.isFinite(value) || !visible || reduceMotion.matches) {
      element.textContent = text;
      animations.set(element, { text, value });
    } else {
      if (old) {
        element.animate([{ backgroundColor: "#fbe1e4" }, { backgroundColor: "transparent" }], { duration: 900 });
      }
      const initial = Number.isFinite(old?.current) ? old.current : old?.value || 0;
      const decimals = parsed[2].split(".")[1]?.length || 0;
      const format = new Intl.NumberFormat("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
      const start = performance.now();
      const state = { text, value };
      const tick = now => {
        const progress = Math.min(1, (now - start) / 580);
        state.current = initial + (value - initial) * (1 - (1 - progress) ** 3);
        element.textContent = progress < 1 ? parsed[1] + format.format(state.current) + parsed[3] : text;
        if (progress < 1) state.frame = requestAnimationFrame(tick);
        else state.frame = undefined;
      };
      state.frame = requestAnimationFrame(tick);
      animations.set(element, state);
    }
  }
  const percentage = percent ?? (/^-?[\d,.]+%$/.test(text) ? Number(text.slice(0, -1).replaceAll(",", "")) : null);
  const meter = element.nextElementSibling?.matches(".digital-meter") ? element.nextElementSibling : null;
  if (Number.isFinite(percentage)) visualBar(element, percentage, { label: numbers.format(percentage) + "%" });
  else meter?.remove();
}

export function visualBar(element, percent, { label = "", className = "" } = {}) {
  let track = element.nextElementSibling;
  if (!track?.matches(".digital-meter")) {
    track = document.createElement("span");
    track.className = "digital-meter " + className;
    const fill = document.createElement("span");
    track.append(fill);
    element.after(track);
  }
  if (label) {
    track.setAttribute("role", "img");
    track.setAttribute("aria-label", label);
    track.title = label;
  } else track.setAttribute("aria-hidden", "true");
  const width = Math.min(100, Math.max(0, percent)) + "%";
  // Commit the zero-width starting point so a newly inserted bar transitions as well.
  if (!track.style.getPropertyValue("--fill")) track.getBoundingClientRect();
  track.style.setProperty("--fill", width);
  return track;
}

export function tiles(root, values) {
  for (const [name, value] of Object.entries(values)) {
    const element = root.querySelector('[data-metric="' + name + '"]');
    metric(element, value);
  }
}

export function trend(container, value, format, scope) {
  if (value == null || !Number.isFinite(Number(value))) {
    container.replaceChildren();
    histories.delete(container);
    return;
  }
  let series = histories.get(container);
  if (!series || series.scope !== scope) {
    series = { scope, points: [] };
    histories.set(container, series);
  }
  const last = series.points.at(-1);
  const point = { value: Number(value), at: Date.now() };
  if (last && last.value === point.value && point.at - last.at < 55_000) return;
  series.points.push(point);
  if (series.points.length > 12) series.points.shift();
  const max = Math.max(1, ...series.points.map(sample => sample.value));
  const bars = document.createElement("div");
  bars.className = "digital-spark";
  bars.setAttribute("role", "img");
  bars.setAttribute("aria-label", "Observed report totals: " + series.points.map(sample => format(sample.value)).join(", "));
  for (const sample of series.points) {
    const bar = document.createElement("span");
    bar.style.setProperty("--bar", Math.max(4, sample.value / max * 100) + "%");
    bar.title = new Date(sample.at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) + " · " + format(sample.value);
    bars.append(bar);
  }
  const caption = document.createElement("small");
  caption.textContent = series.points.length === 1 ? "First observed total" : "Observed report totals";
  container.replaceChildren(bars, caption);
}

export function refreshWhileVisible(view, handler) {
  const run = () => {
    if (managerSession && !document.hidden && view.classList.contains("active")) handler();
  };
  setInterval(run, 30_000);
  window.addEventListener("prephub-manager-authenticated", run);
  document.addEventListener("visibilitychange", run);
}

// Some existing renderers produce numeric table cells or percentages in text without
// dedicated metric nodes. Attach the visual to the original value and retain its controls.
function decorateNumbers(root) {
  for (const cell of root.querySelectorAll("td:not([colspan]), dd, .stat-value:not([data-digital-value]), [data-funnel-number], .campaign-icon")) {
    if (cell.children.length || cell.closest("[data-digital-value]")) continue;
    const text = cell.textContent.trim();
    if (/^(?:[^\d\w\s]|[A-Z]{3}\s)?-?\d[\d,]*(?:\.\d+)?%?$/.test(text)) {
      const value = document.createElement("span");
      value.dataset.digitalValue = "auto";
      cell.replaceChildren(value);
      metric(value, text);
    } else if (/^-?\d[\d,]*\s*\/\s*\d[\d,]*$/.test(text)) {
      const [part, total] = text.replaceAll(",", "").split("/").map(Number);
      if (total > 0) {
        const value = document.createElement("span");
        value.textContent = text;
        value.dataset.digitalValue = "auto";
        cell.replaceChildren(value);
        visualBar(value, part / total * 100, { label: text });
      }
    }
  }
}

for (const section of document.querySelectorAll("details[data-digital-section]")) initSection(section);

for (const view of document.querySelectorAll(".digital-view")) {
  let scheduled = false;
  new MutationObserver(records => {
    if (scheduled || records.every(record => record.target.closest?.("[data-digital-value], .digital-meter"))) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      decorateNumbers(view);
    });
  }).observe(view, { subtree: true, childList: true });
}
