import { areas, firstName, links } from "./flow.mjs";

import { applicationLine } from "./application-path.mjs";

const areaTargets = {
  credit: "PREPHUB Area Credit",
  income: "PREPHUB Area Income",
  work: "PREPHUB Area Work",
  taxes: "PREPHUB Area Taxes",
};

export function personalReadinessCard({ name, score, areaKeys }, image) {
  const who = firstName(name);
  const greeting = who ? `Got it, ${who}!` : "Got it!";
  if (!Number.isInteger(score) || score < 0 || score > 100 || score % 25 !== 0 || !Array.isArray(areaKeys)) return null;
  const remaining = score === 100 ? [] : Object.keys(areas).filter(key => areaKeys.includes(key));
  if (remaining.length !== (100 - score) / 25 || !who) image = null;
  if (score === 100) return {
    image,
    title: `${greeting} 🎉 You're 100% ready`,
    line: applicationLine,
    useApprovedEmoji: true,
    buttons: [{ type: "url", caption: "Start my application", url: links.application }],
  };
  const buttons = remaining.length === (100 - score) / 25
    ? remaining.map(key => ({ type: "node", caption: areas[key].label, target: areaTargets[key] }))
    : [];
  buttons.push({ type: "url", caption: "Open PREPHUB", url: links.prephub });
  return {
    image,
    title: `${greeting} 🎉 You're at ${score}%`,
    line: "You can see your next steps in PREPHUB.",
    buttons,
  };
}
