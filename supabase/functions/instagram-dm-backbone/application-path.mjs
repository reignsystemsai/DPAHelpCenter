import { links } from "./flow.mjs";

export const applicationLine = "Your next step is your application. It takes about 5 to 10 minutes. When you're done, come back and let me know, okay? 👍";
export const applicationButton = { label: "Start my application", url: links.application };

export function applicationReply(message, bookingUrl) {
  const input = String(message ?? "").trim();
  const notDone = /\b(?:not (?:done|finished|completed)|haven['’]?t (?:done|finished|completed)|later|not yet|still working)\b/i;
  const safe = /\b(?:safe|secure|security|legit|scam|privacy)\b/i;
  const call = /\b(?:call me|talk (?:to|with) doug|phone call|facetime|book (?:a|my) call)\b/i;
  const done = /\b(?:done|finished|completed|submitted|i did it)\b/i;

  if (notDone.test(input)) return { stage: "awaiting_application", bubble: {
    text: "No worries! Take your time. I'll be right here 👍", link: applicationButton,
  } };
  if (safe.test(input)) return { stage: "awaiting_application", bubble: {
    text: "Yes, it's the secure DPA Help Center application 😊", link: applicationButton,
  } };
  if (call.test(input) || (done.test(input) && !input.endsWith("?"))) {
    if (!bookingUrl) return { stage: "awaiting_application", needsBooking: true };
    const link = { label: "Book my call", url: bookingUrl };
    return { stage: "awaiting_booking", bubble: {
      text: call.test(input)
        ? "Absolutely. Pick a time that works for you 😊"
        : "Congratulations on completing your application! 🎉\n\nNow let's set up a time to talk. FaceTime or phone, whichever you like 😎",
      link, useApprovedEmoji: true,
    } };
  }
  return { stage: "awaiting_application", bubble: {
    text: "Let me know when you've finished the application, okay? 👍", link: applicationButton,
  } };
}
