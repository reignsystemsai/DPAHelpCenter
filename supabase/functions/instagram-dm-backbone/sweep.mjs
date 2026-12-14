import { lastMessageEmoji, presentBubble } from "./presentation.mjs";
import { easternNight, nextFromSavedStep, sweepDecision } from "./follow-up.mjs";

export async function runNightlySweep({
  now, conversations, persistSummary, claim, deliver, finish, recap, chooseAnswer,
}) {
  const night = easternNight(now);
  if (!night) return { status: "outside_window", answered: 0, nudged: 0, uncertain: 0 };
  const counts = { status: "completed", answered: 0, nudged: 0, uncertain: 0 };

  for await (const conversation of conversations) {
    const decision = sweepDecision(conversation, now);
    if (!decision.inbound || !await persistSummary(conversation, decision)) continue;
    if (decision.kind === "skip") continue;

    const answer = await nextFromSavedStep(decision, chooseAnswer);
    if (answer.bubble) {
      const lastText = decision.ordered.filter(turn => turn.direction === "outbound")
        .map(turn => ({ role: "assistant", text: turn.body }));
      answer.bubble = presentBubble(answer.bubble, lastMessageEmoji(lastText));
    }
    if (!["native", "resume", "close"].includes(answer.action)) continue;
    const event = { night, contact: conversation.contact, inbound: decision.inbound.id, kind: decision.kind };
    if (!await claim(event)) continue;
    let outcome = "uncertain";
    try {
      const receipt = await deliver(event, answer);
      if (receipt === "accepted") outcome = "sent";
      else if (receipt === "skipped") outcome = "skipped";
    } catch {
      // A timeout after a request may still have delivered the message.
    }
    await finish(event, outcome);
    if (outcome === "skipped") continue;
    if (outcome !== "sent") {
      counts.uncertain += 1;
    } else {
      counts.answered += 1;
    }
  }

  await recap(night);
  return counts;
}
