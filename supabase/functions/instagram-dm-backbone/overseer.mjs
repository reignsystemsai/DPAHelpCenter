import { safeDotReply } from "./dot-model.mjs";
import { classify, greetingPattern } from "./flow.mjs";
import { decline } from "./copy.mjs";

export async function offScript(input, draftAnswer) {
  const current = classify(input);
  if (!["off_script", "first_question", "handoff"].includes(current.route)) return { action: "none" };
  if (current.route === "handoff") return { action: "handoff", resume_stage: null };
  if (input.stage === "interest" && /^(?:no|nope|not really|no,? thanks|not interested)[.!\s]*$/i.test(input.message.trim())) {
    return { action: "close", reply: decline.text, bubble: decline, resume_stage: null };
  }
  const resume = (reply = "") => ({ action: "resume", reply, resume_stage: input.stage });
  if (greetingPattern.test(input.message.trim())) return resume("Hey! 😊");
  try {
    return resume(safeDotReply(await draftAnswer?.(input)));
  } catch {
    return resume();
  }
}
