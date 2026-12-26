// Pre-approved: send the meet link, once per person, as soon as there are times they can book.
// The lender mark is made in the Manager or on the BDM board. Until times are open, it simply waits.
const STARTED = "2026-12-26T08:00:00Z"; // pre-approvals before this never get a link
const link = () => Array.from(crypto.getRandomValues(new Uint8Array(7)), (x) => x.toString(16).padStart(2, "0")).join("");

export async function invite({ db, take, e164, say, open }: any) {
  const marks = take(await db.from("prephub_workflow_events").select("lead_id").eq("event_type", "manager_lender_preapproval")
    .gte("created_at", STARTED).order("created_at", { ascending: false }).limit(200));
  const had = new Set(take(await db.from("meet_invites").select("lead_id")).map((x: any) => x.lead_id));
  let sent = 0, waiting = 0;
  for (const lead of new Set<string>(marks.map((m: any) => m.lead_id))) if (!had.has(lead)) try {
    let p = take(await db.from("dpa_ready_people").select("*").eq("lead_id", lead).limit(1).maybeSingle());
    if (!p) {
      const l = take(await db.from("prephub_leads").select("id,first_name,phone,email").eq("id", lead).single());
      p = take(await db.from("dpa_ready_people").insert({ token: link(), lead_id: lead, first_name: l.first_name, phone: l.phone, email: l.email, state: "FL", can_call: false, can_text: false, can_email: false }).select("*").single());
    }
    if (!(await open(p))) { waiting++; continue; }
    p.can_text = !!take(await db.rpc("doug_booking_sms_allowed", { p_lead: lead, p_phone: e164(p.phone) })); // checked at the moment of sending
    take(await db.from("dpa_ready_people").update({ can_text: p.can_text }).eq("id", p.id).select("id"));
    const mine = take(await db.from("meet_invites").upsert({ lead_id: lead }, { onConflict: "lead_id", ignoreDuplicates: true }).select("lead_id"));
    if (!mine.length) continue;
    await say.invite(p); sent++;
  } catch (e) { console.error("meet invite", e instanceof Error ? e.message : e); }
  return { sent, waiting };
}
