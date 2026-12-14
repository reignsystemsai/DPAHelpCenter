import {legacy} from "./legacy.ts";
import {nextLive} from "./live.ts";
import {core} from "./core.ts";
import {lookup} from "./lookup.ts";
import {authorized,cleanName,stableHash,stop,stripPrivate,suppliedName} from "./safety.ts";
import {alert,candidates,change,ensure,get,patchState,reportFailure} from "./store.ts";
import {due} from "./timer.ts";
import {state} from "./types.ts";
import {pilotContact, routePilot} from "./pilot.ts";

const callbackVerifier = Deno.env.get("DOT_CALLBACK_SHA256") ?? "5f6d8a3571c4c8673a3d8e9b89964fa42ecb69a8e3b66e6ab63802d1b90d7dc6";
const sweepVerifier = Deno.env.get("DOT_SWEEP_SHA256") ?? "c8ec40c9ca44b765e67eeebc75f74774db5d1733b047d62afe4b387ef73cc83f";
const empty = () => Response.json({version:"v2",content:{type:"instagram",messages:[],actions:[]}});

async function recoverCrash(id: string, key: string, source: string) {
  await reportFailure(id,key+":crash","Dot "+source+" failed. Recovery is queued.");
  try { await core(id,true); } catch { console.error("dot_v3_recovery_failed"); }
}

async function sweep() {
  const activePilot = await pilotContact();
  for await (const stored of candidates()) {
    if (activePilot === stored.contact_id) continue;
    try {
      const row=legacy(stored), claim=state(row).claim;
      if (claim && Date.now()-claim.at>45_000) {
        await alert(row,claim.key,"Dot still has a delivery awaiting reconciliation.");
      } else if (due(row,Date.now())) await core(row.contact_id);
    } catch {
      console.error("dot_v3_sweep_failed");
      await recoverCrash(stored.contact_id,state(stored).pending[0]??"sweep:"+stored.revision,"conversation sweep");
    }
  }
}

export async function route(request:Request) {
  if (request.method!=="POST") return new Response(null,{status:405});
  const worker = new URL(request.url).pathname.endsWith("/sweep");
  if (!await authorized(request.headers.get(worker?"x-worker-secret":"x-ig-dm-secret")??"",worker?sweepVerifier:callbackVerifier)) {
    return new Response(null,{status:401});
  }
  const raw = await request.text();
  if (new TextEncoder().encode(raw).length>8192) return new Response(null,{status:413});
  let input;
  try {input=JSON.parse(raw);} catch {return new Response(null,{status:400});}
  if (worker) {
    if (input?.mode === "release_probe") {
      return Response.json({active:true,release:"PR #379",scope:"all-contacts"});
    }
    if (input?.mode==="monthly_live_check") {
      const [page,registration]=await Promise.all([
        fetch("https://www.dpahelpcenter.com/webinar/prephub-live/",{signal:AbortSignal.timeout(5000)}),
        fetch((Deno.env.get("SUPABASE_URL")??"")+"/functions/v1/prephub-live-registration",{
          method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action:"public_details"}),
          signal:AbortSignal.timeout(5000)}),
      ]);
      const event=nextLive(new Date()).at;
      const ready=page.ok && registration.ok && /id=["']live-registration["']/.test(await page.text()) &&
        Number((await registration.json()).event)===event;
      return Response.json({ready,event},{status:ready?200:503});
    }
    if (input?.mode!=="sweep") return new Response(null,{status:400});
    try { await sweep(); } catch {
      await reportFailure("sweep","candidates:"+Math.floor(Date.now()/3_600_000),"Dot could not read the sweep queue. The next scheduled run will retry.");
      return Response.json({accepted:false},{status:503});
    }
    return Response.json({accepted:true});
  }
  if (input?.event && input.event!=="inbound") return empty();
  const id=String(input?.contact_id??""), message=String(input?.message_text??"").trim();
  if (!/^\d+$/.test(id)||!Number.isSafeInteger(Number(id))||!message) return new Response(null,{status:400});
  const at=Date.parse(input.inbound_at??"")||Date.now();
  if (at>Date.now()+5_000) return new Response(null,{status:400});
  const fingerprint=await stableHash(id+"\0"+message);
  const providerKey=typeof input.event_id==="string"&&input.event_id.length<=160&&input.event_id;
  const key=providerKey || await stableHash(fingerprint+"\0"+(input.inbound_at ? new Date(at).toISOString() : Math.floor(at/30_000)));
  if (id===await pilotContact()) {
    try {
      return await routePilot(id,message,await stableHash(id+"\0"+key),String(input.first_name??""));
    } catch {
      console.error("dot_pilot_handoff_failed");
      return new Response(null,{status:503});
    }
  }
  try { for (let attempt=0;attempt<3;attempt++) {
    const row=await ensure(id);
    if (row.handoff || row.history.some(t=>t.key===key || (!providerKey&&!input.inbound_at&&
      (t as typeof t & {fingerprint?:string}).fingerprint===fingerprint && Math.abs(at-(t.at??0))<30_000))) return empty();
    const result=stop(message)?undefined:await lookup(id,message);
    const history=[...row.history,{role:"user" as const,key,at,fingerprint,content:stripPrivate(message)}];
    if (!await change(row,{history,handoff:stop(message),last_inbound_at:new Date(Math.max(at,Date.parse(row.last_inbound_at??"")||0)).toISOString(),
      fields:patchState(row,{pending:stop(message)?[]:[...state(row).pending,key],closedAt:undefined,
        firstName:suppliedName(message)??state(row).firstName??cleanName(String(input.first_name??"")),
        ...(result?{lookup:result}:{})})})) continue;
    if (!stop(message)) {
      const job=new Promise(resolve=>setTimeout(resolve,850)).then(async()=>{
        if (state(await get(id)).pending.at(-1)===key) await core(id);
      }).catch(async()=>{
        console.error("dot_v3_inbound_failed");
        await recoverCrash(id,key,"inbound processing");
      });
      const runtime=(globalThis as typeof globalThis & {EdgeRuntime?: {waitUntil(p:Promise<unknown>):void}}).EdgeRuntime;
      if (runtime) runtime.waitUntil(job); else await job;
    }
    return empty();
  }
  } catch {
    await recoverCrash(id,key,"inbound storage");
    return new Response(null,{status:503});
  }
  await reportFailure(id,key+":storage","Dot could not save the inbound message after retrying.");
  return new Response(null,{status:503});
}
Deno.serve(route);

