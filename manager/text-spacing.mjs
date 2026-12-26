// Every text goes through here right before it is sent, so it reads like a person wrote it:
// the greeting, then short paragraphs, each link on its own line, and the opt-out line last.
const LINK = /\s*((?:https?:\/\/|(?:[a-z0-9-]+\.)*dpahelpcenter\.com\/)[^\s]+)/gi;
const STOP = /(?:^|\s+)(Reply STOP to (?:opt out|end(?: texts)?)\.)\s*$/i;
const GREETING = /^((?:DPA Help Center: )?(?:Hi [^,.!?\n]{1,60},|Hey [^,.!?\n]{1,60}!))\s+(\S)/;
const sentences = line => line.split(/(?<=[.!?])(?<!\b(?:[A-Z]|Mr|Mrs|Ms|Dr|Jr|Sr|St)\.)\s+(?=["“]?[A-Z0-9])/u);

function group(line) {
  const out = [];
  for (const s of sentences(line)) {
    const last = out.length - 1;
    // Two short sentences can share a paragraph. A sentence that introduces a link starts its own.
    if (last >= 0 && !s.endsWith(":") && (out[last] + " " + s).length <= 90) out[last] += " " + s; else out.push(s);
  }
  return out;
}
function paragraph(line) {
  const out = [];
  let from = 0;
  const words = text => { const t = text.trim(); if (t) out.push(...group(t)); };
  const link = url => { const last = out.length - 1; if (last >= 0 && !/^https?:|\n/.test(out[last])) out[last] += "\n" + url; else out.push(url); };
  for (const m of line.matchAll(LINK)) {
    words(line.slice(from, m.index));
    // A period right after a link breaks the link on some phones.
    link(m[1].replace(/[.,]+$/, ""));
    from = m.index + m[0].length;
  }
  words(line.slice(from));
  return out;
}
export function spaceText(value) {
  // Curly quotes make the phone company bill a text as a longer one.
  let body = String(value ?? "").replace(/\r\n?/g, "\n").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').trim();
  const stop = STOP.exec(body)?.[1];
  if (stop) body = body.replace(STOP, "");
  const parts = [];
  for (const block of body.split(/\n\s*\n/).map(x => x.trim()).filter(Boolean)) {
    // Lines somebody already laid out stay the way they are.
    if (block.includes("\n")) { parts.push(block); continue; }
    if (/^(?:https?:\/\/|(?:[a-z0-9-]+\.)*dpahelpcenter\.com\/)\S+$/i.test(block) && parts.length && !parts.at(-1).includes("\n")) { parts[parts.length - 1] += "\n" + block; continue; }
    const hi = parts.length ? null : GREETING.exec(block);
    if (hi) { parts.push(hi[1]); parts.push(...paragraph(hi[2].toUpperCase() + block.slice(hi[0].length))); }
    else parts.push(...paragraph(block));
  }
  if (stop) parts.push(stop);
  return parts.join("\n\n");
}
