const completedStages = new Set(["finished", "completed", "thank_you", "returning_completed"]);
const finalThanks = /\b(?:thanks for (?:your time|chatting|stopping by)|you['’]re closer than you think|thank you for (?:your time|chatting|stopping by))\b/i;

export function completedLead(fields, conversation, input, payload) {
  const stages = [fields?.stage, conversation?.conversation_stage, input.stage];
  return Boolean(fields?.returning_phase || payload.flow_completed === true ||
    stages.some(stage => completedStages.has(stage)) ||
    input.stage === "closed" ||
    (payload.started_flow === true && stages.includes("closed")) ||
    input.history.some(turn =>
      (turn?.direction === "outbound" || turn?.role === "assistant") &&
      finalThanks.test(String(turn?.body ?? turn?.text ?? turn?.content ?? ""))));
}

export const returningWelcome = "I noticed you finished the initial meet and greet 😊 So I can understand you a little more, how can I help you now?";
export const returningOffer = "Would you like me to let Doug know you need help? He'll reach out to you 😊";
export const acceptsDoug = value => /^(?:yes(?: please)?|yeah|yep|sure|absolutely|please do|sounds good|ok(?:ay)?)[.!\s]*$/i.test(value.trim());
export const pressingForHelp = value => /\b(?:still need (?:more )?help|need more help|already (?:checked|tried|used) (?:it|prephub)|can (?:someone|a person) help)\b/i.test(value);
export const restartLanguage = /nice to meet|first[- ]time homebuyer in florida or georgia|(?:are you|where are you)\b[^?]{0,65}florida or georgia/i;
