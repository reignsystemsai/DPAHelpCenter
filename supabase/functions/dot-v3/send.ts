import {state,type Card,type Due,type Proposal,type Thread} from "./types.ts";
import {alert,change,get,patchState} from "./store.ts";
import {insideWindow} from "./safety.ts";
const links: Record<Card,[string,string]> = {
  assessment:["Start assessment","https://www.dpahelpcenter.com/"],
  portal:["Log in to PREPHUB","https://www.dpahelpcenter.com/prephub/"],
  application:["Start application","https://www.dpahelpcenter.com/application/"],
  live:["Save my live spot","https://www.dpahelpcenter.com/webinar/prephub-live/?utm_source=instagram"],
};
async function send(contact:string,p:Proposal) {
  const messages: {type:"text"; text:string; buttons?: {type:"url"; caption:string; url:string}[]}[]=
    p.bubbles.map(text=>({type:"text",text}));
  if (p.cards.length) messages.splice(p.cardAfter,0,{type:"text",text:"Tap below 👇",buttons:p.cards.map(id=>{
    const [caption,url]=links[id]; return {type:"url",caption,url};
  })});
  const response=await fetch("https://api.manychat.com/fb/sending/sendContent",{method:"POST",headers:{
    authorization:"Bearer "+Deno.env.get("MANYCHAT_API_KEY"),"content-type":"application/json",
  },body:JSON.stringify({subscriber_id:Number(contact),data:{version:"v2",content:{type:"instagram",messages,actions:[]}}}),
    signal:AbortSignal.timeout(6000)});
  return response.ok && (await response.json()).status==="success";
}

async function accepted(contact:string, turn:Due, proposal:Proposal, now:number) {
  for (let attempt=0;attempt<3;attempt++) {
    const row=await get(contact);
    if (!row || state(row).claim?.key!==turn.key) return;
    const pending=state(row).pending.filter(key=>!turn.inputs.includes(key));
    const history=[...row.history,{role:"assistant" as const,key:turn.key,event_id:turn.key,step:proposal.step,at:now,content:proposal.bubbles.join("\n\n"),
      proposal,mode:turn.mode,delivery:"accepted" as const}];
    if (await change(row,{history,last_dm_at:new Date(now).toISOString(),handoff:row.handoff||proposal.handoff,
      fields:{...patchState(row,{pending,claim:undefined}),
        ...(proposal.step===9 && state(row).followUpEvent===turn.key ? {
          dot_follow_up_v118:true,dot_status_test_mode:["391446899","1410084545"].includes(contact),
        } : {dot_follow_up_v118:null})}})) return;
  }
  throw Error("acceptance_persistence_failed");
}

export async function deliverOnce(row:Thread,action:Due,proposal:Proposal) {
  if (!await change(row,{fields:patchState(row,{claim:{key:action.key,at:Date.now()}})})) return;
  try {
    const current=await get(row.contact_id);
    if (!current || current.revision!==row.revision+1 || !insideWindow(current)) {
      if (current && state(current).claim?.key===action.key) await change(current,{fields:patchState(current,{claim:undefined})});
      return;
    }
    if (await send(row.contact_id,proposal)) return await accepted(row.contact_id,action,proposal,Date.now());
  } catch { /* Preserve the claim when delivery or persistence is uncertain. */ }
  return alert(row,action.key,"Dot could not verify delivery. Reconcile the ManyChat receipt before retrying.");
}
