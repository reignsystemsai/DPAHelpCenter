import { classify, greetingPattern } from "./flow.mjs";
import { decline } from "./copy.mjs";

const replies = Object.freeze({
  help: "Absolutely, that's what I'm here for! 😊",
  location: "I help homebuyers all over Florida and Georgia.",
  form: "It's a quick form that asks a few basic questions, including the credit score you tell us. There's no credit check.",
  secure: "Yes, it's a secure link to our DPA Help Center site. There's no credit check.",
  work: "You can do it on your break. I'll wait for you 😊",
  pause: "Take all the time you need. I'm right here when you're ready 😊",
  house: "Love it! Let's get you ready for it.",
  strategy: "Absolutely, 100%! Once you get your score, just come back and let me know what it is.",
  qualify: "Start with a quick form to see how ready you are. There's no credit check.",
  florida: "Florida's Hometown Heroes program can offer eligible frontline workers 5% of the loan amount, from $10,000 up to $35,000.",
  georgia: "Georgia Dream offers up to $12,500 through PEN or CHOICE for those who qualify. Standard assistance is up to $10,000.",
  realtor: "Doug is a licensed Realtor.",
});

function commonAnswer(message) {
  if (/\b(?:talk|speak|connect) (?:with|to) (?:doug|a human|a person)\b/i.test(message)) return "handoff";
  if (/going through something|family emergency|need (?:some )?time/i.test(message)) return "pause";
  if (/at work|on (?:my )?break|have to (?:do|complete|finish) (?:it|this) now/i.test(message)) return "work";
  if (/strategy session/i.test(message)) return "strategy";
  if (/\bsecure\b|safe link/i.test(message)) return "secure";
  if (/where (?:are you|are y'all|do you work|are you located)/i.test(message)) return "location";
  if (/\b(?:mortgage )?rates?\b|interest rate|loan terms/i.test(message)) return "handoff";
  if (/hometown heroes/i.test(message)) return "florida";
  if (/georgia dream/i.test(message)) return "georgia";
  if (/\b(?:realtor|licensed)\b/i.test(message)) return "realtor";
  if (/house.{0,40}(?:want|costs|price)|\$\s*\d[\d,]+/i.test(message)) return "house";
  if (/\b(?:quick )?(?:form|assessment)\b|credit check/i.test(message)) return "form";
  if (/\bqualif(?:y|ication|ications)\b|who can apply/i.test(message)) return "qualify";
  if (/can you help(?: me)?/i.test(message)) return "help";
  return "";
}

export async function offScript(input, chooseAnswer) {
  const current = classify(input);
  if (!["off_script", "first_question", "handoff"].includes(current.route)) {
    return { action: "none" };
  }
  if (input.stage === "interest" && /^(?:no|nope|not really|no,? thanks|not interested)[.!\s]*$/i.test(input.message.trim())) {
    return { action: "close", reply: decline.text, bubble: decline, resume_stage: null };
  }
  const resume = (reply = "") => ({ action: "resume", reply, resume_stage: input.stage });
  if (greetingPattern.test(input.message.trim())) return resume("Hey! 😊");
  const known = current.route === "handoff" ? "handoff" : commonAnswer(input.message);
  if (known === "handoff") return { action: "handoff", resume_stage: null };
  if (!known && !/\?|^(?:what|why|how|when|where|which|who|can|could|do|does|is|are|would|will|should)\b/i.test(input.message.trim())) {
    return resume(/^(?:thanks|thank you|okay|ok|got it|yep|yes)\b/i.test(input.message.trim()) ? "Of course! 😊" : "Got it. 😊");
  }
  let answer = known;
  if (!answer) {
    try { answer = await chooseAnswer?.(input, Object.keys(replies)); }
    catch { return resume(); }
  }
  if (answer === "unanswered") return { action: "handoff", resume_stage: null };
  if (!Object.hasOwn(replies, answer)) return resume();
  const safe = answer;
  const helpText = replies.help.replace(" 😊", "");
  const repeatedHelp = safe === "help" && Array.isArray(input.history) && input.history.some(
    turn => turn?.role === "assistant" && typeof turn.text === "string" && turn.text.includes(helpText),
  );
  return {
    action: safe === "pause" ? "pause" : "resume",
    reply: repeatedHelp ? "Yes, I'm here to help you get started." : replies[safe],
    resume_stage: safe === "pause" ? null : input.stage,
  };
}
