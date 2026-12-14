import {followUp} from "./follow-up.ts";
import {legacy} from "./legacy.ts";
import {recover} from "./recovery.ts";
import {ask} from "./ask.ts";
import {check} from "./checker.ts";
import {deliverOnce} from "./send.ts";
import {alert,change,get,patchState} from "./store.ts";
import {insideWindow} from "./safety.ts";
import {due} from "./timer.ts";
import {state} from "./types.ts";

export async function core(contact:string, recoveryOnly=false) {
  const stored=await get(contact);
  let row=stored && legacy(stored);
  if (!row || row.handoff || !row.last_inbound_at) return;
  const action=due(row,Date.now());
  if (!action) return;
  if (!insideWindow(row)) return alert(row,action.key,"Dot conversation is past the Instagram reply window.");
  if (action.mode==="close") return change(row,{fields:patchState(row,{closedAt:Date.now()})});
  if (action.mode==="reply") {
    const plan=followUp(row);
    if (plan && state(row).followUpEvent!==action.key) {
      const saved=await change(row,{fields:{...patchState(row,{followUpEvent:action.key}),...plan}});
      if (!saved) return;
      row=legacy(saved);
    }
  }
  const lookupFailed=action.mode==="reply" && state(row).lookup?.status==="unavailable" &&
    row.history.some(turn=>action.inputs.includes(turn.key??"") && /\[(?:email|private identifier|lead ID)\]/i.test(turn.content));
  let rejection="draft_unavailable";
  if (!recoveryOnly && !lookupFailed) for (const attempt of [0,1]) {
    let proposal;
    try {
      proposal=check(await ask(row,action,attempt,attempt?rejection:undefined),row,action);
    } catch {
      rejection="draft_unavailable";
      await alert(row,action.key+":draft","A Dot draft crashed. Dot is trying the backup.");
      continue;
    }
    if (typeof proposal==="string") {rejection=proposal;continue;}
    if (proposal.wait) return;
    return deliverOnce(row,action,proposal);
  }
  await alert(row,action.key+(lookupFailed?":lookup":":recovery"),lookupFailed ? "PREPHUB lookup unavailable." :
    "Dot recovery started after: "+rejection);
  const fallback=check(recover(row,action),row,action);
  if (typeof fallback!=="string" && !fallback.wait) return deliverOnce(row,action,fallback);
}

