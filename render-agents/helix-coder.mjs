import { task } from "@renderinc/sdk/workflows";
import { runSpecialist } from "./specialists.mjs";

export const helixCoder = task(
  { name: "helix-coder", retry: { maxRetries: 0 }, timeoutSeconds: 2700 },
  (context, ticketId) => runSpecialist(context, "helix-coder", ticketId),
);
