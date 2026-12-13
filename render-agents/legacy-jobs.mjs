import { task } from "@renderinc/sdk/workflows";
import { runAtlas } from "./atlas.mjs";

export const atlas = task(
  { name: "atlas", retry: { maxRetries: 0 }, timeoutSeconds: 480 },
  runAtlas,
);
