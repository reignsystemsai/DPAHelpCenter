import { presentBubble } from "./presentation.mjs";

const stateTargets = {
  Florida: "Send Message #2",
  Georgia: "Send Message #3",
  "Somewhere else": "Send Message #4",
};

function displayLink(value) {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password) throw Error("Invalid Instagram link");
  return url.host.replace(/^www\./, "") + url.pathname + url.search + url.hash;
}

export function instagramCardBlock(input, previousEmoji) {
  const bubble = presentBubble(input, previousEmoji);
  const controls = bubble.buttons ?? (bubble.link
    ? [{ type: "url", caption: bubble.link.label, url: bubble.link.url }]
    : (bubble.replies ?? []).flatMap(caption => Object.hasOwn(stateTargets, caption)
      ? [{ type: "node", caption, target: stateTargets[caption] }] : []));
  const quickReplies = controls.filter(button => button.type === "node");
  const urls = [...new Set(controls.filter(button => button.type === "url").map(button => button.url))];
  const message = bubble.title ? [bubble.title, bubble.line].filter(Boolean).join("\n\n") : bubble.text;
  const text = [message, ...urls.map(url => "Here's the link: " + displayLink(url))].filter(Boolean).join("\n\n");
  if (!text) throw Error("Missing Instagram message content");

  const messages = [];
  if (bubble.title && bubble.image) messages.push({ type: "image", url: bubble.image });
  messages.push({ type: "text", text });
  return { version: "v2", content: {
    type: "instagram", messages,
    ...(quickReplies.length ? { quick_replies: quickReplies } : {}),
  } };
}
