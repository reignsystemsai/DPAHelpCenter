import { canBook } from "../_shared/can-book.ts";
import { spaceText } from "../../../manager/text-spacing.mjs";
import {creditBooking,creditEmail,creditHandoff,creditTemplate} from "../_shared/prephub-credit-delivery.mjs";
import {dpaEmailPublisher,dpaUnsubscribeHeaders} from "../_shared/dpa-email-publisher.ts";
import { SMS_SENDER_PHONE, deliveryWindow, localZone } from "../prephub-sms/policy.mjs";
import { ask } from "../daisy-texts/brain.mjs";
import { takeText, talkText, soonMail, movedMessage, missedText, theirWords, readRules, readFormat, settled, answerWords, answerMail, movedText, stuckText } from "../../../manager/call-words.mjs";
import { bookingLink as personalLink } from "../_shared/booking-link.ts";
import { createClient } from "npm:@supabase/supabase-js@2.112.3";
import { AccessToken, TrackSource } from "npm:livekit-server-sdk@2.20.1";

const environment = (key: string) => Deno.env.get(key)?.trim() || "";
const project = environment("SUPABASE_URL");
const secret = environment("SUPABASE_SERVICE_ROLE_KEY");
const admin = createClient(project, secret, { auth: { persistSession: false } });
const website = "https://www.dpahelpcenter.com";
const ownerPhone = "+16892828783";
const defaultSender = "DPA Help Center <ready@mail.dpahelpcenter.com>";
const easternTime = new Intl.DateTimeFormat("en-US", {
  dateStyle: "full", timeStyle: "short", timeZone: "America/New_York",
});
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

async function rpc(client: typeof admin, name: string, args: Record<string, unknown> = {}) {
  const { data, error } = await client.rpc(name, args);
  if (error) throw error;
  return data;
}

type Notice = {
  lead_id: string; token: string; kind: string; email: string; phone: string;
  can_send: boolean; method: "video" | "phone"; slot: string; name?: string | null;
};

function bookingLink(token: string) {
  return website + "/booking/#" + token;
}

async function email(notice: Notice, subject: string, message: string, branded?: {html:string;unsubscribe:string}) {
  const key = environment("RESEND_API_KEY");
  if (!key || !notice.email) return "failed";
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST", signal: AbortSignal.timeout(8000),
    headers: {
      Authorization: "Bearer " + key, "Content-Type": "application/json",
      "Idempotency-Key": "doug-booking/" + notice.lead_id + "/" + notice.kind + (notice.kind !== "invite" && notice.slot ? "/" + Date.parse(notice.slot) : ""),
    },
    body: JSON.stringify({ from: defaultSender, to: [notice.email], subject, text: message,
      ...(branded?{html:branded.html,headers:dpaUnsubscribeHeaders(branded.unsubscribe)}:{}) }),
  });
  return response.ok ? "accepted" : response.status >= 500 ? "uncertain" : "failed";
}

async function textNotice(to: string, message: string) {
  const config = await rpc(admin, "prephub_sms_config");
  const account = config?.account || environment("TWILIO_ACCOUNT_SID"); // same order as the booking alerts that already deliver
  const auth = environment("TWILIO_AUTH_TOKEN");
  const service = environment("TWILIO_MESSAGING_SERVICE_SID") || config?.service;
  if (!/^AC[a-f0-9]{32}$/i.test(account) || !/^MG[a-f0-9]{32}$/i.test(service) || !auth) { console.error("Doug booking text not set up"); return "failed"; }
  const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${account}/Messages.json`, {
    method: "POST", signal: AbortSignal.timeout(8000),
    headers: { Authorization: "Basic " + btoa(account + ":" + auth) },
    body: new URLSearchParams({ To: to, From: SMS_SENDER_PHONE, MessagingServiceSid: service, Body: spaceText(message) }),
  });
  if (!response.ok) {
    console.error("Doug booking text refused", response.status, (await response.json().catch(() => ({}))).code);
    return response.status >= 500 ? "uncertain" : "failed";
  }
  const receipt = await response.json();
  return receipt.to === to && /^SM[a-f0-9]{32}$/i.test(receipt.sid) ? "accepted" : "uncertain";
}

async function sendNotice(notice: Notice) {
  if (!notice.can_send) return "suppressed";
  const link = bookingLink(notice.token);
  if (notice.kind === "invite") {
    const handoff=await creditHandoff(admin,notice.lead_id);
    if(handoff){
      if(!handoff.submitted)return "suppressed";
      const [template,publisher]=await Promise.all([
        creditTemplate(admin,creditBooking,"email"),dpaEmailPublisher(admin,notice.email),
      ]);
      const message=creditEmail(template,{...handoff,booking_url:link},publisher,link);
      return await email(notice,message.subject,message.text,{html:message.html,unsubscribe:publisher.unsubscribeUrl});
    }
    return await email(notice, "Congratulations on completing your application!",
      "Congratulations on completing your application! Next step: meet with your DPA specialist.\n\nBook your live call: " + link);
  }
  const time = easternTime.format(new Date(notice.slot)) + " ET";
  const method = notice.method === "video" ? "Video call" : "Phone call";
  if (notice.kind === "owner_confirmation") {
    const enabled = await rpc(admin, "prephub_audit_owner_sms_allowed");
    if (!enabled) return "suppressed";
    // YES or NO on each booking. If the link can't be made, he still hears about the call.
    const ask = await rpc(admin, "call_watch_token", { p_lead: notice.lead_id }).catch(() => null);
    return await textNotice(ownerPhone, ask ? takeText({ name: notice.name, phone: notice.phone, slot: notice.slot, token: ask }) :
      `DPA Help Center: New call on your calendar.\n\n${notice.name || "Client"}\n${prettyPhone(notice.phone)}\n${time}\n${method}\n\n${website}/manager/#doug-booking`);
  }
  const leadMethod = notice.method === "video" ? "video call" : "phone call";
  const body = `DPA Help Center: Your ${leadMethod} with your DPA specialist is confirmed for ${time}. ${link}`;
  if (await rpc(admin, "doug_booking_sms_allowed", { p_lead: notice.lead_id, p_phone: notice.phone })) {
    const sent = await textNotice(notice.phone, body + " Reply STOP to opt out.");
    if (sent !== "failed") return sent;
  }
  return await email(notice, "Your call with your DPA specialist is confirmed", body);
}

const prettyPhone = (phone: string) => String(phone || "").replace(/^\+1(\d{3})(\d{3})(\d{4})$/, "($1) $2-$3");

// 15 minutes before a call on Doug's calendar: the client (if they opted in to texts) and Doug. Claimed once per call.
async function reminders() {
  const due = await rpc(admin, "doug_booking_reminder_claim") as Notice[];
  await Promise.all(due.map(async call => {
    const time = easternTime.format(new Date(call.slot)) + " ET", kind = call.method === "video" ? "video call" : "phone call";
    const work: Promise<unknown>[] = [];
    if (await rpc(admin, "doug_booking_sms_allowed", { p_lead: call.lead_id, p_phone: call.phone }))
      work.push(textNotice(call.phone, `DPA Help Center: Reminder, your ${kind} with your DPA specialist starts in about 15 minutes. ${time}${call.method === "video" ? " " + bookingLink(call.token) : ""} Reply STOP to opt out.`));
    if (await rpc(admin, "prephub_audit_owner_sms_allowed"))
      work.push(textNotice(ownerPhone, `DPA Help Center: Call in 15 minutes.\n\n${call.name || "Client"}\n${prettyPhone(call.phone)}\n${time}\n${kind}`));
    for (const result of await Promise.allSettled(work)) if (result.status === "rejected") console.error("Doug call reminder failed");
  }));
  return due.length;
}

type InviteText = Pick<Notice,"lead_id"|"token"|"phone"|"can_send"> & {
  zip: string; state: string; timezone: string;
};

async function sendInviteText(notice: InviteText) {
  const finish = (status: string, due?: string) =>
    rpc(admin,"doug_booking_invite_text_result",{p_lead:notice.lead_id,p_status:status,p_due:due || null});
  if(!notice.can_send)return await finish("suppressed");
  const zone=localZone(notice);
  const now=Date.now();
  const due=zone?deliveryWindow(now,zone):null;
  if(due===null)return await finish("suppressed");
  if(due>now)return await finish("queued",new Date(due).toISOString());
  if(!await rpc(admin,"doug_booking_sms_allowed",{p_lead:notice.lead_id,p_phone:notice.phone}))return await finish("suppressed");

  let status="uncertain";
  try {
    status=await textNotice(notice.phone,"DPA Help Center: Congratulations on completing your application! Next step: meet with your DPA specialist. Book your Video call or Phone call: "+bookingLink(notice.token)+" Reply STOP to opt out.");
  } catch { /* A lost provider response must not send the invitation a second time. */ }
  return await finish(status);
}

// Every booked call, Doug's and the team's: YES or NO, the 15-minute email for people without texts, "did you talk?", and a new time when it was missed.
type Watched = { id: string; kind: string; token: string; lead_id: string; who: string; taker: string | null; owner: boolean; name: string; phone: string; email: string; slot: string; answered: boolean; text_ok: boolean; email_ok: boolean; prep?: boolean };
async function clientMail(call: Watched, message: { subject: string; text: string; html: string }) {
  const response = await fetch("https://api.resend.com/emails", { method: "POST", signal: AbortSignal.timeout(8000),
    headers: { Authorization: "Bearer " + environment("RESEND_API_KEY"), "Content-Type": "application/json", "Idempotency-Key": `call-watch/${call.id}/${call.kind}` },
    body: JSON.stringify({ from: defaultSender, reply_to: "info@dpahelpcenter.com", to: [call.email], ...message }) });
  return response.ok ? "accepted" : "failed";
}
async function shortBook(lead: string) {
  const full = await personalLink(lead), code = await rpc(admin, "dpa_book_short_issue", { p_lead: lead, p_token: new URL(full).searchParams.get("t") }).catch(() => null);
  return typeof code === "string" && /^[A-HJ-NP-Z2-9]{6}$/.test(code) ? "dpahelpcenter.com/book?" + code : full;
}
async function watchCalls() {
  const due = await rpc(admin, "call_watch_claim") as Watched[];
  const ownerOk = due.length ? await rpc(admin, "prephub_audit_owner_sms_allowed") : false;
  await Promise.all(due.map(async call => {
    const result: Record<string, string> = {};
    const step = async (name: string, send: () => Promise<string>) => { try { result[name] = await send(); } catch { result[name] = "uncertain"; } };
    const taker = call.taker || ownerPhone;
    if (call.kind === "take" && ownerOk) await step("doug", () => textNotice(ownerPhone, takeText(call)));
    if (call.kind === "talk") await step("taker", () => textNotice(taker, talkText(call)));
    if (call.kind === "soon") await step("client_email", () => clientMail(call, soonMail(call)));
    if (call.kind === "missed" || call.kind === "declined") {
      const score = await admin.from("prephub_leads").select("current_readiness_score,assessment").eq("id", call.lead_id).maybeSingle();
      call.prep = !score.error && !canBook(score.data);
      const message = movedMessage(call, await personalLink(call.lead_id), await shortBook(call.lead_id));
      if (call.text_ok) await step("client_text", () => textNotice(call.phone, message.sms));
      if (call.email_ok) await step("client_email", () => clientMail(call, { subject: message.subject, text: message.text, html: message.html }));
      // Doug hears about every missed call he didn't answer for himself.
      if (call.kind === "missed" && ownerOk && !(call.owner && call.answered)) await step("doug", () => textNotice(ownerPhone, missedText(call, ["client_text", "client_email"].some(k => result[k] === "accepted"))));
    }
    await rpc(admin, "call_watch_result", { p_id: call.id, p_kind: call.kind, p_result: result });
  }));
  return due.length;
}

// "Can't talk, call me tomorrow same time." Answers to our emails and texts that move a call.
// The model only reads what they wrote. The database decides if that time is open, and moves only that person's own call.
type Reply = Watched & { source: string; body: string; said_at: string; mid: string; subject: string; done: string | null; limit: boolean; tries: number };
async function read(call: Pick<Reply, "body" | "said_at" | "slot" | "who">) {
  const words = theirWords(call.body);
  if (!words) return { wants: "other", day: "", time: "" };
  const model = environment("DAISY_TEXT_MODEL") || environment("DAISY_AGENT_MODEL") || "gpt-6.1-sol";
  return settled(await ask({ key: environment("OPENAI_API_KEY"), model, instructions: readRules(call), input: JSON.stringify({ message: words }), format: readFormat }));
}
async function answerReplies() {
  const due = await rpc(admin, "call_reply_claim") as Reply[];
  await Promise.all(due.map(async call => {
    const finish = (outcome: string, words = "", note = "") => rpc(admin, "call_reply_finish", { p_id: call.id, p_outcome: outcome, p_text: words, p_note: note });
    try {
      if (call.limit) return await finish("limit", "", "Five answers in a day. A person should take this one.");
      const said = call.done ? { wants: "move", day: "", time: "" } : await read(call);
      if (said.wants !== "move") return await finish("other");
      const result = call.done ? { moved: true, slot: call.done } : said.time ? await rpc(admin, "call_move", { p_id: call.id, p_day: said.day, p_time: said.time }) : { moved: false };
      if (result.gone) return await finish("other", "", "That call is no longer on the calendar.");
      const words = answerWords(call, result, call.source === "text" ? await shortBook(call.lead_id) : await personalLink(call.lead_id));
      let note = "";
      const email = async () => {
        const thread = call.source === "email" ? { "In-Reply-To": call.mid, References: call.mid } : undefined;
        const sent = await fetch("https://api.resend.com/emails", { method: "POST", signal: AbortSignal.timeout(8000),
          headers: { Authorization: "Bearer " + environment("RESEND_API_KEY"), "Content-Type": "application/json", "Idempotency-Key": "call-move/" + call.id },
          body: JSON.stringify({ from: defaultSender, reply_to: "info@dpahelpcenter.com", to: [call.email], ...answerMail(call, words), ...(thread ? { headers: thread } : {}) }) });
        if (!sent.ok) console.error("Call answer email refused", sent.status);
        return sent.ok;
      };
      if (call.source === "email" && !await email()) note = "The email back did not send.";
      const how = await finish(note ? "error" : result.moved ? "moved" : "asked", words, note);
      if (how === "email_instead") await email(); // They texted, but are not signed up for texts.
      // Bobby hears about it here. Doug gets a fresh YES or NO for the new time.
      if (result.moved && !result.same && !call.owner && call.taker) await textNotice(call.taker, movedText(call, result.slot));
    } catch (error) {
      console.error("Call reply not handled", error instanceof Error ? error.message : "failed");
      // Left open, it is tried again in two minutes. The third miss goes to Doug's phone.
      if (call.tries >= 3) await finish("error", "", "Could not handle this one. It is waiting for a person.").catch(() => {});
    }
  }));
  const stuck = await rpc(admin, "call_reply_stuck") as Array<Record<string, string>>;
  for (const call of stuck) await textNotice(ownerPhone, stuckText(call)).catch(() => console.error("Stuck reply alert not sent"));
  return due.length;
}

async function dispatch() {
  const jobs = await rpc(admin, "doug_booking_claim") as Notice[];
  await Promise.all(jobs.map(async notice => {
    let status = "uncertain";
    try { status = await sendNotice(notice); }
    catch { /* A lost provider receipt must not cause a duplicate message. */ }
    await rpc(admin, "doug_booking_notice_result", {
      p_lead: notice.lead_id, p_kind: notice.kind, p_status: status,
    });
  }));
  const invites=await rpc(admin,"doug_booking_invite_text_claim") as InviteText[];
  await Promise.all(invites.map(sendInviteText));
  await reminders().catch(() => console.error("Doug call reminders unavailable"));
  await answerReplies().catch(error => console.error("Call replies unavailable", error?.message || error));
  await watchCalls().catch(error => console.error("Call watch unavailable", error?.message || error));
  return { processed: jobs.length, invite_texts_processed: invites.length };
}

async function video(room: string, role: "guest" | "owner") {
  const url = environment("LIVEKIT_URL");
  const key = environment("LIVEKIT_API_KEY");
  const apiSecret = environment("LIVEKIT_API_SECRET");
  if (!url.startsWith("wss://") || !key || !apiSecret) return { error: "Video calling is unavailable." };
  const token = new AccessToken(key, apiSecret, { identity: role, name: role === "owner" ? "Doug" : "Guest", ttl: "3m" });
  token.addGrant({
    room: "doug-booking-" + room, roomJoin: true, canPublish: true, canSubscribe: true,
    canPublishData: false, canPublishSources: [TrackSource.CAMERA, TrackSource.MICROPHONE],
  });
  return { url, token: await token.toJwt() };
}

Deno.serve(async request => {
  const origin = request.headers.get("origin");
  const headers = new Headers({ "Cache-Control": "no-store", "Vary": "Origin" });
  if (origin && ![website, "https://dpahelpcenter.com"].includes(origin)) {
    return Response.json({ error: "Origin unavailable." }, { status: 403, headers });
  }
  if (origin) headers.set("Access-Control-Allow-Origin", origin);
  headers.set("Access-Control-Allow-Headers", "authorization,apikey,content-type,x-client-info");
  headers.set("Access-Control-Allow-Methods", "POST,OPTIONS");
  const reply = (body: unknown, status = 200) => Response.json(body, { status, headers });
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (request.method !== "POST") return reply({ error: "Method unavailable." }, 405);
  try {
    const text = await request.text();
    if (text.length > 6000) return reply({ error: "Request is too large." }, 413);
    const body = JSON.parse(text);
    if (body?.action === "dispatch") {
      const candidate = request.headers.get("x-booking-worker");
      if (!candidate || !await rpc(admin, "doug_booking_worker_authorized", { p_secret: candidate })) {
        return reply({ error: "Worker access required." }, 403);
      }
      // A look at how messages are understood. It reads only: nothing is moved and nothing is sent.
      if (Array.isArray(body.read)) return reply({ read: await Promise.all(body.read.slice(0, 12).map(async (m: Reply) => ({ body: m.body, ...await read(m).catch(e => ({ wants: "failed", day: "", time: String(e?.message || e) })) }))) });
      return reply(await dispatch());
    }
    if (body?.action === "host") {
      const authorization = request.headers.get("authorization") || "";
      if (!authorization.startsWith("Bearer ") || !uuid.test(body.booking || "")) {
        return reply({ error: "Sign in to the Manager first." }, 401);
      }
      const client = createClient(project, environment("SUPABASE_ANON_KEY"), {
        global: { headers: { Authorization: authorization } }, auth: { persistSession: false },
      });
      const result = await rpc(client, "doug_booking_owner", { p_action: "join", p_booking: body.booking });
      return reply(result.room ? await video(result.room, "owner") : result);
    }
    if (body?.action === "call") {
      if (!/^[a-f0-9]{48}$/.test(body.token || "")) return reply({ error: "This link is no longer open." }, 400);
      const result = await rpc(admin, "call_watch_answer", { p_token: body.token, p_answer: ["yes", "no"].includes(body.answer) ? body.answer : null });
      return reply(result, result.error ? 404 : 200);
    }
    if (!["list", "book", "join"].includes(body?.action) || !/^[a-f0-9]{48}$/.test(body.token || "")) {
      return reply({ error: "This booking link is unavailable." }, 400);
    }
    if (body.action === "book" && (!Number.isFinite(Date.parse(body.slot)) || !["video", "phone"].includes(body.method))) {
      return reply({ error: "Choose a call time and method." }, 400);
    }
    const qa = await rpc(admin, "prephub_credit_qa_booking", { p_token:body.token,p_action:body.action });
    if (qa) return reply(qa,qa.error?403:200);
    const result = await rpc(admin, "doug_booking_guest", {
      p_token: body.token, p_action: body.action,
      p_slot: body.action === "book" ? new Date(body.slot).toISOString() : null,
      p_method: body.action === "book" ? body.method : null,
    });
    return reply(result.room ? await video(result.room, "guest") : result);
  } catch {
    return reply({ error: "Booking is temporarily unavailable." }, 500);
  }
});
