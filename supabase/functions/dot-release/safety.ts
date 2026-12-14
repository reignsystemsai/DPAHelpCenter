import type {Thread,Turn} from "./types.ts";

export const insideWindow = (row: Thread, now = Date.now()) => {
  const age = now - Date.parse(row.last_inbound_at ?? "");
  return Number.isFinite(age) && age >= 0 && age < 86_400_000;
};
export const stop = (value: string) => /^(?:please\s+)?(?:stop(?:\s+(?:contacting|messaging|texting) me)?|unsubscribe|opt out|(?:i(?:'m| am) )?not interested)[.!\s]*$/i.test(value.trim());
export const yes = (value: string) => /^(?:yes|yeah|sure|absolutely|please do|go ahead|send (?:it|me the link))(?:[!,.\s]*(?:please|thanks|thank you))?[!.\s]*$/i.test(value.trim());
// Earlier accepted offers can have a generic question label even when the lead saw a clear offer.
export function offeredAssessment(turn: Turn | undefined) {
  if (turn?.delivery !== "accepted" || turn.proposal?.step !== 4) return false;
  return turn.proposal.end === "offer" || (turn.proposal.end === "question" &&
    /free First-Time Homebuyer Readiness Assessment/i.test(turn.content) &&
    /(?:would you like|do you want) me to send (?:you )?(?:the |a )?link[^?]*\?\s*$/i.test(turn.content));
}
export const no = (value: string) => /^(?:no(?:[, ]+(?:thank(?:s| you)|i(?:['’]m| am) (?:good|all set)))?|nothing else|that(?:['’]s| is) all|i(?:['’]m| am) (?:good|all set))[!.\s]*$/i.test(value.trim());
export function readinessScore(value: string) {
  const score = /^(?:(?:i got|my (?:readiness )?score (?:is|was))\s+)?(\d{1,3})(?:\s*%)?[.!]?$/i.exec(value.trim());
  if (!score || Number(score[1]) > 100) return undefined;
  return Number(score[1]);
}

export const missingResults = (value: string) =>
  /\b(?:not (?:getting|receiving) (?:the |an |my )?email|can['’]?t see (?:my |the )?results)\b/i.test(value);

export function creditChoice(value: string) {
  if (value.length > 140 || /[?@]|\b(?:maybe|not sure|don['’]t know)\b/i.test(value)) return undefined;
  const choice = /^(?:i(?:'ll| will| want to) (?:take|pick|choose|go with)|i (?:choose|prefer))\s+(.+)$/i.exec(value)?.[1] ?? value;
  return /\b(?:credit sweep|tradeline|diy|self[- ]guided|(?:first|second|third) (?:plan|option|one)|[\w-]+ plan)\b/i.test(choice)
    ? choice.trim() : undefined;
}

export const stableHash = async (s: string) => Array.from(new Uint8Array(
  await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s))), v => v.toString(16).padStart(2,"0")).join("");
export async function authorized(raw: string, expected: string) {
  if (!raw || raw.length > 512 || !/^[a-f0-9]{64}$/.test(expected)) return false;
  const hash = await stableHash(raw);
  return Array.from(hash).reduce((diff,char,i) => diff | (char.charCodeAt(0) ^ expected.charCodeAt(i)),0) === 0;
}
export const cleanName = (s: string) => {
  if (/[@_]/.test(s)) return undefined;
  return s.normalize("NFKC").match(/^[\p{L}\p{M}'’-]{2,35}/u)?.[0].split(/(?<=[\p{Ll}])(?=\p{Lu})/u)[0];
};
export const suppliedName = (s: string) => cleanName(/(?:^|[.!]\s*)(?:my name is|call me)\s+([^\s,.!?]+)/i.exec(s)?.[1] ?? "");
export const stripPrivate = (s: string) => s.replace(/[\w.!#$%&'*+\/=?^\x60{|}~-]+@[\w.-]+\.[a-z]{2,}/gi,"[email]")
  .replace(/\bDPA-[\w-]+\b/gi,"[lead ID]").replace(/(?:\+?1[ .-]?)?(?:\(\d{3}\)|\d{3})[ .-]?\d{3}[ .-]?\d{4}|\b\d{3}-\d{2}-\d{4}\b/g,"[private identifier]");

