import { task } from "@renderinc/sdk/workflows";
import { runSpecialist, specialist } from "../../specialists.mjs";

task(
  { name: "millie", retry: { maxRetries: 0 }, timeoutSeconds: 2400 },
  (context, ticketId) => runSpecialist(context, "millie", ticketId),
);

task(
  { name: "millie-audit", retry: { maxRetries: 2 }, timeoutSeconds: 90 },
  async (_context, windowEnd) => {
    const receipt = await specialist({ action: "millie_audit", window_end: windowEnd });
    if (receipt.status !== "completed") throw new Error("Millie's audit receipt was missing.");
    return receipt;
  },
);
