import { task } from "@renderinc/sdk/workflows";
import { runAtlas } from "./atlas.mjs";
import { runSpecialist } from "./specialists.mjs";

export const atlas = task(
  { name: "atlas", retry: { maxRetries: 0 }, timeoutSeconds: 480 },
  runAtlas,
);

export const cody = task(
  { name: "cody", retry: { maxRetries: 0 }, timeoutSeconds: 120 },
  (context, ticketId) => runSpecialist(context, "cody", ticketId),
);
