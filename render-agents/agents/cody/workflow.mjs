import { task } from "@renderinc/sdk/workflows";
import { runSpecialist } from "../../specialists.mjs";

task(
  { name: "cody", retry: { maxRetries: 0 }, timeoutSeconds: 2400 },
  (context, ticketId) => runSpecialist(context, "cody", ticketId),
);
