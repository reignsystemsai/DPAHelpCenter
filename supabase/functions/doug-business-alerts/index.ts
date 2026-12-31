import { approvalRcsConfig } from "../_shared/approval-rcs.mjs";

const TABLE = "doug_business_alerts";
const OWNER = "+16892828783";
const BUSINESS_LINE = "+16892681400";
const KINDS = new Set(["completed", "blocked", "failed", "approval_needed", "hot_lead", "phil_reply", "reminder"]);
const FIELDS = "event_key,kind,source,summary,next_step,sms_status,created_at";

function reply(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "cache-control": "private, no-store" } });
}

function allowed(value: string, secret: string) {
  if (!secret || value.length !== secret.length) return false;
  let diff = 0;
  for (let i = 0; i < value.length; i++) diff |= value.charCodeAt(i) ^ secret.charCodeAt(i);
  return diff === 0;
}

function line(input: unknown, max: number) {
  if (typeof input !== "string") return "";
  return input.replace(/\s+/g, " ").trim().slice(0, max);
}

Deno.serve(async (request) => {
  const read = request.method === "GET";
  if (!read && request.method !== "POST") return reply({ error: "method_not_allowed" }, 405);
  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return reply({ error: "storage_unavailable" }, 503);

  function database(path: string, init: RequestInit = {}) {
    return fetch(url + "/rest/v1/" + path, {
      ...init,
      headers: {
        apikey: serviceKey!, authorization: "Bearer " + serviceKey,
        "content-type": "application/json", ...init.headers,
      },
      signal: AbortSignal.timeout(5_000),
    });
  }

  async function smsConfig() {
    // Wait for PostgREST's parsed boolean rather than comparing its promise.
    const enabled = Deno.env.get("BUSINESS_ALERTS_SMS_ENABLED") === "true" ||
      await database("rpc/prephub_doug_alert_sms_enabled", { method: "POST", body: "{}" })
        .then(async (response) => response.ok && (await response.json()) === true).catch(() => false);
    const optedIn = enabled && await database("rpc/prephub_audit_owner_sms_allowed", { method: "POST", body: "{}" })
      .then(async (response) => response.ok && (await response.json()) === true).catch(() => false);
    const config = optedIn ? await database("rpc/prephub_sms_config", { method: "POST", body: "{}" })
      .then((response) => response.ok ? response.json() : null).catch(() => null) : null;
    const account = config?.account?.trim() || Deno.env.get("TWILIO_ACCOUNT_SID")?.trim() || "";
    const service = Deno.env.get("TWILIO_MESSAGING_SERVICE_SID")?.trim() || config?.service?.trim() || "";
    const token = Deno.env.get("TWILIO_AUTH_TOKEN")?.trim() ?? "";
    const ready = optedIn && /^AC[0-9a-f]{32}$/i.test(account) &&
      /^MG[0-9a-f]{32}$/i.test(service) && Boolean(token);
    return { enabled, optedIn, account, service, token, ready };
  }

  try {
    const presentedKey = request.headers.get("x-business-alerts-key") ?? "";
    const secret = Deno.env.get(read ? "BUSINESS_ALERTS_READ_KEY" : "BUSINESS_ALERTS_INGEST_KEY") ?? "";
    const contactsKey = read ? "" : request.headers.get("x-contacts-sync-key") ?? "";
    if (contactsKey) {
      if (!/^[A-Za-z0-9_-]{43}$/.test(contactsKey)) return reply({ error: "unauthorized" }, 401);
      const verified = await database("rpc/prephub_contacts_notice_key_allowed", {
        method: "POST", body: JSON.stringify({ p_key: contactsKey }),
      });
      if (!verified.ok) return reply({ error: "authorization_unavailable" }, 503);
      if (await verified.json() !== true) return reply({ error: "unauthorized" }, 401);
    } else if (!allowed(presentedKey, secret)) {
      if (!/^[A-Za-z0-9_-]{43}$/.test(presentedKey)) return reply({ error: "unauthorized" }, 401);
      const verified = await database("rpc/prephub_doug_alert_key_allowed", {
        method: "POST", body: JSON.stringify({ p_read: read, p_key: presentedKey }),
      });
      if (!verified.ok) return reply({ error: "authorization_unavailable" }, 503);
      if (await verified.json() !== true) return reply({ error: "unauthorized" }, 401);
    }
    if (read) {
      const [response, counts] = await Promise.all([
        database(TABLE + "?select=" + FIELDS + "&order=created_at.desc&limit=25"),
        database("rpc/prephub_intake_business_counts", { method: "POST", body: "{}" }).catch(() => null),
      ]);
      if (!response.ok) return reply({ error: "storage_unavailable" }, 502);
      return reply({ alerts: await response.json(), intake_metrics: counts?.ok ? await counts.json() : null });
    }

    const raw = await request.text();
    if (raw.length > 4_000) return reply({ error: "payload_too_large" }, 413);
    let input;
    try { input = JSON.parse(raw); } catch { return reply({ error: "invalid_event" }, 400); }
    if (contactsKey) {
      if (input?.action !== "contacts_imported" || !Number.isInteger(input.count) || input.count < 1)
        return reply({ error: "invalid_event" }, 400);
      input = {
        kind: "completed", source: "Helix Release", event_key: "helix-release:google-contacts",
        summary: `Google Contacts is connected. ${input.count} contacts are now in Lifestyle 6.`,
        next_step: "Open Contacts: https://lifestylesix.com/manager#google-contacts", urgency: "owner_requested",
      };
    }
    if (input?.action === "approval_dispatch_check") return reply({ ready: true });
    if (input?.action === "owner_sms_check") {
      const { enabled, optedIn, account, service, token, ready } = await smsConfig();
      let providerReady = false;
      if (ready) {
        const response = await fetch("https://messaging.twilio.com/v1/Services/" + service + "/PhoneNumbers", {
          headers: { authorization: "Basic " + btoa(account + ":" + token) },
          redirect: "error", signal: AbortSignal.timeout(7000),
        }).catch(() => null);
        const data = response?.ok ? await response.json().catch(() => null) : null;
        providerReady = data?.phone_numbers?.some((sender: { phone_number: string }) =>
          sender.phone_number === BUSINESS_LINE) === true;
      }
      return reply({ enabled, owner_opted_in: optedIn, credentials_ready: ready, provider_ready: providerReady });
    }
    const daily = input?.action === "daily_status";
    let kind = input?.kind;
    let event_key = line(input?.event_key, 160);
    let source = line(input?.source, 60);
    let summary = line(input?.summary, 240);
    let next_step = line(input?.next_step, 160);

    if (daily) {
      const response = await database("rpc/prephub_doug_daily_status", { method: "POST", body: "{}" });
      if (!response.ok) return reply({ error: "storage_unavailable" }, 502);
      const status = await response.json();
      if (!status) return reply({ log: "outside_daily_window" });
      kind = "daily_status";
      event_key = "daily-status:" + status.day;
      source = "Lifestyle 6";
      summary = `Daily status: ${status.completed} completed, ${status.blocked} blocked or failed, ${status.decisions} decision requests, ${status.leads} hot leads, ${status.partner} partner replies.`;
      next_step = "Review current items in Business Alerts.";
    } else if (!KINDS.has(kind) || !/^[a-zA-Z0-9:_-]{1,160}$/.test(event_key) ||
        event_key.startsWith("daily-status:") || !source || !summary || !next_step) {
      return reply({ error: "invalid_event" }, 400);
    }

    const approvalLink = kind === "approval_needed" && input.urgency === "critical" && source === "Doug Approvals" &&
      /^doug-approval:[a-f0-9-]{36}:initial$/.test(event_key) &&
      /^https:\/\/(?:www[.]dpahelpcenter[.]com\/a\/#|lifestylesix[.]com\/a\/)[A-Za-z0-9_-]{22}$/.test(input.approval_link ?? "")
      ? String(input.approval_link) : "";
    const approvalDone = kind === "completed" && source === "Doug Approvals" &&
      /^doug-approval:[a-f0-9-]{36}:completion$/.test(event_key);
    const ownerRelease = kind === "completed" && source === "Helix Release" &&
      /^helix-release:(google-contacts|voice-memos|daisy-handoff|prephub-auditor|render-builder|helix-lifestyle-fix)$/.test(event_key);
    const helixPreviewVerified = !contactsKey && kind === "completed" && source === "Helix Release" &&
      event_key === "helix-release:render-preview-verified" && summary === "Helix works: YES";
    // Monthly live webinar: text Doug once, 7 days out, to have slides, giveaway, links and talk track ready.
    const webinarPrep = !contactsKey && kind === "reminder" && source === "Calendar" &&
      /^webinar-prep:[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(event_key);
    if (kind === "reminder" && !webinarPrep) return reply({ error: "invalid_event" }, 400);
    let shouldText = webinarPrep || input.urgency === "owner_requested" && (ownerRelease || helixPreviewVerified);
    // Something broke: text Doug right away. If the text will not go, Daisy's voice calls him.
    const crash = !contactsKey && kind === "failed" && input.urgency === "critical" &&
      (source === "Crash Watch" && /^crash:[a-z_]{3,40}:[0-9]{12}$/.test(event_key) ||
        source === "PREPHUB Intake" && /^prephub-intake-failed:[0-9a-f]{28}$/.test(event_key));
    if (crash) shouldText = true;
    // A client Daisy can't call, one who is DPA ready and picked no time, or one who asked for a person and nobody picked up: Doug makes that call, so he is texted.
    if (!contactsKey && kind === "hot_lead" && source === "Daisy" && input.urgency === "critical" &&
        /^(?:prep-person:[0-9a-f-]{36}:[0-9]{10}|(?:prep-ready|welcome-call-missed-transfer|inbound-missed-transfer|inbound-message):[0-9a-f-]{36})$/.test(event_key)) shouldText = true;
    const dotAlarm = /^dot-qc-alarm:[0-9]{1,16}$/.test(event_key);
    if (dotAlarm) {
      if (contactsKey || kind !== "failed" || source !== "Dot QC Watch") return reply({ error: "invalid_event" }, 400);
      const verified = await database("rpc/dot_qc_alarm_message", {
        method: "POST", body: JSON.stringify({ p_event: event_key }),
      });
      if (!verified.ok) return reply({ error: "qc_state_unavailable" }, 503);
      const alarm = await verified.json();
      if (!alarm?.summary || !/^https:\/\/app[.]manychat[.]com\/fb3752972\/chat\/[0-9]{1,16}$/.test(alarm.url)) {
        return reply({ error: "invalid_event" }, 400);
      }
      summary = alarm.summary;
      next_step = alarm.url;
      shouldText = true;
    }
    if (approvalLink || approvalDone) {
      const verified = await database("rpc/doug_approval_alert_allowed", {
        method: "POST", body: JSON.stringify({ p_event: event_key, p_token: approvalLink ? approvalLink.slice(-22) : null }),
      });
      if (!verified.ok) return reply({ error: "approval_state_unavailable" }, 503);
      shouldText = await verified.json() === true;
    }
    const inserted = await database(TABLE + "?on_conflict=event_key", {
      method: "POST", headers: { prefer: "resolution=ignore-duplicates,return=representation" },
      body: JSON.stringify({ event_key, kind, source, summary, next_step,
        sms_status: shouldText ? "sending" : "logged" }),
    });
    if (!inserted.ok) return reply({ error: "storage_unavailable" }, 502);
    if (!(await inserted.json()).length) {
      const existing = await database(TABLE + "?select=sms_status&event_key=eq." + encodeURIComponent(event_key) + "&limit=1");
      if (!existing.ok) return reply({ error: "delivery_state_unconfirmed" }, 502);
      const rows = await existing.json();
      return reply({ log: "duplicate", event_key, sms_status: rows[0]?.sms_status ?? "uncertain" });
    }
    if (!shouldText) return reply({ log: "recorded", event_key, sms_status: "logged" }, 201);

    let sms_status = "blocked";
    let sms_provider_id = null;
    const { account, service, token, ready } = await smsConfig();
    if (ready) {
      try {
        const approvalSummary = summary.replace(/[^A-Za-z0-9 ,.?!:()/-]/g, "").trim().slice(0, 95) || "Approval requested";
        const rcs = approvalLink ? approvalRcsConfig(await database("rpc/doug_approval_rcs_config", {
          method: "POST", body: "{}",
        }).then((response) => response.ok ? response.json() : null).catch(() => null)) : null;
        const form = rcs ? {
          To: OWNER, MessagingServiceSid: rcs.service, FallbackFrom: BUSINESS_LINE, ContentSid: rcs.content,
          ContentVariables: JSON.stringify({ "1": approvalSummary, "2": approvalLink.slice(-22), "3": approvalLink }),
        } : {
          To: OWNER, From: BUSINESS_LINE, MessagingServiceSid: service,
          Body: approvalLink ? approvalSummary + "\n\nTap to answer YES or NO:\n" + approvalLink :
            approvalDone ? "Done. " + (summary.replace(/[^A-Za-z0-9 ,.?!:()/-]/g, "").trim() || "Job completed").slice(0, 135) :
            helixPreviewVerified ? "Helix works: YES" :
            dotAlarm ? summary + "\n\n" + next_step :
            crash ? "DPA Help Center alert\n\n" + summary + "\n\n" + next_step :
            source + ": " + summary + "\n\n" + next_step + "\n\nReply STOP to opt out.",
        };
        const provider = await fetch("https://api.twilio.com/2010-04-01/Accounts/" + account + "/Messages.json", {
          method: "POST", signal: AbortSignal.timeout(8_000),
          headers: { authorization: "Basic " + btoa(account + ":" + token) },
          body: new URLSearchParams(form as Record<string, string>),
        });
        const result = await provider.json();
        const accepted = provider.ok && (rcs ? /^(SM|MM)[0-9a-f]{32}$/i : /^SM[0-9a-f]{32}$/i).test(result.sid ?? "");
        if (rcs && !provider.ok) console.warn("Twilio rejected an RCS approval request", provider.status, Number(result.code) || null);
        const matchesRecipient = result.to === OWNER || Boolean(rcs && result.to === "rcs:" + OWNER);
        const matchesSender = result.from === BUSINESS_LINE || Boolean(rcs && result.messaging_service_sid === rcs.service &&
          (result.from === rcs.sender || (!result.from && ["accepted", "queued", "scheduled"].includes(result.status))));
        const rejected = ["failed", "undelivered", "canceled"].includes(result.status);
        sms_provider_id = accepted ? result.sid : null;
        sms_status = accepted
          ? rejected ? "failed"
            : matchesRecipient && matchesSender &&
                ["accepted", "scheduled", "queued", "sending", "sent", "delivered"].includes(result.status)
              ? "sent" : "uncertain"
          : provider.ok || provider.status >= 500 ? "uncertain" : "failed";
      } catch { sms_status = "uncertain"; }
    }

    let called = false;
    if (crash && sms_status !== "sent" && account && token) {
      const words = ("Hi Doug, it's Daisy. Something on DPA Help Center needs you. " + summary + " " + next_step).replace(/[<>&]/g, " ");
      const say = '<Say voice="Polly.Joanna-Neural">' + words + "</Say>";
      called = await fetch("https://api.twilio.com/2010-04-01/Accounts/" + account + "/Calls.json", {
        method: "POST", signal: AbortSignal.timeout(8_000), headers: { authorization: "Basic " + btoa(account + ":" + token) },
        body: new URLSearchParams({ To: OWNER, From: BUSINESS_LINE,
          Twiml: '<Response><Pause length="1"/>' + say + '<Pause length="1"/>' + say + "</Response>" }),
      }).then((response) => response.ok).catch(() => false);
    }

    const saved = await database(TABLE + "?event_key=eq." + encodeURIComponent(event_key), {
      method: "PATCH", body: JSON.stringify({ sms_status, sms_provider_id }),
    });
    return reply(
      saved.ok ? { log: "recorded", event_key, sms_status, ...(called ? { called } : {}) } : { error: "delivery_state_unconfirmed", event_key },
      saved.ok ? 201 : 502,
    );
  } catch {
    return reply({ error: "alert_unavailable" }, 502);
  }
});
