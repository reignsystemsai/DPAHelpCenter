import { classify, cleanEmail, greetingPattern } from "./flow.mjs";
import {
  goodbye, greeting, later, manual, miss, outside, planReply, readiness, resumeBubble, statePrompt, wrap,
} from "./copy.mjs";
import { applicationReply } from "./application-path.mjs";

export async function pilotReply({ fields, message, firstName, contact }, tools) {
  const stage = fields.stage ?? "hello";
  const canonical = {
    awaiting_score: "readiness",
    awaiting_email: "email",
    awaiting_area: "area",
  }[stage] ?? stage;
  const input = { stage: canonical, message, previousEmail: fields.previous_email };
  const route = classify(input);

  if (["paused", "closed", "handoff"].includes(stage)) return {};
  if (route.route === "handoff") return { handoff: true };
  if (stage !== "hello" && stage !== "greeting_reply" && greetingPattern.test(String(message).trim())) {
    return { bubble: resumeBubble({ action: "resume", reply: "Hey! 😊", resume_stage: canonical }) };
  }
  switch (stage) {
    case "awaiting_application": {
      let result = applicationReply(message);
      if (result.needsBooking) {
        const booking = await tools.booking(contact, fields.lookup_email);
        if (!booking) return { blocked: "booking_unavailable" };
        result = applicationReply(message, booking);
      }
      return { patch: { stage: result.stage }, bubble: result.bubble };
    }
    case "awaiting_booking":
    case "booking_opened":
      return { nextInvite: true };
    case "paused":
    case "closed":
    case "handoff":
      return {};
  }
  switch (route.route) {
    case "greet":
      return { patch: { stage: "greeting_reply" }, bubble: greeting(firstName) };
    case "first_question": {
      const reply = await tools.offScript(input);
      if (reply.action === "handoff") return { handoff: true };
      if (reply.action === "pause") return { patch: { stage: "paused" }, bubble: resumeBubble(reply) };
      return { patch: { stage: "state" }, bubble: reply.reply ? greeting(firstName, reply.reply) : statePrompt };
    }
    case "state":
      return { patch: { stage: "state" }, bubble: statePrompt };
    case "state_selected":
      return { patch: { stage: "interest", state: route.state }, bubble: await tools.program(route.state) };
    case "outside":
      return { patch: { stage: "closed" }, bubble: outside };
    case "accept":
      return { nextInvite: true, firstInvite: true };
    case "later":
      return { bubble: later };
    case "ask_email":
      return { patch: { stage: "awaiting_email", email_misses: 0 }, emailHelper: true };
    case "email_retry":
    case "lookup": {
      const email = route.email ?? cleanEmail(message, fields.previous_email);
      const record = email && await tools.lookup(email);
      if (record) {
        const bubble = await tools.render(record);
        return { patch: {
          stage: record.score === 100 ? "awaiting_application" : "awaiting_area",
          lookup_email: email, previous_email: email, email_misses: 0,
        }, bubble };
      }
      const misses = (Number(fields.email_misses) || 0) + 1;
      return { patch: {
        stage: misses >= 2 ? "manual_score" : "awaiting_email",
        previous_email: message, email_misses: misses,
      }, bubble: misses >= 2 ? manual : miss };
    }
    case "manual_score":
      return { patch: { stage: "manual_score" }, bubble: manual };
    case "wrap":
      return { patch: { stage: "wrap" }, bubble: wrap };
    case "plan":
      return { patch: { stage: "timeline", plan: route.plan }, bubble: planReply(route.plan) };
    case "save_timeline":
      return { patch: { timeline: route.timeline }, nextInvite: true };
    case "close":
      return { patch: { stage: "closed" }, bubble: goodbye(firstName) };
    case "readiness":
      return { patch: { stage: "awaiting_score" }, bubble: readiness };
    case "stop":
      return {};
    default: {
      const answer = await tools.offScript(input);
      if (answer.action === "handoff") return { handoff: true };
      const ended = answer.action === "close" ? "closed" : answer.action === "pause" ? "paused" : null;
      return { patch: ended ? { stage: ended } : undefined,
        bubble: answer.action === "none" ? undefined : resumeBubble(answer) };
    }
  }
}
