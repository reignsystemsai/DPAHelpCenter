import { task } from "@renderinc/sdk/workflows";
import "./legacy-jobs.mjs";
import { runSpecialist } from "./specialists.mjs";

// Supabase leases control retries for both manual and Helix-triggered runs.
const retry = { maxRetries: 0 };

export const mrAuditor = task(
  { name: "mr-auditor", retry, timeoutSeconds: 120 },
  (context, ticketId) => runSpecialist(context, "mr-auditor", ticketId),
);

export const specialistJobs = Object.fromEntries(
  ["forge", "quill", "aria", "sterling", "maverick", "echo", "reel", "barry-school"].map(agentId => [
    agentId,
    task({ name: agentId, retry, timeoutSeconds: 240 }, async (context, ticketId) => {
      const receipt = await runSpecialist(context, agentId, ticketId);
      if (receipt.status !== "completed") return receipt;
      const audit = await context.run(mrAuditor, receipt.ticket_id);
      return { ...receipt, audit_status: audit.status };
    }),
  ]),
);
