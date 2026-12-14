import {cleanName,missingResults,no,offeredAssessment,readinessScore,yes} from "./safety.ts";
import {nextLive} from "./live.ts";
import {state,type Due,type Proposal,type Thread} from "./types.ts";

import sheet from "./sheet.ts";

const lookupLine = sheet.match(/“(I couldn't pull that up right now, \{Name\}\. You can log in to PREPHUB to see your areas)”/)?.[1]
  ?? sheet.match(/"(I couldn't pull that up right now, \{Name\}\. You can log in to PREPHUB to see your areas)"/)?.[1];
const areas: Record<string,[string,string]> = {
  taxes:["Taxes: connect with your tax professional, get your taxes filed, then upload your returns inside PREPHUB.","file your taxes"],
  credit:["Credit: choose a credit plan inside PREPHUB.","choose a credit plan"],
  "job history":["Work history: fill it out in PREPHUB.","fill out your work history"],
  income:["Income & debts: complete PREPHUB and attend PREPHUB Live.","complete PREPHUB"],
};

export function recover(row: Thread, action: Due): Proposal | undefined {
  const lastAccepted = row.history.findLast(turn=>turn.role==="assistant" && turn.delivery==="accepted");
  const last = lastAccepted?.proposal;
  const pending = row.history.filter(turn => turn.role === "user" && action.inputs.includes(turn.key ?? ""));
  const assessmentDecision = pending.findLast(turn => yes(turn.content) || no(turn.content));
  const input = row.history.findLast(turn=>turn.role==="user" && action.inputs.includes(turn.key??""))?.content;
  const name = cleanName(state(row).firstName??"") || null;
  const named = name ? ", "+name : "";
  const draft: Proposal = {step:1,bubbles:[],cards:[],cardAfter:1,end:"question",score:null,areas:[],name,handoff:false,wait:false};
  const result=state(row).lookup;
  if (action.mode==="reply" && input && /\[(?:email|private identifier|lead ID)\]/i.test(input) && result) {
    if (result.status==="verified" && result.areas?.length && result.score!==undefined) {
      const guidance=result.areas.map(area=>areas[area]?.[0]).filter(Boolean);
      if (guidance.length!==result.areas.length) return;
      const question=result.areas.includes("credit")?"Which plan interests you most?":
        result.areas.length===1 ? "By the way, about how long before you "+areas[result.areas[0]][1]+"? Just curious 😊" :
          "By the way, about how long to get these done? Just curious 😊";
      const labels=result.areas.map(area=>areas[area][0].split(":")[0]).join(", ");
      const summary=result.areas.length===1 ? labels+" is your last area." : "Your remaining areas are "+labels+".";
      return {...draft,step:8,score:result.score,areas:result.areas,cards:["portal"],
        bubbles:["Thanks"+named+"! I found it. Your readiness score is "+result.score+"%, and "+summary.replace(/^Your/,"your")+"\n\n"+guidance.join("\n\n"),question]};
    }
    if (result.status==="unavailable" && lookupLine) return {...draft,step:8,cards:["portal"],end:"task",
      bubbles:[lookupLine.replace(", {Name}",named)]};
    if (result.status!=="verified") return {...draft,step:8,cards:["portal"],
      bubbles:["You can log in to PREPHUB to see your areas.", "Could you double-check the spelling of the email you used?" ]};
  }
  if (action.mode==="repair" && last?.step === 8 && last.areas.length) {
    const gap = last.areas[0];
    const question = last.areas.includes("credit") ? "Which plan interests you most?"
      : last.areas.length > 1 ? "By the way, about how long to get these done? Just curious 😊"
      : "By the way, about how long before you " + areas[gap][1] + "? Just curious 😊";
    return {...draft,step:8,areas:last.areas,cards:["portal"],bubbles:[last.areas.map(area => areas[area][0]).join("\n\n"),question]};
  }
  if (action.mode==="nudge" && last && last.step<10) {
    return {...draft,step:last.step,bubbles:["Are you still there"+named+"? 😊"]};
  }
  if (action.mode==="anything_else" && last && last.step<10) {
    const prompts=["Is there anything else I can help you with?","What else can I help you with today?","Any other questions before I let you go?"];
    const seen=row.history.filter(turn=>turn.role==="assistant").map(turn=>turn.content);
    const question=prompts.find(text=>!seen.some(content=>content.includes(text)));
    if (question) return {...draft,step:last.step,end:"anything_else",bubbles:[question]};
  }
  if (action.mode==="reconnect" || (action.mode==="reply" && input && (last?.step===8 || (last?.step===7 && last.score===100)))) {
    const event=nextLive(new Date()).date;
    return {...draft,step:9,end:"anything_else",cards:["live","portal"],bubbles:[
      action.mode==="reconnect" ? "Just in case we got disconnected, log in to PREPHUB to stay on track and join our next PREPHUB Live on "+event+" at 7 PM ET. 🏡" :
        "By the way, make sure you register for our next PREPHUB Live on "+event+" at 7 PM ET so you keep moving on your homebuying journey! 🏡",
      "✅ It's live: get your questions answered in real time\n✅ Join our PREPHUB community\n✅ Stay accountable and on track\n✅ Never get lost on your next steps\nI look forward to seeing you there! 🙌\n\nIs there anything else I can help you with?",
    ]};
  }
  if (action.mode!=="reply" || !input) return;
  if (last?.end==="anything_else" && no(input)) return {...draft,step:10,end:"none",
    bubbles:["Thank you for your time"+named+"! I look forward to seeing you. Wishing you all the best! 🙌"]};
  if (offeredAssessment(lastAccepted) && assessmentDecision && yes(assessmentDecision.content)) {
    const apology = /^\?+$|^hello\?+$/i.test(input) ? "Sorry about the delay" + named + "! 😊\n\n" : "";
    return {...draft,step:5,end:"task",cards:["assessment"],bubbles:[
      apology + "Outstanding! Here's the link. It'll only take about 1 to 2 minutes.",
      "When you're done, let me know you're finished. I'll be here waiting for you! 😊",
    ]};
  }
  if (missingResults(input)) return {...draft,step:8,cards:["portal"],
    bubbles:["No worries! You can log in to PREPHUB to see your areas.",
      "Can you send me the email you used so I can look it up?"]};
  if (last?.step===5 && /^(?:done|finished|completed)[!. ]*$/i.test(input)) return {...draft,step:6,
    bubbles:["Congratulations"+named+"! What was your readiness score?"]};
  if (/^(?:hello|hi|hey)[!. ]*$/i.test(input) && !last) return {...draft,
    bubbles:["Hi"+named+"! 😊 How can I help?"]};
  if (/\b(?:qualif\w*|getting approved|down payment|closing costs)\b/i.test(input) && (!last || last.step===1)) return {...draft,step:2,
    bubbles:[(input.includes("?")||/^how\b/i.test(input)?"Great question"+named+"! 😊":"Excellent"+named+"! 🙌")+"\n\nAre you looking to buy in Florida or Georgia?"]};
  if (last?.step===2 && /^(florida|georgia)[!. ]*$/i.test(input)) {
    const florida=/^florida/i.test(input), region=florida?"Florida":"Georgia";
    return {...draft,step:3,bubbles:["Great choice"+named+"! 😊 You may get up to "+(florida?"$35,000":"$12,500")+
      " toward down payment / closing costs if you qualify.\n\nWhat part of "+region+" are you looking to buy in?"]};
  }
  if (last?.step===3 && !/[?]/.test(input) && !/^(?:no|thanks|thank you|ok(?:ay)?)[!. ]*$/i.test(input)) return {...draft,step:4,end:"offer",
    bubbles:["Nice"+named+"! There’s no credit check. Would you like me to send you the link to get started with your free First-Time Homebuyer Readiness Assessment?"]};
  const score = pending.map(turn => readinessScore(turn.content)).findLast(value => value !== undefined);
  if (last?.step===6 && score!==undefined) return {...draft,step:7,score:Number(score),...(score===100?
    {cards:["application"],end:"task",bubbles:["Congratulations"+named+"! You reached 100%.","Let me know once you've started your application! 😊"]}:
    {cards:["portal"],bubbles:[
      "Congratulations"+named+"! You’re at "+score+"%." + ([0,25,50,75].includes(score) ?
        " You have " + (100 - score) / 25 + (score === 75 ? " area" : " areas") + " left." : ""),
      "Would you rather log in to PREPHUB and tell me which areas are left or send me the email you used for the assessment?",
    ]})};
}

