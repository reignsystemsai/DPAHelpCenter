import { classify, greetingPattern } from "./flow.mjs";
import { decline } from "./copy.mjs";
import { safeDotReply } from "./dot-model.mjs";

export async function offScript(input, draftAnswer) {
  const current = classify(input);
  if (current.route === "handoff") return { action: "handoff", resume_stage: null };
  if (!input.late && !["off_script", "first_question"].includes(current.route)) return { action: "none" };
  if (input.stage === "interest" && /^(?:no|nope|not really|no,? thanks|not interested)[.!\s]*$/i.test(input.message.trim())) {
    return { action: "close", reply: decline.text, bubble: decline, resume_stage: null };
  }
  if (/going through something|family emergency/i.test(input.message)) {
    return { action: "pause", resume_stage: null, reply: "Take all the time you need. I'm right here when you're ready 😊" };
  }
  if (!input.late && greetingPattern.test(input.message.trim())) {
    return { action: "resume", reply: "Hey! 😊", resume_stage: input.stage };
  }
  let reply;
  try { reply = safeDotReply(await draftAnswer?.(input)); }
  catch { reply = ""; }
  if (input.late && reply) return { action: "resume", reply, resume_stage: null };
  return { action: "resume", reply, resume_stage: input.stage };
}
