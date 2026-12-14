import { classify } from "./flow.mjs";
import { decline } from "./copy.mjs";
import { safeDotReply } from "./dot-model.mjs";

export const clarify = "I'm a little confused, can you tell me a bit more?";

export async function offScript(input, draftAnswer) {
  const current = classify(input);
  if (current.route === "handoff") return { action: "handoff", resume_stage: null };
  if (!input.late && !["off_script", "first_question"].includes(current.route)) return { action: "none" };
  let answer;
  try { answer = await draftAnswer?.(input); }
  catch { answer = null; }
  const reply = safeDotReply(answer?.reply);
  if (!reply || answer?.disposition === "clarify") return { action: "clarify", reply: clarify };
  if (input.stage === "interest" && answer.disposition === "decline_interest") {
    return { action: "close", reply: decline.text, bubble: decline, resume_stage: null };
  }
  if (answer.disposition === "pause") return { action: "pause", resume_stage: null, reply };
  return { action: "resume", reply, resume_stage: input.stage };
}
