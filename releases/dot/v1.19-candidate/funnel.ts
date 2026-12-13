export type Step = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;
export type CreditPhase = "choose" | "timeline";
export type ReplyRecord = {
  step: Step;
  event_id: string;
  advanced: boolean;
  expected_step?: Step;
  credit_phase?: CreditPhase;
  corrected?: boolean;
  answered_event_ids?: string[];
};

type State = {
  conversation_stage?: string;
  opener_sent: boolean;
  handoff?: boolean;
  history: { role: string; content: string; event_id?: string }[];
  fields: {
    dot_funnel_replies?: ReplyRecord[];
    dot_links_sent?: string[];
    dot_live_invite_event?: number;
    assessment_offered?: boolean;
    readiness_score?: number;
    plan?: string;
    prep_gaps?: string[];
  };
};

export const optOut = (message: string) =>
  /^(?:please\s+)?(?:stop(?:\s+(?:contacting|messaging|texting) me)?|unsubscribe|opt out|(?:do not|don[’']t) (?:contact|message|text) me|(?:i(?:['’]m| am) )?not interested)[.! ]*$/i.test(message.trim());

export const hasCompletedSignOff = (thread: State) => {
  const reply = thread.fields.dot_funnel_replies?.at(-1);
  return reply?.step === 10 && reply.advanced === true;
};

export function cleanFirstName(value: string): string {
  if (/^\s*@|[_@]/.test(value)) return "";
  const first = value.normalize("NFKC").replace(/[^\p{L}\p{M}'’\s-]/gu, " ").trim().split(/\s+/)[0] ?? "";
  const name = first.split(/(?<=[\p{Ll}])(?=\p{Lu})/u)[0];
  return /^[\p{L}][\p{L}\p{M}'’-]{1,24}$/u.test(name) ? name : "";
}

export type PendingTurn = { eventId: string; content: string; at: string };

export function batchPending(existing: PendingTurn[], turn: PendingTurn) {
  return existing.some(item => item.eventId === turn.eventId) ? existing
    : [...existing, turn].sort((a, b) => a.at.localeCompare(b.at));
}

export const answerBatch = (batch: PendingTurn[]) => batch.map(turn => turn.content).join("\n");

export const contactPaused = (thread: State) => Boolean(
  thread.handoff || thread.history.some(turn => turn.role === "user" && optOut(turn.content)),
);

export const finished = (thread: State) => contactPaused(thread) || (thread.history.at(-1)?.role === "assistant" && hasCompletedSignOff(thread));

export function lastAdvance(thread: State): { step: number; credit_phase?: CreditPhase } {
  const records = thread.fields.dot_funnel_replies ?? [];
  const signOff = records.findLastIndex(reply => reply.step === 10 && reply.advanced);
  const resumed = signOff >= 0 && signOff < records.length - 1;
  const record = resumed ? records.at(-1) : records.findLast(reply => reply.advanced);
  if (record) return record;
  if (thread.fields.dot_live_invite_event && thread.fields.dot_links_sent?.includes("live")) return { step: 9 };
  const state = thread.conversation_stage;
  if (["gap_named", "plan_chosen", "start_date_set"].includes(state ?? "")) {
    return { step: 8, credit_phase: thread.fields.prep_gaps?.includes("credit") ? (thread.fields.plan ? "timeline" : "choose") : undefined };
  }
  if (state === "score_shared" || state === "score_100") return { step: 7 };
  if (state === "assessment_started") return { step: 6 };
  if (thread.opener_sent) return { step: 5 };
  if (thread.fields.assessment_offered) return { step: 4 };
  if (state === "state_known") return { step: 3 };
  if (state === "state_asked") return { step: 2 };
  return { step: thread.history.some(turn => turn.role === "assistant") ? 1 : 0 };
}

export async function inboundEventKey(contact: string, message: string, timestamp: string) {
  const data = new TextEncoder().encode(JSON.stringify([contact, message, timestamp]));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  return "inbound:" + Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
}

export function recordReply(thread: State, reply: ReplyRecord) {
  const records = thread.fields.dot_funnel_replies ?? [];
  return [...records.filter(record => record.event_id !== reply.event_id), reply];
}

const quantities: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7,
  eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };

export function followUpDate(message: string, today: string): string | undefined {
  const input = message.toLowerCase().trim();
  const explicit = input.match(/\b(\d{4}-\d{2}-\d{2})\b/)?.[1];
  if (explicit && explicit >= today && Number.isFinite(Date.parse(explicit)) &&
    new Date(explicit).toISOString().slice(0, 10) === explicit) return explicit;
  const month = input.match(/\b(january|february|march|april|may|june|july|august|september|october|november|december)\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(20\d{2}))?\b/);
  if (month) {
    const year = Number(month[3] ?? today.slice(0, 4));
    const monthIndex = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"].indexOf(month[1]);
    const day = Number(month[2]);
    const date = new Date(Date.UTC(year, monthIndex, day));
    if (!month[3] && date.toISOString().slice(0, 10) < today) date.setUTCFullYear(year + 1);
    if (date.getUTCMonth() === monthIndex && date.getUTCDate() === day && date.toISOString().slice(0, 10) >= today) {
      return date.toISOString().slice(0, 10);
    }
  }
  const relative = /\b(\d{1,3}|an?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(day|week|month|year)s?\b/i.exec(input);
  if (!relative && !/\btomorrow\b/.test(input)) return;
  if (/\b(?:or|between|maybe|not sure|to)\b/.test(input.replace(/\b(?:to file|to finish|to complete|get to)\b/g, ""))) return;
  const date = new Date(today + "T00:00:00Z");
  const count = relative ? quantities[relative[1]] ?? Number(relative[1]) : 1;
  if (!count) return;
  const unit = relative?.[2] ?? "day";
  if (unit === "month" || unit === "year") {
    const day = date.getUTCDate();
    date.setUTCDate(1);
    date.setUTCMonth(date.getUTCMonth() + count * (unit === "year" ? 12 : 1));
    const endOfMonth = new Date(date);
    endOfMonth.setUTCMonth(date.getUTCMonth() + 1, 0);
    date.setUTCDate(Math.min(day, endOfMonth.getUTCDate()));
  } else date.setUTCDate(date.getUTCDate() + count * (unit === "week" ? 7 : 1));
  return date.toISOString().slice(0, 10);
}

export function selectedCreditPlan(message: string) {
  if (message.length > 140 || /[?@]|https?:|\b(?:not sure|don't know|maybe)\b/i.test(message) ||
    /^(?:yes|no(?: thanks)?|okay|ok|thanks|sure)[.! ]*$/i.test(message) ||
    !/\b(?:plan|sweep|tradelines?|assessment|repair|diy|self[- ]guided|guided|option\s+\w+|(?:the\s+)?(?:first|second|third)\s+one)\b/i.test(message)) return;
  return message.replace(/^(?:i (?:want|pick|choose|prefer)(?: to go with)?|i(?:'ll| will) (?:take|pick|choose|go with))\s+/i, "").trim();
}

export type DotMessage = { type: "text"; text: string; buttons?: { type: "url"; caption: string; url: string }[] };
export function replyMessages(reply: { text: string; beforeCard?: string[]; afterCard: string; cardText: string; buttons: NonNullable<DotMessage["buttons"]> }): DotMessage[] {
  const bubbles = (items: string[]): DotMessage[] => items.filter(item => item.trim()).map(item => ({ type: "text", text: item.trim() }));
  const card: DotMessage[] = reply.cardText && reply.buttons.length ? [{ type: "text", text: reply.cardText, buttons: reply.buttons }] : [];
  return [...bubbles(reply.beforeCard ?? [reply.text]), ...card, ...bubbles([reply.afterCard])];
}

export function liveBubbles(date: string, area: string, ready: boolean, reminderSaved: boolean) {
  const reminder = reminderSaved ? "I'll make a note to check back in with you around then. 😊\n\n" : "";
  const intro = ready ? "As you take the next step with your application" : area ? "While you're working on your " + area : "As you work through your next steps";
  return [reminder + intro + ", make sure you register for our next PREPHUB Live on " + date.replace(/ at 7:00.*$/i, " at 7 PM ET") +
    " so you keep moving on your homebuying journey! 🏡",
    "✅ It's live: get your questions answered in real time\n✅ Join our PREPHUB community\n✅ Stay accountable and on track\n✅ Never get lost on your next steps\nI look forward to seeing you there! 🙌"];
}
