import { cleanFirstName, contactPaused, followUpDate, hasCompletedSignOff, lastAdvance, liveBubbles, optOut, selectedCreditPlan, type CreditPhase, type ReplyRecord, type Step } from "./funnel.ts";
import { nextPrepHubWebinar, webinarLabel } from "./prephub-webinar-schedule.mjs";
export type Turn = { role: "user" | "assistant"; content: string; event_id?: string };
export type PrephubStatus = {
  readiness_score: number | null;
  areas: Record<"credit" | "income" | "employment" | "taxes", "done" | "missing" | "unknown">;
};
const stages = ["new", "state_asked", "state_known", "opener_sent", "assessment_started", "score_shared",
  "gap_named", "plan_chosen", "start_date_set", "score_100", "live_invited", "handoff"] as const;
type Stage = typeof stages[number];
type Fields = {
  dot_funnel_replies?: ReplyRecord[];
  dot_lookup_retry_asked?: boolean;
  dot_links_sent?: string[];
  dot_live_invite_event?: number;
  dot_greeted?: boolean; dot_clarified?: boolean; dot_status_note?: "readiness" | "reply";
  assessment_offered?: boolean;
  dot_recovery_pending?: false | { state?: "FL" | "GA"; step?: "purchase_area" };
  dot_reply_fallback?: { id: string; stage: Stage; reason: string };
  state?: string; readiness_score?: number; score?: number; prep_gaps?: string[]; gaps?: string[];
  plan?: string; plan_reason?: string; timeline?: string; purchase_area?: string;
  start_date?: string; follow_up_date?: string; follow_up_subject?: string; dot_follow_up_v118?: true;
};
export type Thread = {
  history: Turn[]; fields: Fields; opener_sent: boolean; timer_started_at?: string | null;
  last_inbound_at?: string | null; handoff?: boolean; conversation_stage?: Stage;
  prephubStatus?: PrephubStatus | null; prephubLookupAttempted?: boolean; prephubLookupUnavailable?: boolean;
  smsContext?: string; portalLookupOnly?: boolean;
};
type Input = { firstName: string; thread: Thread; event: "inbound" | "timeout"; message?: string; recoveryCheck?: boolean; qualityCheck?: boolean; reviewStep?: Step };
type Config = { apiKey: string; model: string; backupModel?: string; playbook: string; fetch: typeof fetch };

const links = {
  assessment: ["Start assessment", "https://www.dpahelpcenter.com/"],
  application: ["Start application", "https://www.dpahelpcenter.com/application/"],
  portal: ["Log in to PREPHUB", "https://www.dpahelpcenter.com/prephub/"],
  live: ["Save my live spot", "https://www.dpahelpcenter.com/webinar/prephub-live/?utm_source=instagram"],
} as const;
type Button = keyof typeof links;

export function assessmentCardRepair(thread: Pick<Thread, "fields">) {
  return {
    stage: "opener_sent" as const,
    opener: true,
    fields: {
      assessment_offered: false,
      dot_links_sent: [...new Set([...(thread.fields.dot_links_sent ?? []), "assessment"])],
      dot_reply_fallback: undefined,
    },
    buttons: [{ type: "url" as const, caption: links.assessment[0], url: links.assessment[1] }],
  };
}
const fieldNames = ["state", "score", "gaps", "plan", "plan_reason", "timeline", "purchase_area",
  "start_date", "follow_up_date", "follow_up_subject"] as const;
const resultFormat = {
  type: "json_schema", name: "dot_skill_sheet_v1", strict: true,
  schema: {
    type: "object", additionalProperties: false,
    required: ["step", "reply", "card_text", "after_card", "assessment_offered", "program_topic", "stage", "buttons", "fields", "wait_for_state", "clarification", "handoff"],
    properties: {
      step: { type: "integer", enum: [1,2,3,4,5,6,7,8,9,10] },
      reply: { type: "array", items: { type: "string" }, description: "Plain conversation before any card. Each item is one bubble. Keep paragraph breaks inside the item." },
      card_text: { type: ["string", "null"], description: "Only a short tap instruction when buttons are present" },
      after_card: { type: ["string", "null"], description: "Optional single plain bubble after the card. Keep paragraph breaks inside the bubble." },
      assessment_offered: { type: ["boolean", "null"], description: "True when asking permission to send the link, false after it is sent, otherwise null" },
      program_topic: { enum: ["fl_hometown_heroes", "ga_dream", "five_percent_down", null] },
      stage: { type: "string", enum: stages },
      buttons: { type: "array", items: { type: "string", enum: Object.keys(links) } },
      wait_for_state: { type: "boolean" }, clarification: { type: "boolean" }, handoff: { type: "boolean" },
      fields: {
        type: "object", additionalProperties: false, required: fieldNames,
        properties: {
          ...Object.fromEntries(fieldNames.map((name) => [name, { type: ["string", "null"] }])),
          state: { enum: ["FL", "GA", null] }, score: { type: ["integer", "null"] },
          gaps: { type: ["array", "null"], items: { enum: ["credit", "taxes", "job history", "income"] } },
        },
      },
    },
  },
};

export function inMessagingWindow(at: string | null | undefined, now: number): boolean {
  const age = now - Date.parse(at ?? "");
  return Number.isFinite(age) && age >= 0 && age < 86_400_000;
}
export function redact(value: string): string {
  return value.replace(/\b\d{3}[- ]\d{2}[- ]\d{4}\b/g, "[redacted]")
    .replace(/\b(?:\d[ -]?){9,19}\b/g, "[redacted]");
}
export function formatDotMessage(text: string): string {
  return text.replace(/\r\n/g, "\n").trim();
}

export function easternCalendar(now: Date) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(now);
  const liveEvent = nextPrepHubWebinar(+now);
  return { today, live: webinarLabel(liveEvent), liveEvent };
}

export function leadFacing(text: string) {
  return !/\b(?:dot pilot delivery test|(?:pilot|debug|system|internal) (?:test|message|log)|test message|draft unavailable|as an ai)\b/i.test(text);
}

export function assessmentSignInReply(thread: Thread) {
  const step = Math.max(1, lastAdvance(thread).step) as Step;
  return {
    text: "You can see your saved readiness score and remaining areas by signing in to PREPHUB.",
    cardText: "Tap below 👇",
    afterCard: "What area does PREPHUB show you still need to work on?",
    buttons: [{ type: "url" as const, caption: links.portal[0], url: links.portal[1] }],
    fields: {} as Fields, opener: false, handoff: false, waitForState: false,
    stage: thread.conversation_stage ?? ("new" as const), step, advanced: false,
    creditPhase: undefined, expectedStep: step,
  };
}

const greeting = /^(?:hi|hey|hello|good (?:morning|afternoon|evening))\b/iu;
export async function runDotAgent(input: Input, config: Config) {
  const { thread } = input;
  const savedStage = thread.conversation_stage ?? "new";
  const currentStage = savedStage === "opener_sent" && !thread.opener_sent
    ? (thread.fields.state || thread.fields.assessment_offered ? "state_known" : "state_asked")
    : savedStage;
  const empty = { text: "", cardText: "", afterCard: "", fields: {} as Fields, opener: false, handoff: false,
    buttons: [] as { type: "url"; caption: string; url: string }[],
    waitForState: false, toolsUsed: [] as string[], requestSms: false,
    stage: currentStage as Stage, step: 1 as Step, advanced: false, creditPhase: undefined as CreditPhase | undefined, expectedStep: undefined as Step | undefined };
  const now = new Date();
  const afterSignOff = input.event === "inbound" && hasCompletedSignOff(thread);
  if (contactPaused(thread) || optOut(input.message ?? "") || (input.event === "timeout" &&
      (thread.opener_sent || !thread.timer_started_at || !inMessagingWindow(thread.last_inbound_at, +now) ||
      +now - Date.parse(thread.timer_started_at) < 7_200_000 ||
      Date.parse(thread.last_inbound_at ?? "") > Date.parse(thread.timer_started_at)))) return empty;

  const recovery = input.event === "inbound" &&
    (thread.fields.dot_recovery_pending || thread.history.at(-1)?.role === "user" ||
      (thread.history.length > 0 && /^(?:\?+|hello\?+)$/i.test(input.message?.trim() ?? "")));
  const recoveryState = typeof recovery === "object" ? recovery.state : undefined;
  const greeted = Boolean(recovery || thread.fields.dot_greeted ||
    thread.history.some((turn) => turn.role === "assistant"));
  const inbound = input.message?.trim() ?? "";
  const name = cleanFirstName(input.firstName);
  const assessmentAlreadySent = Boolean(thread.opener_sent || thread.fields.dot_links_sent?.includes("assessment"));
  const scoreInput = inbound.split("\n").findLast(line =>
    /^(?:(?:my (?:readiness )?score (?:is|was)|i got)\s+)?\d{1,3}(?:\s*%)?[.! ]*$/i.test(line.trim()))?.trim() ?? inbound;
  const acceptsAssessment = input.event === "inbound" &&
    thread.fields.assessment_offered === true &&
    /^(?:yes|yeah|yep|sure|absolutely|ok(?:ay)?|please do|go ahead|send (?:it|(?:me )?the link)|please)[.!,\s]*(?:please|thanks|thank you|send (?:it|(?:me )?the link))?[.!,\s]*(?:\p{Extended_Pictographic}|\uFE0F)*$/iu.test(inbound);
  const qualificationQuestion = /^(?:(?:hi|hey|hello)[,!.\s]+)?(?:how|what|can|do|am|would)\b[^.!]*\b(?:qualif\w*|approv\w*|eligib\w*)\b/i.test(inbound);
  const directState = /^(florida|fl|georgia|ga)[.! ]*$/i.exec(input.message?.trim() ?? "")?.[1]?.toLowerCase();
  const confirmedState = thread.conversation_stage === "state_asked" && directState
    ? (directState.startsWith("fl") ? "FL" : "GA") : undefined;
  const lastReply = thread.history.findLast((turn) => turn.role === "assistant")?.content ?? "";
  const knownState = confirmedState ?? thread.fields.state ?? recoveryState;
  const place = knownState === "FL" ? "Florida" : knownState === "GA" ? "Georgia" : undefined;
  const awaitingPurchaseArea = place && !thread.fields.purchase_area && !thread.fields.assessment_offered &&
    !thread.opener_sent && (currentStage === "state_known" || recoveryState ||
      /what part of (?:florida|georgia)/i.test(lastReply));
  const areaAnswer = inbound.replace(/^(?:i(?:'m| am) (?:looking to buy|buying)|looking to buy|buying) in\s+/i, "")
    .replace(/[.!]+$/, "").trim();
  let purchaseArea = awaitingPurchaseArea && !directState && !qualificationQuestion &&
    !thread.prephubLookupAttempted && !/[?]/.test(inbound) &&
    !/^(?:hi|hey|hello|thanks|thank you|yes|no|sure|ok(?:ay)?|not sure|i don.t know)(?:[!. ]*)$/i.test(inbound) &&
    (/^miami$/i.test(areaAnswer) || areaAnswer !== inbound.replace(/[.!]+$/, "").trim()) ? areaAnswer : undefined;
  const lookup = thread.prephubLookupAttempted ? thread.prephubStatus : undefined;
  const areaLabels = { credit: "credit", income: "income and debts", employment: "work history", taxes: "taxes" } as const;
  const areaNames = (Object.keys(areaLabels) as (keyof typeof areaLabels)[])
    .filter((area) => lookup?.areas[area] === "missing").map((area) => areaLabels[area]);
  const lookupScore = lookup?.readiness_score;
  const lookupRetry = Boolean(thread.fields.dot_lookup_retry_asked);
  const backupScoreAnswer = (thread.opener_sent && ["opener_sent", "assessment_started"].includes(currentStage))
    ? /^(?:(?:my (?:readiness )?score (?:is|was)|i got)\s+)?(\d{1,3})(?:\s*%)?[.! ]*$/i.exec(scoreInput)
    : null;
  const suppliedScore = backupScoreAnswer && Number(backupScoreAnswer[1]) <= 100 ? Number(backupScoreAnswer[1]) : undefined;
  const backupScore = lookupScore ?? suppliedScore;
  const prior = lastAdvance(thread);
  const basicGreeting = /^(?:hi|hey|hello|good (?:morning|afternoon|evening))[!.,\s]*$/iu.test(inbound);
  const areaMentions: Record<string, RegExp> = {
    credit: /\bcredit\b/i, taxes: /\btax(?:es)?\b/i,
    "job history": /\b(?:job|work|employment) history\b/i, income: /\b(?:income|debts?)\b/i,
  };
  const knownGaps = lookup ? areaNames.map(area => area === "work history" ? "job history" : area === "income and debts" ? "income" : area)
    : prior.step === 7 && !thread.prephubLookupAttempted && !/[?]/.test(inbound)
      ? Object.keys(areaMentions).filter(area => areaMentions[area].test(inbound))
      : thread.fields.prep_gaps ?? [];
  const ready = thread.fields.readiness_score === 100 || currentStage === "score_100";
  const plan = prior.step === 8 && prior.credit_phase === "choose" ? selectedCreditPlan(inbound) : undefined;
  const declinedPlan = prior.step === 8 && prior.credit_phase === "choose" && /^(?:no(?: thanks)?|not now|none)[.! ]*$/i.test(inbound);
  const gapStep = (prior.step === 7 || (afterSignOff && Boolean(lookup))) && !ready && knownGaps.length > 0;
  const done = /^(?:(?:i(?:'m| am)|it(?:'s| is))\s+)?(?:done|finished|completed)(?:\s+(?:it|the assessment))?[!. ]*$/i.test(inbound);
  const returnToStep: Step | undefined = qualificationQuestion && !place ? 2 : gapStep ? 8 :
    /\b(?:prephub live|workshop|webinar)\b/i.test(inbound) ? 9 : undefined;
  const expected: Step | undefined = acceptsAssessment ? 5 : afterSignOff ? returnToStep : input.reviewStep ??
    (prior.step === 9 ? 10 : (prior.step === 7 && ready) ||
      (prior.step === 8 && (prior.credit_phase !== "choose" || declinedPlan)) ? 9 :
      gapStep || plan ? 8 : acceptsAssessment ? 5 :
      typeof suppliedScore === "number" && prior.step >= 5 && prior.step <= 6 ? 7 :
      prior.step === 5 && done ? 6 : confirmedState ? 3 :
      awaitingPurchaseArea && purchaseArea ? 4 : qualificationQuestion && prior.step < 2 ? 2 :
      prior.step === 0 && basicGreeting ? 1 : undefined);
  const creditPhase: CreditPhase | undefined = expected !== 8 ? undefined
    : plan ? "timeline" : gapStep && knownGaps.includes("credit") ? "choose" : undefined;
  const calendar = easternCalendar(now);
  const backupDate = !afterSignOff && expected === 9 && !ready && !declinedPlan ? followUpDate(inbound, calendar.today) : undefined;
  const subject = knownGaps.length ? "PREPHUB: " + knownGaps.join(", ") : "PREPHUB next steps";
  const backupButtons: Button[] = expected === 5 ? ["assessment"] : expected === 9 ? ["live", "portal"]
    : expected === 7 && backupScore === 100 ? ["application"]
    : expected === 7 || (expected === 8 && !plan) || thread.prephubLookupAttempted ? ["portal"] : [];
  const forward = (step: Step) => !afterSignOff && (step > prior.step || (step === 8 && Boolean(plan)));
  const canUseStep = (step: Step) => input.qualityCheck ? (input.reviewStep ? step === input.reviewStep : step < 9 && step <= Math.min(8, prior.step + 1)) :
    expected ? step === expected : afterSignOff ? step <= 8 : step <= Math.max(prior.step, prior.step === 0 ? 2 : prior.step + 1);
  const forLink = (key: Button) => ({ type: "url" as const, caption: links[key][0], url: links[key][1] });
  const exactAssessment = {
    text: "Outstanding! Here's the link. It'll only take about 1 to 2 minutes.",
    afterCard: "When you're done, let me know you're finished. I'll be here waiting for you! 😊",
  };
  if (acceptsAssessment) {
    if (assessmentAlreadySent) return {
      ...empty, step:5 as Step, expectedStep:5 as Step, fields:{assessment_offered:false},
      text:"Use the link I sent above, and let me know when you're done. I'll be here waiting! 😊",
    };
    return {...empty,...exactAssessment, step:5 as Step, expectedStep:5 as Step, advanced:true,
      stage:"opener_sent" as const, opener:true,
      fields:{assessment_offered:false,dot_links_sent:[...(thread.fields.dot_links_sent ?? []),"assessment"]},
      cardText:"Tap below 👇",buttons:[forLink("assessment")]};
  }
  const hometownQuestion = place === "Florida" && /\b(?:first responders?|leo|law enforcement|vets?|veterans?|firefighters?|paramedics?|emt|sworn officers?)\b/i.test(inbound);
  const hometown = "Florida Hometown Heroes can help eligible full-time Florida workers in qualifying occupations, including first responders, law enforcement and veterans who meet program requirements. Assistance can be up to $35,000 toward down payment or closing costs for those who qualify. Funding is limited and the program confirms eligibility.";
  const asScore = (score: number) => {
    if (score === 100) return { text: "Congratulations on reaching 100% readiness! 🎉", afterCard: "",
      cardText: "Tap below 👇", buttons: [forLink("application")] };
    const remaining = [0, 25, 50, 75].includes(score) ? (100 - score) / 25 : undefined;
    const count = remaining === undefined ? "" : " You have " + remaining + (remaining === 1 ? " area" : " areas") + " left.";
    return { text: "Great work! Your readiness score is " + score + "%. 🙌" + count +
      (hometownQuestion ? "\n\n" + hometown : "") +
      "\n\nLog in to PREPHUB to see what's left, or share the email you used and I’ll check whether your Instagram contact is linked." ,
      afterCard: "", cardText: "Tap below 👇", buttons: [forLink("portal")] };
  };
  const asLive = (fields: Fields) => {
    const beforeCard = liveBubbles(calendar.live, knownGaps.join(" and "), ready, fields.dot_follow_up_v118 === true);
    return { text: beforeCard.join("\n\n"), beforeCard, afterCard: "", cardText: "Tap below 👇",
      buttons: [forLink("live"), forLink("portal")] };
  };
  const areaGuide: Record<string, string> = {
    credit: "Choose a credit plan inside PREPHUB.",
    taxes: "Work with your tax professional, file your taxes, and upload your returns inside PREPHUB.",
    "job history": "Fill out as much of your work history as you can inside PREPHUB.",
    income: "Complete the income information inside PREPHUB and bring your questions to the workshop.",
  };
  const gapDisplay = knownGaps.map(area => area === "job history" ? "work history" : area);
  const makeAreaReply = () => {
    const thanks = (name ? "Thanks, " + name + "!" : "Thanks!") + (lookup ? " I found it." : " Thanks for sharing.");
    const heading = gapDisplay.length === 1
      ? gapDisplay[0][0].toUpperCase() + gapDisplay[0].slice(1) + " is your last area."
      : "Here are the areas you still have left.";
    const tasks: Record<string, string> = { taxes: "file your taxes", "job history": "finish your work history", income: "finish your income information" };
    const question = creditPhase === "choose" ? "Which plan interests you most?"
      : gapDisplay.length > 1 ? "By the way, about how long to get these done? Just curious 😊"
      : "By the way, about how long before you " + (tasks[knownGaps[0]] || "finish this step") + "? Just curious 😊";
    return { text: [thanks + " " + heading, ...knownGaps.map((area, index) => gapDisplay.length > 1
      ? gapDisplay[index][0].toUpperCase() + gapDisplay[index].slice(1) + ": " + areaGuide[area] : areaGuide[area])].join("\n"),
      afterCard: question, cardText: "Tap below 👇", buttons: [forLink("portal")] };
  };
  if (place === "Florida" && hometownQuestion && assessmentAlreadySent && !lookup && typeof suppliedScore !== "number" &&
      typeof thread.fields.readiness_score !== "number") return {
    ...empty, step:Math.max(5,Math.min(8,prior.step)) as Step,
    text:hometown + "\n\nThe free First-Time Homebuyer Readiness Assessment is the best next step. Use the link I sent above, and let me know when you're done. I'll be here waiting! 😊",
  };
  if (!lookup && /(?:not (?:getting|receiv(?:e|ing)) (?:an |the |my )?email|can[’']?t see (?:my |the )?results)/i.test(inbound)) return {
    ...empty, ...assessmentSignInReply(thread),
    text:"No worries! Send me the email you used and I’ll check whether your Instagram contact is linked, or log in to PREPHUB to see your areas.",
  };
  const reoffersAssessment = (text: string, buttons: Button[]) => assessmentAlreadySent &&
    (buttons.includes("assessment") || /\b(?:want me|like me|shall i|can i|would you like me)\b[^?.]{0,45}\bsend\b[^?.]{0,35}\b(?:link|assessment)\b/i.test(text));
  if (lookup && typeof lookupScore === "number") {
    const summary = "I found it. Your saved readiness score is " + lookupScore + "%." +
      (areaNames.length ? "\n\nAreas left: " + areaNames.join(", ") + "." : "");
    return {...empty, step:8 as Step, expectedStep:8 as Step, advanced:forward(8),
      stage:"gap_named" as const, text:summary, afterCard:"",
      fields:{score:lookupScore,readiness_score:lookupScore,prep_gaps:knownGaps,dot_status_note:"readiness" as const},
      cardText:"Tap below 👇",buttons:[forLink("portal")]};
  }
  const validLookupClaim = (text: string) => Boolean(lookup) ||
    !/\b(?:(?:I|we) (?:found|located|matched)(?: it| your| the| a)|(?:I|we) (?:pulled up|looked up|checked) your (?:record|results|assessment))\b/i.test(text);
  const validLate = (step: Step, text: string, buttons: Button[]) => step === 10
    ? !/[?]|\b(?:register|save my live spot|almost forgot)\b/i.test(text) && !buttons.length
    : step === 8 && plan ? /\?/.test(text) && !buttons.length : true;
  const context = {
    first_name: name,
    event: input.event, ...calendar, greeted,
    funnel_step_completed: prior.step, next_funnel_step: expected, credit_phase: creditPhase,
    new_inbound_after_sign_off: afterSignOff ? "Answer the newest message directly. Use the relevant funnel step and the saved answers. The previous sign-off never closes this new turn." : undefined,
    confirmed_areas: knownGaps, credit_plan_supplied: plan,
    format: expected === 9 ? "Give the step 9 decision. The formatter renders its two bubbles and fixed cards." : undefined,
    missed_reply: recovery || false,
    assessment_lookup: thread.portalLookupOnly ? "The contact must sign in to PREPHUB to see assessment results. Do not request an email or phone in DM, claim you linked a record, or offer SMS consent in this chat." : undefined,
    last_dot_reply: lastReply || null,
    purchase_area_supplied_this_turn: purchaseArea,
    clarified: Boolean(thread.fields.dot_clarified),
    confirmed_state_this_turn: confirmedState,
    assessment_sent: thread.opener_sent, assessment_offered: Boolean(thread.fields.assessment_offered), assessment_accepted: acceptsAssessment, stage: currentStage,
    known_fields: thread.fields,
    prephub_lookup: lookup === undefined ? undefined : lookup
      ? { result: "match", readiness_score: lookupScore, areas_left: areaNames }
      : { result: thread.prephubLookupUnavailable ? "unavailable" : "no_match", already_asked_to_retry: lookupRetry },
    history: thread.history.map(({ role, content }) => ({ role, content: redact(content).slice(0, 1100) })),
    inbound: redact(input.message ?? "").slice(0, 1500),
  };
  const shutsDownNewInbound = (text: string) => afterSignOff &&
    /\b(?:(?:we|you)(?:['’]re| are) (?:all )?set(?: for now)?|(?:we|you)(?:['’]re| are) done|(?:the|this) conversation (?:is|has) (?:closed|finished|ended))\b/i.test(text);
  const comparableReply = (text: string) => formatDotMessage(text).replace(/[^\p{L}\p{N}]+/gu, " ").trim().toLowerCase();
  const lastText = comparableReply(lastReply);
  const repeats = (text: string) => {
    const candidate = comparableReply(text);
    if (!candidate) return true;
    if (candidate === lastText) return true;
    const pastReplies = thread.history.filter(turn => turn.role === "assistant").map(turn => turn.content).join("\n");
    const oldQuestions = [...pastReplies.matchAll(/(?:^|[.!?\n])\s*([^.!?\n]*\?)/g)].map(match => comparableReply(match[1]));
    return oldQuestions.some(question => question && candidate.endsWith(question));
  };
  for (let attempt = 0; config.apiKey && attempt < (input.qualityCheck ? 1 : 2); attempt++) {
    try {
      const response = await config.fetch("https://api.openai.com/v1/responses", {
        method: "POST",
        headers: { authorization: "Bearer " + config.apiKey, "content-type": "application/json" },
        body: JSON.stringify({
          model: attempt === 0 ? config.model : (config.backupModel ?? config.model), instructions: config.playbook, input: JSON.stringify({
            ...context,
            ...(input.qualityCheck ? { quality_check: "Judge the last Dot reply against this sheet and the latest lead message. If Dot already took the correct next step or is waiting on the lead, return an empty reply. If a step is missing or incorrect, write only the missing next step, without repeating anything already sent. A backup is only cause to send if something is still missing. Never send an internal message." } : {}),
            ...(input.recoveryCheck ? { recovery_check: "Address the latest unanswered message at the indicated funnel step; use this step’s bubble, question and card rules." } : {}), ...(attempt > 0 ? { backup_cards_attached_by_code: backupButtons.map(key => links[key][0]), retry_instruction: "Write only plain-text lead-facing words for the indicated funnel step, following that step’s bubble and question rules. Reread the whole conversation and do not repeat Dot’s last reply or ask a question the lead answered. No labels, cards, URLs, or internal text. If the system provides a card, write only the conversation words that go with it. For an assessment acceptance, put the introduction and score reminder on separate lines so the card can go between them. For a closing live invite include the supplied full date and Eastern time." } : {}),
          }),
          text: { format: attempt === 0 ? resultFormat : { type: "text" } }, store: false, max_output_tokens: attempt === 0 ? 460 : 140,
        }),
        signal: AbortSignal.timeout(attempt ? 5000 : 3300),
      });
      if (!response.ok) continue;
      const data = await response.json();
      const item = data.output?.flatMap((message: {content?: {type: string; text?: string}[]}) => message.content ?? [])
        .find((part: {type: string}) => part.type === "output_text");
      if (data.status !== "completed" || !item?.text) continue;
      if (attempt === 1) {
        const cleaned = item.text
          .replace(/\[(?:start assessment|log in to prephub|start application|save my live spot)\](?:\([^)]*\))?/gi, "")
          .split(/\r?\n/)
          .map((line: string) => line.trim())
          .filter((line: string) => !/^(?:tap (?:below|here)(?: to (?:start|register))?|start assessment|log in to prephub|start application|save my live spot)[\s.!:👇]*$/iu.test(line));
        const backup = cleaned.join("\n").trim();
        const step = expected ?? (Math.min(afterSignOff ? 8 : 10, Math.max(1, prior.step)) as Step);
        if (!canUseStep(step) || !validLate(step, backup, backupButtons)) continue;
        if (!backup || reoffersAssessment(backup,backupButtons) || !validLookupClaim(backup) || !leadFacing(backup) || shutsDownNewInbound(backup) || (step !== 9 && !gapStep && repeats(backup)) || /(?:https?:\/\/|www\.)/i.test(backup)) continue;
        const hasAssessment = backupButtons.includes("assessment");
        const hasLive = backupButtons.includes("live");
        const stage = hasAssessment ? "opener_sent" : hasLive ? "live_invited"
          : backupButtons.includes("application") ? "score_100"
          : expected === 3 ? "state_known"
          : expected === 2 ? "state_asked"
          : expected === 6 ? "assessment_started"
          : gapStep ? "gap_named"
          : typeof suppliedScore === "number" ? "score_shared" : currentStage;
        const fields: Fields = { dot_reply_fallback: { id: "", stage, reason: "plain_ai_backup" } };
        if (backupButtons.length) fields.dot_links_sent = [...new Set([...(thread.fields.dot_links_sent ?? []), ...backupButtons])];
        if (hasAssessment) fields.assessment_offered = false;
        if (hasLive) {
          fields.dot_live_invite_event = context.liveEvent;
          if (backupDate) Object.assign(fields, { timeline: inbound, follow_up_date: backupDate, follow_up_subject: subject, dot_follow_up_v118: true });
        }
        if (confirmedState) fields.state = confirmedState;
        if (purchaseArea) { fields.purchase_area = purchaseArea; fields.assessment_offered = true; }
        if (plan) fields.plan = redact(plan);
        if (gapStep) fields.gaps = fields.prep_gaps = knownGaps;
        if (typeof backupScore === "number") fields.readiness_score = fields.score = backupScore;
        if (lookup) fields.dot_status_note = "readiness";
        return { ...empty, step, expectedStep: expected, advanced: forward(step), creditPhase, text: backup,
          afterCard: "",
          cardText: backupButtons.length ? "Tap below 👇" : "",
          buttons: backupButtons.map(key => ({ type: "url" as const, caption: links[key][0], url: links[key][1] })),
          ...(hasAssessment ? exactAssessment : {}), ...(hasLive ? asLive(fields) : {}), ...(step === 8 && gapStep ? makeAreaReply() : {}),
          ...(step === 7 && typeof backupScore === "number" ? asScore(backupScore) : {}),
          opener: hasAssessment, stage: plan ? "plan_chosen" as const : stage, fields };
      }
      const result = JSON.parse(item.text);
      if (input.qualityCheck && Array.isArray(result.reply) && result.reply.length === 0) return { ...empty, qualityClear: true };
      const step = result.step as Step;
      if (!Number.isInteger(step) || step < 1 || step > 10 || !canUseStep(step)) continue;
      const suppliedArea = result.fields?.purchase_area?.trim();
      if (!purchaseArea && awaitingPurchaseArea && suppliedArea && !thread.prephubLookupAttempted &&
          !qualificationQuestion && !directState && result.assessment_offered === true &&
          suppliedArea.toLowerCase() === areaAnswer.toLowerCase()) {
        purchaseArea = suppliedArea;
      }
      if (!Array.isArray(result.reply) || result.reply.some((item: unknown) => typeof item !== "string" || !item.trim())) continue;
      const beforeCard: string[] = result.reply.map(formatDotMessage);
      const plain = beforeCard.join("\n\n");
      const card = typeof result.card_text === "string" ? result.card_text.trim() : "";
      const after = typeof result.after_card === "string" ? result.after_card.trim() : "";
      const raw = [plain, card, after].filter(Boolean).join("\n\n");
      const comparable = (text: string) => formatDotMessage(text).replace(/\s+/g, " ").trim().toLowerCase();
      if (typeof plain !== "string" || !plain.trim() || !validLookupClaim(raw) || !leadFacing(raw) || shutsDownNewInbound(raw) || comparable(raw) === comparable(lastReply) ||
          (input.qualityCheck && repeats(plain) && !result.buttons?.includes("live"))) continue;
      const selected = [...new Set<Button>(step === 9 ? ["live","portal"] : result.buttons)];
      if (reoffersAssessment(raw,selected) || !validLate(step, raw, selected) || (step !== 9 && selected.includes("live"))) continue;
      if ((step === 5 && !selected.includes("assessment")) || (step === 7 && !selected.includes(backupScore === 100 ? "application" : "portal")) || (step === 8 && gapStep && !selected.includes("portal"))) continue;
      const plainBubbleCount = beforeCard.length + Number(Boolean(after));
      const hasLinkInText = /(?:https?:\/\/|www\.)/i.test(raw);
      const hasCard = selected.length > 0;
      const sendsAssessment = selected.includes("assessment");
      if (step !== 9 && !(step === 8 && gapStep) && (plainBubbleCount > 2 || hasLinkInText ||
          (hasCard ? !card || /[\r\n]/.test(card) : Boolean(card || after)) ||
          (sendsAssessment && (selected.length !== 1 || plainBubbleCount !== 2 || !after)))) continue;
      const fields: Fields = {};
      if (hasCard) fields.dot_links_sent = [...new Set([...(thread.fields.dot_links_sent ?? []), ...selected])];
      if (step === 9) fields.dot_live_invite_event = context.liveEvent;
      if (recovery) fields.dot_recovery_pending = false;
      if (sendsAssessment) fields.assessment_offered = false;
      else if (typeof result.assessment_offered === "boolean") fields.assessment_offered = result.assessment_offered;
      for (const key of ["state", "plan", "plan_reason", "timeline", "purchase_area", "follow_up_subject"] as const) {
        const value = result.fields[key];
        if (typeof value === "string" && value.trim()) fields[key] = redact(value).slice(0, 250);
      }
      for (const key of ["start_date", "follow_up_date"] as const) {
        const date = result.fields[key];
        if (typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date) &&
            Number.isFinite(Date.parse(date)) && new Date(date).toISOString().startsWith(date)) fields[key] = date;
      }
      const source = [context.inbound, ...context.history.filter((turn) => turn.role === "user").map((turn) => turn.content)].join("\n");
      const latestScore = result.fields.score;
      const supportedScore = (value: number) => value === lookup?.readiness_score ||
        value === thread.fields.readiness_score ||
        new RegExp("(?:^|\\b)" + value + "(?:\\s*(?:%|percent|readiness)|\\s*$)", "im").test(source);
      // General percentages may be explained as a range. Individual results require a known score.
      const program = result.program_topic;
      const scoreText = program === "five_percent_down"
        ? raw.replace(/\b5\s*%\s+down\b/gi, "") : raw;
      const claims = [...scoreText.replace(/\b0\s*%?\s*(?:[–—-]|to)\s*100\s*%/g, "").matchAll(/\b(\d+)\s*%/g)];
      if (Number.isInteger(latestScore) && latestScore >= 0 && latestScore <= 100 && supportedScore(latestScore)) {
        fields.score = fields.readiness_score = latestScore;
      }
      if (step === 9) {
        if (backupDate) Object.assign(fields, { timeline: inbound, follow_up_date: backupDate, follow_up_subject: subject, dot_follow_up_v118: true });
        else if (ready || declinedPlan || !fields.follow_up_date || fields.follow_up_date < calendar.today ||
          !fields.follow_up_subject || !/\b(?:tomorrow|next|weeks?|months?|days?|years?|january|february|march|april|may|june|july|august|september|october|november|december)\b|\d{4}-\d{2}-\d{2}/i.test(inbound)) {
          delete fields.follow_up_date;
          delete fields.follow_up_subject;
        }
      }
      if (plan) fields.plan = redact(plan);
      if (step === 7 && typeof suppliedScore === "number") fields.score = fields.readiness_score = suppliedScore;
      if (confirmedState) fields.state = confirmedState;
      if (purchaseArea) fields.purchase_area = purchaseArea;
      if (thread.prephubLookupAttempted) {
        if (!lookup && !thread.prephubLookupUnavailable) fields.dot_lookup_retry_asked = true;
        if (typeof lookupScore === "number") fields.score = fields.readiness_score = lookupScore;
        if (lookup) fields.dot_lookup_retry_asked = false;
      }
      const suppliedGaps: Record<string, RegExp> = {
        credit: /\bcredit\b/i, taxes: /\b(?:tax|taxes|returns)\b/i,
        "job history": /\b(?:job|work|employment)\b/i, income: /\b(?:income|debts?|dti)\b/i,
      };
      const verifiedGaps = { credit: "credit", taxes: "taxes", "job history": "employment", income: "income" } as const;
      const supportedGaps = (result.fields.gaps ?? []).filter((gap: keyof typeof verifiedGaps) =>
        Object.hasOwn(verifiedGaps, gap) &&
        (lookup?.areas[verifiedGaps[gap]] === "missing" || suppliedGaps[gap].test(source)));
      if (gapStep) fields.gaps = fields.prep_gaps = knownGaps;
      else if (supportedGaps.length) fields.gaps = fields.prep_gaps = supportedGaps;
      if (!greeted && greeting.test(raw.trim())) fields.dot_greeted = true;
      if (result.clarification) fields.dot_clarified = true;
      if (lookup) fields.dot_status_note = "readiness";
      return {
        ...empty, step, expectedStep: expected, advanced: forward(step), creditPhase, text: formatDotMessage(plain), cardText: card, afterCard: formatDotMessage(after), fields,
        ...(step === 5 ? exactAssessment : step === 9 ? asLive(fields) : step === 8 && gapStep ? makeAreaReply() :
          step === 7 && typeof backupScore === "number" && /\?/.test(raw) ? asScore(backupScore) : { beforeCard }),
        stage: sendsAssessment ? "opener_sent" as const : step === 9 || step === 10 ? "live_invited" as const : plan ? "plan_chosen" as const : gapStep ? "gap_named" as const : result.stage as Stage,
        opener: sendsAssessment,
        handoff: Boolean(result.handoff), waitForState: Boolean(result.wait_for_state),
        buttons: selected.map((key) => ({ type: "url" as const, caption: links[key][0], url: links[key][1] })),
      };
    } catch {
      // The next draft uses the same approved sheet and the simpler retry format.
    }
  }
  if (input.qualityCheck) return empty;
  const step = expected ?? Math.max(1, Math.min(8, prior.step)) as Step;
  const fallback = (stage: Stage, text: string, fields: Fields = {}) => ({
    ...empty, step, expectedStep: expected, advanced: forward(step), stage, text,
    fields: { ...fields, dot_reply_fallback: { id:"", stage, reason:"plain_ai_backup" as const } },
  });
  if (step === 5) {
    if (thread.fields.dot_links_sent?.includes("assessment")) {
      return fallback(currentStage, "Use the link I sent above, and let me know when you're done. I'll be here waiting! 😊");
    }
    return { ...fallback("opener_sent", exactAssessment.text, {
      assessment_offered: false, dot_links_sent: [...(thread.fields.dot_links_sent ?? []), "assessment"],
    }), ...exactAssessment, opener: true, cardText: "Tap below 👇", buttons: [forLink("assessment")] };
  }
  if (step === 6 && typeof suppliedScore !== "number" && typeof thread.fields.readiness_score !== "number")
    return fallback("assessment_started", "What was your readiness score?");
  if (step === 7 && typeof backupScore === "number")
    return { ...fallback(backupScore === 100 ? "score_100" : "score_shared", "", {score:backupScore,readiness_score:backupScore}), ...asScore(backupScore) };
  if (step === 8 && gapStep)
    return { ...fallback("gap_named", "", {gaps:knownGaps,prep_gaps:knownGaps}), ...makeAreaReply() };
  if (step === 10) return fallback("live_invited", "Thanks for chatting with me! Take care 😊");
  if (!place && step <= 2) return fallback("state_asked", "Are you looking to buy in Florida or Georgia?");
  if (place && step === 3 && !thread.fields.purchase_area) {
    const max = place === "Florida" ? "$35,000" : "$12,500";
    return fallback("state_known", "Eligible buyers in " + place + " may qualify for up to " + max +
      " toward down payment or closing costs.\n\nWhat part of " + place + " are you looking to buy in?", {state:confirmedState ?? thread.fields.state});
  }
  if (step === 4 && !thread.fields.dot_links_sent?.includes("assessment")) return fallback("state_known",
    "Would you like me to send you the link to the free First-Time Homebuyer Readiness Assessment? There’s no credit check.",
    {purchase_area:purchaseArea,assessment_offered:true});
  return empty;
}
