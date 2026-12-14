import { areas, classify, states, timelines } from "./flow.mjs";
import { askEmail, planReply, prompts, resumeBubble } from "./copy.mjs";
import { offScript } from "./overseer.mjs";

const WINDOW_MS = 24 * 60 * 60 * 1000;
const stalledAfterMs = 60 * 60 * 1000;
const waiting = new Set(["greeting_reply", "state", "interest", "readiness", "email", "manual_score", "area", "timeline", "wrap"]);
const stopped = new Set(["assigned", "handoff", "paused", "closed", "finished", "outside", "declined"]);
const pauseMessage = /\b(?:going through something|family emergency|need (?:some )?time)\b/i;
const nightlyDate = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York", hour: "2-digit", hourCycle: "h23",
  year: "numeric", month: "2-digit", day: "2-digit",
});

export function easternNight(now) {
  const parts = Object.fromEntries(nightlyDate.formatToParts(now).map(({ type, value }) => [type, value]));
  return parts.hour === "23" ? `${parts.year}-${parts.month}-${parts.day}` : null;
}

function time(value) {
  return typeof value === "string" ? Date.parse(value) : NaN;
}

function order(thread) {
  return thread.filter(turn => (turn.direction === "inbound" || turn.direction === "outbound") && Number.isFinite(time(turn.occurred_at)))
    .sort((left, right) => time(left.occurred_at) - time(right.occurred_at)
      || (left.direction !== right.direction ? (left.direction === "inbound" ? -1 : 1) : 0)
      || String(left.id ?? "").localeCompare(String(right.id ?? "")));
}

export function conversationState({ fields = {}, thread = [], stopReason, assignedToDoug }, now) {
  const ordered = order(thread);
  const inbound = ordered.findLast(turn => turn.direction === "inbound");
  const outbound = ordered.findLast(turn => turn.direction === "outbound");
  const priorInbound = ordered.filter(turn => turn.direction === "inbound").at(-2);
  const stage = fields.stage;
  const latestRoute = inbound && classify({ stage, message: inbound.body }).route;
  const open = inbound && (!outbound || time(inbound.occurred_at) > time(outbound.occurred_at));
  const age = inbound ? now - time(inbound.occurred_at) : Infinity;
  const eligible = age >= 0 && age < WINDOW_MS && !assignedToDoug
    && !stopped.has(stage) && !stopped.has(stopReason);
  const keys = Array.isArray(fields.areas) ? fields.areas : [];

  return {
    ordered, inbound, outbound, open, eligible, latestRoute,
    returning: Boolean(eligible && open && priorInbound && time(inbound.occurred_at) - time(priorInbound.occurred_at) >= stalledAfterMs),
    blocked: Boolean(assignedToDoug || stopped.has(stage) || stopped.has(stopReason)),
    summary: {
      state: Object.hasOwn(states, stageValue(fields.state)) ? fields.state : null,
      score: Number.isInteger(fields.score) && fields.score >= 0 && fields.score <= 100 ? fields.score : null,
      areas: Object.keys(areas).filter(key => keys.includes(key)).map(key => areas[key].label),
      plan: Object.hasOwn(areas, stageValue(fields.plan)) ? areas[fields.plan].label : null,
      timeline: Object.hasOwn(timelines, stageValue(fields.timeline)) ? fields.timeline : null,
      last_step: waiting.has(stage) || stopped.has(stage) ? stage : null,
      open_question: open && latestRoute === "off_script" ? "Lead has a new question" : prompts[stage]?.text ?? null,
    },
  };
}

function stageValue(value) {
  return typeof value === "string" ? value : "";
}

export function sweepDecision(conversation, now, sentNudges = []) {
  const snapshot = conversationState(conversation, now);
  const stage = snapshot.summary.last_step;
  const night = easternNight(now);
  if (!night || !snapshot.eligible || !waiting.has(stage)) return { kind: "skip", ...snapshot };
  // Let the ordinary flow close or pause these messages. The sweep never chases them.
  if (snapshot.open && (["outside", "decline", "close", "handoff"].includes(snapshot.latestRoute)
    || pauseMessage.test(snapshot.inbound.body))) return { kind: "skip", ...snapshot };
  if (snapshot.open) return { kind: "answer", ...snapshot };

  const afterInbound = sentNudges.filter(item => time(item.sent_at) >= time(snapshot.inbound.occurred_at));
  if (stage === "wrap" || afterInbound.length >= 2 || afterInbound.some(item => item.night === night)
    || now - time(snapshot.outbound?.occurred_at) < stalledAfterMs) {
    return { kind: "skip", ...snapshot };
  }
  const prompt = prompts[stage];
  return { kind: "nudge", bubble: { ...prompt, text: `Quick check-in 👋\n\n${prompt.text.replace(/\p{Extended_Pictographic}(?:\uFE0F)?/gu, "").trim()}` }, ...snapshot };
}

export async function nextFromSavedStep(snapshot, chooseAnswer) {
  if (!snapshot.eligible || !snapshot.open || !snapshot.summary.last_step) return { action: "none" };
  const stage = snapshot.summary.last_step;
  const input = {
    stage, message: snapshot.inbound.body,
    history: snapshot.ordered.slice(0, -1).map(turn => ({
      role: turn.direction === "inbound" ? "user" : "assistant", text: turn.body,
    })),
  };
  const route = classify(input);
  if (route.route === "ask_email") return { action: "resume", route: route.route, next_stage: "email", bubble: askEmail };
  if (route.route === "plan") return { action: "resume", route: route.route, next_stage: "timeline", plan: route.plan, bubble: planReply(route.plan) };
  if (route.route !== "off_script" && route.route !== "handoff") return { action: "native", stage, ...route };
  const answer = await offScript(input, chooseAnswer);
  return { ...answer, bubble: answer.action === "none" ? null : resumeBubble(answer) };
}
