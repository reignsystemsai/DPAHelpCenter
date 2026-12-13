import { task } from "@renderinc/sdk/workflows";
import { runAtlas } from "./atlas.mjs";
import { runCody } from "./cody.mjs";

export const atlas = task(
  { name: "atlas", retry: { maxRetries: 0 }, timeoutSeconds: 480 },
  runAtlas,
);

export const cody = task(
  { name: "cody", retry: { maxRetries: 0 }, timeoutSeconds: 120 },
  (context) => runCody(context),
);
