import {verifyDotAttribution} from "../_shared/dot-attribution.mjs";
import { createClient } from "npm:@supabase/supabase-js@2.112.3";
import { MONTHLY_PHOTO, MONTHLY_SITE, readMonthlyInvite } from "../_shared/prephub-monthly-live.ts";
import { signedOptOut } from "../_shared/webinar-email.ts";
import { nextPrepHubWebinar } from "../../../manager/prephub-webinar-schedule.mjs";
import { liveCalendar, renderLivePiece } from "../../../webinar/prephub-live/templates.mjs";

const key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const db=createClient(Deno.env.get("SUPABASE_URL")!,key,{auth:{persistSession:false}});
const headers={"Access-Control-Allow-Origin":MONTHLY_SITE,"Access-Control-Allow-Methods":"GET,POST,OPTIONS",
  "Access-Control-Allow-Headers":"content-type","Cache-Control":"no-store"};
const send=(data:unknown,status=200)=>Response.json(data,{headers,status});
const check=(result:any)=>{if(result.error)throw Error("PREPHUB Live storage unavailable");return result.data;};
const clean=(input:unknown,length:number)=>typeof input==="string"?input.trim().slice(0,length):"";
const route="/functions/v1/prephub-live-registration";

async function liveRoom() {
  const settings=check(await db.from("prephub_autopilot_settings").select("intro_webinar").single());
  const id=settings?.intro_webinar;
  if(!id)return null;
  const room=check(await db.from("webinar_live_rooms").select("invite_key").eq("webinar_id",id).maybeSingle());
  return room?.invite_key?{id,join:MONTHLY_SITE+"/webinar/live/?id="+encodeURIComponent(id)+"#invite="+encodeURIComponent(room.invite_key)}:null;
}

async function publicRegistration(req:Request,body:any) {
  const event=nextPrepHubWebinar();
  if(body.action==="public_details")return send({event,photo:MONTHLY_PHOTO,publicRegistration:true});
  if(Number(body.event)!==event)return send({error:"The session date changed. Refresh the page to see the current webinar."},409);
  const first=clean(body.firstName,81),email=clean(body.email,255).toLowerCase();
  if(!first||first.length>80||email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    return send({error:"Enter your first name and a valid email address."},400);
  const rawPhone=clean(body.phone,31);
  const phone=rawPhone.replace(/\D/g,"").replace(/^1(?=\d{10}$)/,"");
  if(rawPhone.length>30||!/^[+0-9(). -]+$/.test(rawPhone)||!/^[2-9]\d{2}[2-9]\d{6}$/.test(phone))
    return send({error:"Enter a valid 10-digit phone number."},400);
  const room=await liveRoom();
  if(!room)return send({error:"The live room is not ready yet. Please try again."},503);
  const ip=(req.headers.get("cf-connecting-ip")||req.headers.get("x-real-ip")||req.headers.get("x-forwarded-for")?.split(",").at(-1)||"unknown").trim();
  const hashed=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(key+"|"+ip));
  const visitor=Array.from(new Uint8Array(hashed),byte=>byte.toString(16).padStart(2,"0")).join("");
  const registration=check(await db.rpc("reserve_public_prephub_live_with_phone",{
    p_webinar:room.id,p_event:new Date(event).toISOString(),p_email:email,p_first:first,p_question:clean(body.question,500),
    p_instagram:body.source==="instagram",p_visitor:visitor,p_phone:"+1"+phone
  }));
  if(registration.error==="registration_limit")return send({error:"Too many registrations. Please try again later."},429);
  if(registration.error)return send({error:"That registration could not be saved."},400);
  if (!registration.duplicate) {
    const dotAttribution=await verifyDotAttribution({
      token:body.dot_attribution,purpose:"registration",secret:Deno.env.get("DOT_IG_ATTRIBUTION_SECRET")
    });
    if(dotAttribution) {
      const result=await db.rpc("dot_record_contact_event",{
        p_contact:dotAttribution.contact,p_kind:"registration",p_source:registration.id,
      });
      if(result.error)console.warn("Dot registration attribution could not be recorded");
    }
  }
  const calendar=liveCalendar(event).calendar;
  const resend=Deno.env.get("RESEND_API_KEY");
  const suppressed=check(await db.from("prephub_email_suppressions").select("email").eq("email",email).maybeSingle());
  let emailSent=false;
  if(resend&&!suppressed&&!registration.duplicate){
    try {
      const publisher=check(await db.from("prephub_publisher_settings").select("mailing_address").eq("id",true).single());
      const unsubscribe=new URL(Deno.env.get("SUPABASE_URL")+"/functions/v1/webinar-public");
      unsubscribe.search=new URLSearchParams({action:"unsubscribe",email,sig:await signedOptOut(email,key)}).toString();
      const mail=renderLivePiece("confirmation",{event,first,join:room.join,calendar,
        unsubscribe:unsubscribe.href,photo:MONTHLY_PHOTO,address:publisher.mailing_address,publicRegistration:true});
      const response=await fetch("https://api.resend.com/emails",{method:"POST",signal:AbortSignal.timeout(8000),
        headers:{Authorization:"Bearer "+resend,"Content-Type":"application/json","Idempotency-Key":"monthly-live-confirmation/"+registration.id},
        body:JSON.stringify({from:Deno.env.get("RESEND_FROM_EMAIL")||"DPA Help Center <ready@mail.dpahelpcenter.com>",
          to:[email],subject:mail.subject,html:mail.html})});
      if(response.ok){
        emailSent=true;
        const receipt=await response.json();
        if(registration.lead_id)await db.from("lead_communications").insert({lead_id:registration.lead_id,
          provider:"resend",provider_message_id:receipt.id,channel:"email",direction:"outbound",
          template_key:"prephub_live_confirmed",subject:mail.subject,status:"sent",metadata:{registration_id:registration.id}});
      }
    }catch{console.warn("Public PREPHUB Live confirmation email unavailable");}
  }
  return send({event,first,join:room.join,calendar,emailSent,photo:MONTHLY_PHOTO,publicRegistration:true});
}

Deno.serve(async req=>{
  if(req.method==="OPTIONS")return new Response(null,{headers});
  const url=new URL(req.url);
  try {
    const body=req.method==="POST"?await req.json():{};
    if(req.method==="POST"&&body.action==="publish_photo"){
      const secret=check(await db.rpc("prephub_autopilot_secret"));
      if(!secret||req.headers.get("x-worker-secret")!==secret)return send({error:"Unauthorized"},401);
      const photo=await fetch(MONTHLY_SITE+"/webinar/prephub-live/doug.jpg",{signal:AbortSignal.timeout(8000)});
      if(!photo.ok||!photo.headers.get("content-type")?.includes("image/jpeg"))return send({error:"Published headshot unavailable"},503);
      const image=await photo.arrayBuffer();
      if(image.byteLength>204800)return send({error:"Headshot too large"},400);
      check(await db.storage.from("prephub-live-brand").upload("doug.jpg",image,{contentType:"image/jpeg",upsert:true,cacheControl:"3600"}));
      return send({ok:true,photo:MONTHLY_PHOTO});
    }

    if(req.method==="POST"&&["public_details","public_register"].includes(body.action))return await publicRegistration(req,body);
    const token=clean(req.method==="GET"?url.searchParams.get("invite"):body.invite,150);
    const invite=await readMonthlyInvite(token,key);
    if(!invite)return send({error:"This PREPHUB Live invitation is no longer available."},404);
    if(req.method==="GET"&&url.searchParams.get("action")==="calendar"){
      const {calendar}=liveCalendar(invite.event);
      return new Response(decodeURIComponent(calendar.split(",")[1]),{headers:{...headers,
        "Content-Type":"text/calendar; charset=utf-8","Content-Disposition":"attachment; filename=prephub-live.ics"}});
    }
    const lead=check(await db.from("prephub_autopilot_snapshot").select("id,first_name,email,phone,nurture_track,nurture_state,archived_at,deleted_at,purging_at")
      .eq("id",invite.lead).maybeSingle());
    if(!lead||lead.nurture_track!=="prephub"||lead.archived_at||lead.deleted_at||lead.purging_at)
      return send({error:"This PREPHUB Live invitation is no longer available."},404);
    if(body.action==="details")return send({first:lead.first_name,email:lead.email,phone:lead.phone,event:invite.event,photo:MONTHLY_PHOTO});
    if(req.method!=="POST"||body.action!=="register")return send({error:"Invalid request."},400);
    if(clean(body.email,254).toLowerCase()!==lead.email.toLowerCase())return send({error:"Use the email address on your invitation."},400);

    const {intro_webinar}=check(await db.from("prephub_autopilot_settings").select("intro_webinar").single());
    const room=check(await db.from("webinar_live_rooms").select("invite_key").eq("webinar_id",intro_webinar).maybeSingle());
    if(!room?.invite_key)return send({error:"The live room is not ready yet. Please try again."},503);
    const registration=check(await db.rpc("reserve_monthly_prephub_live",{p_webinar:intro_webinar,p_lead:lead.id,
      p_event:new Date(invite.event).toISOString(),p_question:clean(body.question,500),p_sms:body.smsConsent===true&&!!lead.phone}));
    if(!registration.duplicate&&body.smsConsent===true&&lead.phone&&invite.event>Date.now()) {
      const cadence=check(await db.from("prephub_autopilot_leads").select("stage").eq("lead_id",lead.id).maybeSingle());
      if(cadence) await db.from("prephub_autopilot_jobs").upsert({
        lead_id:lead.id,step_key:"webinar-live-confirmed-"+new Date(invite.event).toISOString().slice(0,10)+"-sms",
        stage:cadence.stage,channel:"sms",video_slot:"prephub_live",due_at:new Date().toISOString(),
        expires_at:new Date(invite.event).toISOString()
      },{onConflict:"lead_id,step_key",ignoreDuplicates:true});
    }
    const join=MONTHLY_SITE+"/webinar/live/?id="+encodeURIComponent(intro_webinar)+"#invite="+encodeURIComponent(room.invite_key);
    const calendar=Deno.env.get("SUPABASE_URL")+route+"?action=calendar&invite="+encodeURIComponent(token);
    const recorded=check(await db.from("lead_communications").select("id").eq("provider","resend")
      .eq("template_key","prephub_live_confirmed").eq("metadata->>registration_id",registration.id).limit(1).maybeSingle());
    let emailSent=!!recorded;
    const resend=Deno.env.get("RESEND_API_KEY");
    const publisher=check(await db.from("prephub_publisher_settings").select("business_name,mailing_address").eq("id",true).single());
    if(resend&&!emailSent) {
      const unsubscribe=new URL(Deno.env.get("SUPABASE_URL")+"/functions/v1/webinar-public");
      unsubscribe.search=new URLSearchParams({action:"unsubscribe",email:lead.email,sig:await signedOptOut(lead.email,key)}).toString();
      const mail=renderLivePiece("confirmation",{event:invite.event,first:lead.first_name,state:lead.nurture_state,
        join,calendar,unsubscribe:unsubscribe.href,photo:MONTHLY_PHOTO,address:publisher.mailing_address});
      const response=await fetch("https://api.resend.com/emails",{method:"POST",signal:AbortSignal.timeout(8000),
        headers:{Authorization:"Bearer "+resend,"Content-Type":"application/json","Idempotency-Key":"monthly-live-confirmation/"+registration.id},
        body:JSON.stringify({from:"DPA Help Center <ready@mail.dpahelpcenter.com>",to:[lead.email],subject:mail.subject,html:mail.html})});
      if(response.ok) {
        const delivered=await response.json();
        await db.from("lead_communications").insert({lead_id:lead.id,provider:"resend",provider_message_id:delivered.id,
          channel:"email",direction:"outbound",template_key:"prephub_live_confirmed",subject:mail.subject,status:"sent",
          metadata:{registration_id:registration.id}});
        emailSent=true;
      }
    }
    return send({event:invite.event,first:lead.first_name,join,calendar,emailSent,photo:MONTHLY_PHOTO});
  }catch{
    return send({error:"We could not complete that request. Please try again."},503);
  }
});
