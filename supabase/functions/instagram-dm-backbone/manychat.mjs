import { presentBubble } from "./presentation.mjs";

const stateTargets = {
  Florida: "Send Message #2",
  Georgia: "Send Message #3",
  "Somewhere else": "Send Message #4",
};

export function instagramCardBlock(input, previousEmoji) {
  const bubble = presentBubble(input, previousEmoji);
  const stateChoices = (bubble.replies ?? []).map(caption => {
    const target = Object.hasOwn(stateTargets, caption) ? stateTargets[caption] : null;
    return target ? { type: "node", caption, target } : null;
  }).filter(Boolean);
  const buttons = bubble.buttons ?? (bubble.link
    ? [{ type: "url", caption: bubble.link.label, url: bubble.link.url }] : stateChoices);
  const messages = [];
  if (bubble.title && bubble.image) messages.push({ type: "image", url: bubble.image });
  const text = bubble.title ? [bubble.title, bubble.line].filter(Boolean).join("\n\n") : bubble.text;
  if (!text) throw new Error("Missing Instagram message content");

  const message = { type: "text", text };
  const content = { type: "instagram", messages };
  if (buttons.length > 3) {
    const choices = buttons.filter(button => button.type === "node");
    message.buttons = buttons.filter(button => button.type !== "node");
    if (message.buttons.length > 3) throw new Error("Too many Instagram buttons");
    content.quick_replies = choices;
  } else if (buttons.length) {
    message.buttons = buttons;
  }
  messages.push(message);
  return { version: "v2", content };
}
