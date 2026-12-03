import { nextPrepHubWebinar } from "../../../manager/prephub-webinar-schedule.mjs";

const encode=new TextEncoder();
async function sign(value:string,key:string) {
  const secret=await crypto.subtle.importKey("raw",encode.encode(key),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  return Array.from(new Uint8Array(await crypto.subtle.sign("HMAC",secret,encode.encode(value))),b=>b.toString(16).padStart(2,"0")).join("");
}
export async function monthlyInvite(lead:string,event:number,key:string) {
  const id=lead+"."+event;
  return id+"."+await sign("prephub-live:"+id,key);
}
export async function readMonthlyInvite(token:string,key:string,now=Date.now()) {
  if(!/^[a-f0-9-]{36}\.\d{13}\.[a-f0-9]{64}$/i.test(token)) return null;
  const [lead,ts,signature]=token.split(".");
  const event=Number(ts);
  if(event<now-30*60000||event>now+35*86400000||nextPrepHubWebinar(event-1)!==event) return null;
  const expected=await sign("prephub-live:"+lead+"."+ts,key);
  let difference=0;
  for(let i=0;i<expected.length;i++)difference|=expected.charCodeAt(i)^signature.charCodeAt(i);
  return difference===0?{lead,event}:null;
}
export const MONTHLY_SITE="https://www.dpahelpcenter.com";
export const MONTHLY_PHOTO="https://fklchtsxahepzfzgcqdp.supabase.co/storage/v1/object/public/prephub-live-brand/doug.jpg";
