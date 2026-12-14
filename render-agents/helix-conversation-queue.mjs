import { decideHelixTurn } from "./helix-conversation.mjs";

const gateway = "https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/helix-conversation";

// Keep dispatch and operator read access in the host. This adapter owns only
// conversation decisions and the durable acknowledgement of routed work.
export function createHelixConversation({ queue, readFact, apiKey, decide = decideHelixTurn }) {
  const call = (action, ticketId, answer) => queue({
    action, ticket_id: ticketId, ...(answer ? { answer } : {}),
  }, gateway);

  return {
    async decide(ticket) {
      const context = await call("conversation_history", ticket.ticket_id);
      if (context.status === "not_owner_turn") return { action: "legacy" };
      if (context.status !== "owner_turn" || !Array.isArray(context.history)) {
        throw new Error("Helix conversation history was unavailable.");
      }
      const history = context.history.flatMap(({ request, answer }) => [
        { role: "owner", content: request }, { role: "helix", content: answer },
      ]);
      const result = await decide({ text: ticket.request, history, readFact, apiKey });
      if (result.action === "dispatch") return result;
      const saved = await call("conversation_reply", ticket.ticket_id, result.text.slice(0, 2000));
      if (!["recorded", "skipped"].includes(saved.status)) throw new Error("Helix reply was not recorded.");
      return { action: "handled" };
    },
    async recordDispatch(ticketId, outcome) {
      if (outcome?.status !== "split" || !Array.isArray(outcome.jobs) || !outcome.jobs.length) return;
      const answer = outcome.jobs.length === 1 ? "I’ve queued that job, sir."
        : `I’ve queued ${outcome.jobs.length} jobs, sir.`;
      await call("conversation_dispatch", ticketId, answer);
    },
  };
}
