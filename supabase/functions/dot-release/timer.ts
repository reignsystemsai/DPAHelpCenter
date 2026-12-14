import {state,type Due,type Thread} from "./types.ts";
export const interval = 45_000;

export function due(row: Thread, now: number): Due | undefined {
  const s=state(row), pending=s.pending, tail=row.history.at(-1);
  if (s.claim || row.handoff) return;
  if (pending.length) return {mode:"reply",key:pending[0],inputs:[...pending]};
  if (s.closedAt || !tail || tail.role!=="assistant" || tail.delivery!=="accepted" || !tail.proposal || !tail.at) return;
  const reverse = [...row.history].reverse();
  const lastInbound=reverse.findIndex(turn=>turn.role==="user");
  const current = reverse.slice(0,lastInbound<0?undefined:lastInbound);
  const prompts = current.filter(turn => turn.mode !== "reconnect" && turn.proposal?.end === "anything_else").length;
  if (finished(row)) return;
  if (tail.proposal.step===10) return {mode:"repair",key:tail.key+":incomplete-journey",inputs:[]};
  if (tail.proposal.step === 8 && tail.proposal.areas.length && !row.fields.plan &&
      (!tail.proposal.cards.includes("portal") || !/\?(?:\s*Just curious)?[^\p{L}\p{N}]*$/iu.test(tail.content))) {
    if (now - tail.at < interval) return;
    return {mode:"repair", key:tail.key+":missing-area-step", inputs:[]};
  }
  if (now-tail.at<(tail.proposal.end==="task" && tail.mode!=="nudge"?120_000:interval)) return;
  if (prompts>=3) return {mode:"close",key:tail.key+":closed",inputs:[]};
  const mode = tail.mode==="reconnect" || tail.mode==="anything_else" ? "anything_else" :
    tail.mode==="nudge" ? (prompts ? "anything_else" : "reconnect") : "nudge";
  return {mode,key:`${tail.key}:${mode}:${prompts}`,inputs:[]};
}

export function finished(row: Thread) {
  if (row.handoff || state(row).closedAt) return true;
  if (state(row).pending.length) return false;
  const stages = row.history.filter(t=>t.delivery==="accepted" && t.proposal);
  const assessment = stages.findIndex(t=>t.proposal!.cards.includes("assessment"));
  const score = stages.findIndex((t,i)=>i>assessment && t.proposal!.score!==null &&
    (t.proposal!.score===100?t.proposal!.cards.includes("application"):
      t.proposal!.step===8&&t.proposal!.areas.length>0&&t.proposal!.cards.includes("portal")&&t.proposal!.end==="question"));
  const live = stages.findIndex((t,i)=>i>score && t.proposal!.end==="anything_else" &&
    t.proposal!.cards.includes("portal")&&t.proposal!.cards.includes("live"));
  return assessment>=0 && score>assessment && live>score && stages.at(-1)?.proposal?.step===10;
}

