const firstInviteLine = "You'll need this, save your spot for later 👇";
const emojis = ["😊", "😁", "😎", "🎉", "👍"];
const pictograph = /\p{Extended_Pictographic}(?:\uFE0F)?(?:\p{Emoji_Modifier})?/gu;
const visibleUrl = /(?:https?:\/\/|www\.|\b[\w-]+\.(?:com|org|net|gov|edu|io|co)\b)/i;

export function lastMessageEmoji(history = []) {
  const last = history.findLast(turn => turn?.role === "assistant" && typeof turn.text === "string" && turn.text.match(pictograph));
  return last?.text.match(pictograph)?.[0];
}

export function presentBubble(bubble, previousEmoji) {
  const result = { ...bubble };
  let used = false;
  for (const field of ["title", "line", "text"]) {
    if (typeof result[field] !== "string") continue;
    if (visibleUrl.test(result[field])) throw Error("Put URLs on button actions, not in visible copy");
    result[field] = result[field].replace(pictograph, (symbol) => {
      if (symbol === "👇" && field === "line" && result[field] === firstInviteLine) return symbol;
      if (!emojis.includes(symbol)) return "";
      if (bubble.useApprovedEmoji === true) return symbol;
      if (used) return "";
      used = true;
      return symbol === previousEmoji ? emojis[(emojis.indexOf(symbol) + 1) % emojis.length] : symbol;
    }).replace(/[ \t]+(?=\r?$)/gm, "");
  }
  const labels = [result.link?.label, ...(result.replies ?? []), ...(result.buttons ?? []).map(button => button.caption)];
  if (labels.some(label => label && visibleUrl.test(label))) throw Error("Button labels must hide URLs");
  return result;
}
