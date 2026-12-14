import {rest} from "./store.ts";
import type {Lookup} from "./types.ts";

export async function lookup(contact: string, message: string): Promise<Lookup | undefined> {
  const email = message.match(/[\w.%+-]+@[\w.-]+\.[a-z]{2,}/i)?.[0].toLowerCase();
  const phone = message.match(/(?:\+?1[ .-]?)?(?:\(\d{3}\)|\d{3})[ .-]?\d{3}[ .-]?\d{4}/)?.[0].replace(/\D/g,"").slice(-10);
  const leadId = message.match(/\bDPA-[\w-]+\b/i)?.[0].toUpperCase();
  if (!email && !phone && !leadId) return;
  try {
    const result = email
      ? await rest<{readiness_score?: number;areas?: Record<string,string>} | null>("rpc/dot_link_email_owner_pilot","POST",{p_contact:contact,p_email:email,p_handle:null})
      : await rest<{readiness_score?: number;areas?: Record<string,string>} | null>("rpc/dot_lookup_linked_pilot_prephub","POST",{p_contact:contact,p_kind:phone?"phone":"lead_id",p_value:phone??leadId});
    const labels: Record<string,string> = {credit:"credit",income:"income",employment:"job history",taxes:"taxes"};
    if (typeof result?.readiness_score === "number") return {status:"verified",score:result.readiness_score,
      areas:Object.keys(labels).filter(key=>result.areas?.[key]==="missing").map(key=>labels[key])};
    const filters=new URLSearchParams({select:"id,email,phone,lead_id,current_readiness_score",limit:"2",
      "assessment->manychat->>manychat_contact_id":"eq."+contact,archived_at:"is.null",deleted_at:"is.null",purging_at:"is.null"});
    const matches=(await rest<{id:string;email:string;phone:string;lead_id:string;current_readiness_score:number}[]>("prephub_autopilot_snapshot?"+filters))
      .filter(row=>email ? row.email?.trim().toLowerCase()===email : phone ? row.phone?.replace(/\D/g,"").slice(-10)===phone : row.lead_id?.toUpperCase()===leadId);
    if (matches.length!==1) return {status:"sign_in"};
    const [row]=matches;
    const work=await rest<{content?:{credit_inputs?:{prepHubReadiness?:{sections?:Record<string,number|string>}}}}[]>(
      "prephub_credit_workbooks?select=content&lead_id=eq."+encodeURIComponent(row.id)+"&limit=2");
    const parts=work.length===1?work[0].content?.credit_inputs?.prepHubReadiness?.sections:undefined;
    return Number.isInteger(row.current_readiness_score) && parts ? {status:"verified",score:row.current_readiness_score,
      areas:Object.keys(labels).filter(key=>String(parts[key])==="0").map(key=>labels[key])} : {status:"unmatched"};
  } catch { return {status:"unavailable"}; }
}

