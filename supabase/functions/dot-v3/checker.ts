import {type Card,type Due,type Proposal,type Thread} from "./types.ts";
import {no,yes} from "./safety.ts";
import {nextLive} from "./live.ts";
const approved: Card[]=["assessment","portal","application","live"];
const areaWords: Record<string,RegExp>={credit:/\bcredit\b/i,income:/\bincome|debt/i,"job history":/work history|job history|employment/i,taxes:/\btax(?:es)?\b/i};
const normalize=(s:string)=>s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
export function check(raw: unknown,row:Thread,due:Due): Proposal|string {
  if (!raw || typeof raw!=="object") return "invalid_draft";
  const p=raw as Proposal, last=row.history.findLast(x=>x.role==="assistant"), lead=row.history.findLast(x=>x.role==="user");
  if (!Number.isInteger(p.step)||p.step<1||p.step>10||typeof p.wait!=="boolean"||typeof p.handoff!=="boolean"||
    !Array.isArray(p.bubbles)||p.bubbles.length>2||p.bubbles.some(v=>typeof v!=="string"||!v.trim())||
    !Array.isArray(p.cards)||p.cards.some(x=>!approved.includes(x))||new Set(p.cards).size!==p.cards.length||
    !Number.isInteger(p.cardAfter)||p.cardAfter<0||p.cardAfter>p.bubbles.length||
    !["question","task","offer","anything_else","none"].includes(p.end)||
    (p.name!==null && typeof p.name!=="string")||!Array.isArray(p.areas)||p.areas.some(v=>typeof v!=="string"||!Object.hasOwn(areaWords,v))) return "invalid_shape";
  if (p.wait) return due.mode==="repair" && !p.bubbles.length && !p.cards.length && !p.handoff?p:"reply_required";
  const text=p.bubbles.join("\n\n"), clean=normalize(text);
  if (!clean||/(?:https?:|www\.|\[[^\]]+\]\(|\b(?:as an ai|test message|internal message|debug log)\b|\b\d{3}-\d{2}-\d{4}\b|\b[\w.+-]+@[\w.-]+\.\w+\b)/i.test(text)) return "unsafe_or_empty_copy";
  if (row.history.some(turn=>turn.role==="assistant" && normalize(turn.proposal?.bubbles.join("\n\n")??turn.content)===clean)) return "repeat";
  if (p.cards.some(card=>card!=="portal" && row.history.some(turn=>turn.delivery==="accepted" && turn.proposal?.cards.includes(card)))) return "card_already_delivered";
  if (p.cards.includes("assessment") && (!due.inputs.includes(lead?.key??"") || !lead || !yes(lead.content) ||
      last?.delivery!=="accepted"||last.proposal?.end!=="offer"||row.history.lastIndexOf(last)>=row.history.lastIndexOf(lead)||
      row.history.some(t=>t.delivery==="accepted"&&t.proposal?.cards.includes("assessment")))) return "assessment_without_current_yes";
  if (due.mode==="nudge"||due.mode==="anything_else") {
    return p.bubbles.length===1 && !p.cards.length && !p.handoff && /\?[^\p{L}\p{N}]*$/u.test(text) &&
      p.end===(due.mode==="nudge"?"question":"anything_else") && p.step===last?.proposal?.step?p:"invalid_quiet_question";
  }
  if (due.mode==="reconnect" && (p.end!=="anything_else" || p.step!==9)) return "invalid_reconnect";
  if (p.step===10 && (due.mode!=="reply" || !lead||!no(lead.content)||last?.proposal?.end!=="anything_else"||p.cards.length||text.includes("?")||p.end!=="none"))
    return "signoff_without_decline";
  if (p.step!==10 && !p.handoff && (p.end==="none"||(["question","offer","anything_else"].includes(p.end)&&!/\?[^\p{L}\p{N}]*$/u.test(text)))) return "required_next_step";
  if (p.end==="offer" && (p.cards.length||!/assessment/i.test(text))) return "invalid_assessment_offer";
  if (!p.handoff && p.step<=4 && p.cards.length) return "early_card";
  if (p.step===3 && /\$/.test(text)) {
    const words=row.history.filter(turn=>turn.role==="user").map(turn=>turn.content).join("\n");
    const state=words.match(/\b(?:Florida|Georgia|FL|GA)\b/gi)?.at(-1)?.toLowerCase();
    const amount=state?.startsWith("fl") ? /\$35,000\b/ : state ? /\$12,500\b/ : null;
    if (!amount?.test(text)||!/down payment\s*\/\s*closing costs/i.test(text)||!/if you qualify/i.test(text)) return "state_assistance_claim";
  }
  if (!p.handoff && p.step===5 && (p.end!=="task"||!p.cards.includes("assessment")||p.bubbles.length!==2||p.cardAfter!==1)) return "assessment_parts";
  const verified=row.fields.v3?.lookup;
  if (p.score!==null && (!Number.isInteger(p.score)||p.score<0||p.score>100||
    (p.score!==verified?.score&&!row.history.some(t=>t.role==="user" && new RegExp(`^\\s*${p.score}(?:\\s*%)?[.!]?\\s*$`).test(t.content))))) return "unverified_score";
  const percentages=[...text.replace(/0\s*[–—-]\s*100%/g,"").matchAll(/\b(\d+)\s*%/g)].map(match=>Number(match[1]));
  if (percentages.some(value=>value!==p.score && value!==verified?.score && ![5,25].includes(value))) return "unsupported_percentage";
  if (p.areas.some(area=>!verified?.areas?.includes(area)&&!row.history.some(turn=>turn.role==="user"&&areaWords[area].test(turn.content)))) return "unverified_areas";
  if (!p.handoff && p.step===7 && (!Number.isInteger(p.score)||!p.cards.includes(p.score===100?"application":"portal"))) return "missing_score_card";
  const portalRecovery = verified && verified.status!=="verified" && p.areas.length===0;
  if (!p.handoff && p.step===8 && (!p.cards.includes("portal") ||
    (!portalRecovery && (!p.areas.length||!p.areas.every(area=>areaWords[area].test(text)))))) return "missing_area_guidance";
  if (/\b(?:make a note|set a reminder|check back in with you)\b/i.test(text) && row.fields.v3?.followUpEvent!==due.key)
    return "no_saved_follow_up";
  const newLive = p.step===9 && !row.history.some(t=>t.delivery==="accepted"&&t.proposal?.cards.includes("live"));
  if (!p.handoff && newLive && (!p.cards.includes("live")||!p.cards.includes("portal")||!text.includes(nextLive(new Date()).date)||
    !/7\s*PM\s*ET/i.test(text)||text.split("\n").filter(line=>line.startsWith("✅")).length!==4)) return "missing_live_parts";
  return p;
}
