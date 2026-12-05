import { renderEngagementTargets } from "./engagement-targets.mjs";

const panel=document.querySelector("#view-engagement");
const status=panel.querySelector("[data-engagement-status]");
const metrics=panel.querySelector("[data-engagement-metrics]");
const day=new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",dateStyle:"medium",timeStyle:"short"});
let refreshVersion=0;

const formNumber=value=>value===null||value===undefined?"—":Number(value).toLocaleString("en-US");
const money=(value,currency)=>value==null||!currency?"—":new Intl.NumberFormat("en-US",{style:"currency",currency}).format(Number(value));
const percent=value=>value==null?"—":formNumber(value)+"%";
const ratio=(amount,total)=>Number(total)>0?Math.round(Number(amount)*1000/Number(total))/10:null;

function table(name,rows,empty){
 const body=panel.querySelector("[data-engagement-"+name+"]");
 body.replaceChildren();
 if(!rows.length){
  const cell=body.insertRow().insertCell();
  cell.colSpan=body.closest("table").tHead.rows[0].cells.length;
  cell.textContent=empty;
  return;
 }
 for(const cells of rows){
  const line=body.insertRow();
  for(const text of cells)line.insertCell().textContent=text??"—";
 }
}

function show(report){
 const messages=report.messages||[];
 const sum=(key,channel)=>messages.filter(m=>m.channel===channel).reduce((total,m)=>total+Number(m[key]||0),0);
 const values=[
  ["New leads",report.leads],["Engaged leads",report.engaged],["Contacted within 5 minutes",report.contacted_within_five],
  ["Past 5 minutes, no contact logged",report.no_contact_after_five],["Reached 100% in period",report.ready],
  ["Applications submitted",report.applications],["Emails delivered",sum("delivered","email")],
  ["Texts delivered",sum("delivered","sms")],["Calls placed",report.calls?.placed],
  ["Call answer rate",percent(ratio(report.calls?.answered,report.calls?.placed))],["Transfers",report.calls?.transfers],
  ["Average call seconds",report.calls?.mean_seconds],["Webinar plays",report.webinar?.plays],
  ["Average webinar watched",percent(report.webinar?.avg_percent)],
  ["Median last second on incomplete sessions",report.webinar?.median_incomplete_second],
  ["Webinar sessions with a CTA click",report.webinar?.recorded_cta_clicks],
  ["Leads seen in PREPHUB",report.prep_logins],["ManyChat requests with a lead",report.manychat?.lead_requests],
  ["ManyChat request errors",report.manychat?.errors]
 ];
 metrics.replaceChildren();
 for(const [label,value] of values){
  const row=document.createElement("div"),term=document.createElement("dt"),count=document.createElement("dd");
  term.textContent=label;
  count.textContent=typeof value==="string"?value:formNumber(value);
  row.append(term,count);metrics.append(row);
 }
 panel.querySelector("[data-engagement-source]").textContent=
  (report.meta_connected?"Meta Ads Insights and Manager records.":"Meta Ads spend is unavailable until the account is connected. Lead totals come from Manager.")+
  " Instagram inbox activity is unavailable. Hourly and multi-day unique reach are omitted where Meta does not report a comparable total.";
 table("ads",(report.ad_rows||[]).map(ad=>[
  ad.campaign_name||ad.campaign,ad.ad_name||ad.ad,money(ad.spend,ad.currency),formNumber(ad.reach),percent(ad.ctr),money(ad.cpc,ad.currency),
  formNumber(ad.leads),money(ad.cpl,ad.currency),formNumber(ad.engaged),money(ad.cost_engaged,ad.currency),
  formNumber(ad.ready),money(ad.cost_ready,ad.currency),formNumber(ad.applications),money(ad.cost_application,ad.currency)
 ]),"No attribution or paid activity in this period.");
 table("messages",messages.map(m=>[m.channel,m.template_key,formNumber(m.sent),formNumber(m.delivered),formNumber(m.opened),
  formNumber(m.clicked),formNumber(m.replies),formNumber(m.unsubscribe),formNumber(m.failures)]),"No contact events in this period.");
 table("stalls",(report.prep_stalls||[]).map(s=>[s.section,s.stall,formNumber(s.leads)]),"No stalls in the current audit.");
}

async function refresh(){
 const current=++refreshVersion;
 const p=panel.querySelector("select").value;
 const end=new Date();
 const start=new Date(end.getTime()-({hour:1,day:24,week:168}[p]||24)*3600000);
 status.textContent="Loading results…";
 const [snapshot,proposals,calls,halfHour]=await Promise.all([
  supabaseClient.rpc("prephub_engagement_report",{p_start:start.toISOString(),p_end:end.toISOString()}),
  supabaseClient.from("prephub_engagement_proposals").select("category,problem,priority,status").order("priority",{ascending:false}).limit(20),
  supabaseClient.from("prephub_engagement_call_reviews").select("call_id,issue,turn_number,quote,evidence_mode").gte("created_at",start.toISOString()).order("created_at",{ascending:false}).limit(20),
  supabaseClient.from("prephub_half_hour_reports").select("metrics->engagement_targets").order("slot_at",{ascending:false}).limit(1).maybeSingle()
 ]);
 if(current!==refreshVersion)return;
 renderEngagementTargets(panel.querySelector("[data-engagement-targets]"),halfHour.data?.engagement_targets);
 if(snapshot.error){status.textContent="Results could not load. Try Refresh.";return;}
 status.textContent=day.format(start)+" to "+day.format(end)+" Eastern";
 show(snapshot.data);
 table("proposals",(proposals.data||[]).map(x=>[x.category,x.problem,x.priority,x.status]),"No proposals currently recorded.");
 table("calls",(calls.data||[]).map(x=>[x.call_id,x.issue,x.turn_number,x.quote,x.evidence_mode]),
  calls.error?"Transcript reviews are temporarily unavailable.":"No reviewed transcripts in this period.");
}

panel.querySelector("select").addEventListener("change",refresh);
panel.querySelector("[data-engagement-refresh]").addEventListener("click",refresh);
document.querySelector('[data-view="engagement"]').addEventListener("click",refresh);
if(panel.classList.contains("active"))void refresh();
