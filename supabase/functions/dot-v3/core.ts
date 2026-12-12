import {ask} from "./ask.ts";
import {check} from "./checker.ts";
import {deliverOnce} from "./send.ts";
import {alert,change,get,patchState} from "./store.ts";
import {insideWindow} from "./safety.ts";
import {due} from "./timer.ts";

export async function core(contact:string) {
  const row=await get(contact);
  if (!row || row.handoff || !row.last_inbound_at) return;
  const action=due(row,Date.now());
  if (!action) return;
  if (!insideWindow(row)) return alert(row,action.key,"Dot conversation is past the Instagram reply window.");
  if (action.mode==="close") return change(row,{fields:patchState(row,{closedAt:Date.now()})});
  let rejection="draft_unavailable";
  for (const attempt of [0,1]) {
    try {
      const proposal=check(await ask(row,action,attempt,attempt?rejection:undefined),row,action);
      if (typeof proposal==="string") {rejection=proposal;continue;}
      if (proposal.wait) return;
      if (row.fields.v3?.lookup?.status==="unavailable") await alert(row,action.key+":lookup","PREPHUB lookup unavailable.");
      return await deliverOnce(row,action,proposal);
    } catch { /* Regenerate once if the model could not provide a draft. */ }
  }
  await alert(row,action.key,"Dot's reply did not pass the sheet checker: "+rejection);
}
