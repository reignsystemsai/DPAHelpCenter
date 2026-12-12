import { assessmentOpener } from "./index.ts";

export type Turn = { role: "user" | "assistant"; content: string };
export type SavedFields = {
  state?: "FL" | "GA";
  readiness_score?: number;
  prep_gaps?: string[];
  score?: number;
  gaps?: string[];
  plan?: string;
  start_date?: string;
  timeline?: string;
  dot_email_asked?: boolean;
  dot_email_retry_asked?: boolean;
  dot_status_note?: "readiness" | "call" | "reply";
};
export type Thread = {
  history: Turn[];
  fields: SavedFields;
  opener_sent: boolean;
  timer_started_at?: string | null;
  last_inbound_at?: string | null;
  handoff?: boolean;
  conversation_stage?: Stage;
  last_dm_at?: string | null;
  prephubStatus?: PrephubStatus | null;
  prephubLookupAttempted?: boolean;
  smsContext?: "available" | "pending" | "recorded" | "unavailable";
};
type Button = { type: "url"; caption: string; url: string };
export type Decision = {
  text: string;
  buttons: Button[];
  fields: SavedFields;
  opener: boolean;
  handoff: boolean;
  waitForState: boolean;
  toolsUsed: string[];
  requestSms?: boolean;
  stage: Stage;
};
type Input = {
  firstName: string;
  thread: Thread;
  event: "inbound" | "timeout";
  message?: string;
};
export type PrephubStatus = {
  readiness_score: number | null;
  areas: Record<"credit" | "income" | "employment" | "taxes", "done" | "missing" | "unknown">;
  plan_requested: "self" | "review" | "full" | "sweep" | null;
  last_login: string | null;
  last_daisy_call: { status: string; at: string } | null;
};

type Config = { apiKey: string; model: string; playbook: string; fetch: typeof fetch };
type ModelItem = {
  type: string;
  name?: string;
  arguments?: string;
  call_id?: string;
  content?: { type: string; text?: string }[];
};

const DAY_MS = 86_400_000;
const tools = [
  {
    type: "function", name: "send_full_opener",
    description: "Send the exact Juelz PREPHUB opener with the saved state line when appropriate and Start assessment button. Use only when they are ready for the assessment, explicitly name Florida or Georgia in response to the area question, or a valid unanswered-state timer fires. Never use for greetings or when already sent.",
    strict: true, parameters: { type: "object", properties: {}, required: [], additionalProperties: false },
  },
  {
    type: "function", name: "save_fields",
    description: "Call only when the latest message supplies at least one new or changed fact worth saving. Never call with an all-null update or repeat already saved values. Use null for fields to leave as they are. Set state only when the person explicitly says where they want to buy. Save state before using send_full_opener so the state line matches.",
    strict: true, parameters: {
      type: "object", additionalProperties: false,
      required: ["state", "score", "gaps", "plan", "start_date", "timeline"],
      properties: {
        state: { enum: ["FL", "GA", null] }, score: { enum: [0, 25, 50, 75, 100, null] },
        gaps: { type: ["array", "null"], items: { type: "string" } },
        plan: { type: ["string", "null"] }, start_date: { type: ["string", "null"] },
        timeline: { type: ["string", "null"] },
      },
    },
  },
  {
    type: "function", name: "send_live_invite",
    description: "Include both PREPHUB Live registration and PREPHUB sign-in buttons. Use when the invitation is helpful or requested. Do not invent an event date.",
    strict: true, parameters: { type: "object", properties: {}, required: [], additionalProperties: false },
  },
  {
    type: "function", name: "handoff_to_doug",
    description: "Request Doug's help when the person asks to speak with him or needs a human for rates, legal advice, personal eligibility, or another complex issue.",
    strict: true, parameters: { type: "object", properties: {}, required: [], additionalProperties: false },
  },
];

const requestSmsTool = {
  type: "function", name: "offer_sms_updates",
  description: "Offer the official SMS-only disclosure if the person explicitly asks for texts or agrees they want to discuss receiving text updates. Never collect phone numbers in this tool and never record consent yourself.",
  strict: true, parameters: { type: "object", properties: {}, required: [], additionalProperties: false },
};

const assessment: Button = { type: "url", caption: "Start assessment", url: "https://www.dpahelpcenter.com/" };
const prephubLogin: Button = { type: "url", caption: "Log in to PREPHUB", url: "https://www.dpahelpcenter.com/prephub/" };
const application: Button = { type: "url", caption: "Start application", url: "https://www.dpahelpcenter.com/application/" };
const live: Button[] = [
  { type: "url", caption: "Save my live spot", url: "https://www.dpahelpcenter.com/webinar/prephub-live/?utm_source=instagram" },
  prephubLogin,
];
const stages = ["new", "state_asked", "state_known", "opener_sent", "assessment_started", "score_shared",
  "gap_named", "plan_chosen", "start_date_set", "score_100", "live_invited", "handoff"] as const;
export type Stage = typeof stages[number];
const stateQuestionPattern = /(?:florida\s+or\s+georgia|georgia\s+or\s+florida)[^?]*\?/i;
const readinessValues: Record<string, number> = {
  zero: 0, "twenty five": 25, fifty: 50, "seventy five": 75, "one hundred": 100, hundred: 100,
};
const scoreValue = "(0|25|50|75|100|zero|twenty[ -]five|fifty|seventy[ -]five|(?:one )?hundred)";
const bareScore = new RegExp("^" + scoreValue + "(?:\\s*(?:%|percent))?[.!?]*$", "i");
const statedScore = new RegExp(
  "\\b(?:i (?:got|scored)|(?:(?:my )?(?:prephub|readiness|assessment) score|my score|^score)\\s*(?:is|was|of|:|=))\\s*(?:a\\s+)?" +
    scoreValue + "(?![\\w/]|[.,]\\d|\\s*(?:dollars?|bucks?|points? of)\\b)", "i",
);
const gapPlans = [
  { name: "Credit", terms: /\b(?:credit(?: score| history)?)\b/i, button: { type: "url", caption: "View credit plans", url: "https://www.dpahelpcenter.com/credit/#cp-plan-options" } },
  { name: "Income & debts", terms: /\b(?:income|debts?|dti)\b/i, button: { type: "url", caption: "Income & debt plan", url: "https://www.dpahelpcenter.com/dti/" } },
  { name: "Work history", terms: /\b(?:work(?: history)?|employment(?: history)?|job history)\b/i, button: { type: "url", caption: "Work history plan", url: "https://www.dpahelpcenter.com/employment/" } },
  { name: "Taxes", terms: /\b(?:tax(?:es| returns?| history)?|filing history)\b/i, button: { type: "url", caption: "Tax plan", url: "https://www.dpahelpcenter.com/taxes/" } },
] as const;

export function reportedScore(message: string): number | undefined {
  const value = (message.match(bareScore) ?? message.match(statedScore))?.[1];
  if (value === undefined) return;
  return readinessValues[value.toLowerCase().replaceAll("-", " ")] ?? Number(value);
}

function sharedStatusReply(input: Input, decision: Decision, reported?: number): Decision | null {
  const status = input.thread.prephubStatus;
  if (status === undefined) return null;
  if (!status) {
    if (input.thread.fields.dot_email_asked) return null;
    if (reported !== undefined) Object.assign(decision.fields, { readiness_score: reported, score: reported });
    decision.fields.dot_email_asked = true;
    return { ...decision, text: "You can log in to PREPHUB and tell me the areas, or give me the email you used and I’ll look it up for you.",
      buttons: [prephubLogin],
      stage: inferredStage(input, decision) };
  }

  const score = status.readiness_score;
  const saved = { ...input.thread.fields, ...decision.fields };
  decision.fields.dot_status_note = "readiness";
  if (score === 100) {
    const question = !saved.timeline ? "When are you hoping to buy?"
      : !saved.state ? "Are you planning to buy in Florida or Georgia?"
      : "What city or area are you looking in?";
    return { ...decision, text: "PREPHUB shows 100% readiness. You can start your secure application. " + question,
      buttons: [application], stage: "score_100" };
  }

  const keys = ["credit", "income", "employment", "taxes"] as const;
  const missing = keys.flatMap((key, index) => status.areas[key] === "missing" ? [gapPlans[index].name] : []);
  const lastReply = input.thread.history.findLast((turn) => turn.role === "assistant")?.content ?? "";
  if (/^(?:yes|sure|please|show me)[.! ]*$/i.test(input.message ?? "") &&
      /want me to (?:point you to the plan you requested|show you the plan that fits)\?/i.test(lastReply)) {
    const plans = keys.flatMap((key, index) => status.areas[key] === "missing" ? [gapPlans[index].button] : []);
    const buttons = status.plan_requested ? [gapPlans[0].button]
      : plans.length && plans.length <= 3 ? plans : [prephubLogin];
    return { ...decision, text: "Open PREPHUB to review your plan options. Which step would you like help with?",
      buttons, stage: "gap_named" };
  }
  const knownAreas = keys.every((key) => status.areas[key] === "done" || status.areas[key] === "missing");
  const displayScore = score === null ? "" : ` at ${score}%`;
  const progress = knownAreas && missing.length && (score === null || missing.length * 25 === 100 - score)
    ? `PREPHUB shows ${score === null ? "you have" : score + "% readiness, with"} ${new Intl.ListFormat("en").format(missing).toLowerCase()} left to work on.`
    : score === null ? "I found your PREPHUB record." : `PREPHUB shows your readiness${displayScore}.`;
  const planQuestion = status.plan_requested
    ? "Want me to point you to the plan you requested?"
    : "Want me to show you the plan that fits?";
  return { ...decision, text: progress + " Log in to PREPHUB to see your steps. " + planQuestion,
    buttons: [prephubLogin], stage: knownAreas && missing.length ? "gap_named" : "score_shared" };
}

function scoreStep(input: Input, decision: Decision, score: number | undefined, gaps: readonly string[]): Decision {
  const saved = { ...input.thread.fields, ...decision.fields };
  if (score !== undefined) Object.assign(decision.fields, { readiness_score: score, score });
  const currentScore = score ?? saved.readiness_score ?? saved.score;
  if (currentScore === 100) {
    const question = !saved.timeline ? "When are you hoping to buy?"
      : !saved.state ? "Are you planning to buy in Florida or Georgia?"
      : "What city or area are you looking in?";
    return { ...decision, text: "You’re at 100% readiness. You can start your secure application. " + question,
      buttons: [application], stage: "score_100" };
  }

  const plans = gapPlans.filter((plan) => gaps.some((gap) => plan.terms.test(gap)));
  if (plans.length) {
    const names = plans.map((plan) => plan.name);
    const labels = new Intl.ListFormat("en").format(names);
    Object.assign(decision.fields, { prep_gaps: names, gaps: names });
    return { ...decision, text: "Open your PREPHUB plan for " + labels + ". Which step would you like help with?",
      buttons: plans.length <= 3 ? plans.map((plan) => plan.button) : [prephubLogin],
      stage: inferredStage(input, decision) };
  }

  const remaining = (100 - currentScore!) / 25;
  const noun = remaining === 1 ? "area" : "areas";
  return { ...decision, text: "At " + currentScore + "% you have " + remaining + " " + noun +
    " left. Log in to PREPHUB to see what’s left. Is it credit, income & debts, work history, or taxes?",
    buttons: [prephubLogin], stage: inferredStage(input, decision) };
}

const helpFunnelPattern = /\b(?:qualif\w*|down payment|buy(?:ing)?|assistance|homebuy\w*|house|mortgage)\b/i;

function nextStep(text: string): boolean {
  const parts = Array.from(new Intl.Segmenter("en", { granularity: "sentence" }).segment(text));
  const ending = parts.at(-1)?.segment.trim() ?? "";
  return /\?[”"']?$/.test(ending) || /^(?:please\s+)?(?:tell me|let me know|send me|reply(?:\s+with)?|click|tap|start|complete|take|choose|pick|log in|sign in|register|save your spot|review|visit|open|share|check|book|apply|watch|use|compare)\b/i.test(ending);
}

function inferredStage(input: Input, decision: Decision, modelStage?: Stage): Stage {
  const saved = { ...input.thread.fields, ...decision.fields };
  const prior = input.thread.conversation_stage;
  if (decision.handoff || input.thread.handoff) return "handoff";
  if (decision.opener) return "opener_sent";
  if (decision.toolsUsed.includes("send_live_invite") && decision.buttons.length) return "live_invited";
  if ((saved.readiness_score ?? saved.score) === 100) return "score_100";
  if (saved.start_date) return "start_date_set";
  if (saved.plan) return "plan_chosen";
  if ((saved.prep_gaps ?? saved.gaps)?.length) return "gap_named";
  if ((saved.readiness_score ?? saved.score) != null) return "score_shared";
  if (input.thread.opener_sent && (modelStage === "assessment_started" || prior === "assessment_started")) return "assessment_started";
  if (prior === "live_invited") return prior;
  if (input.thread.opener_sent) return "opener_sent";
  if (saved.state) return "state_known";
  if (stateQuestionPattern.test(decision.text) || prior === "state_asked") return "state_asked";
  return "new";
}

function forwardFallback(input: Input, decision: Decision, clarifyState: boolean): string {
  if (clarifyState) return "What would you like help with today?";
  const saved = { ...input.thread.fields, ...decision.fields };
  if (decision.handoff) return "Tell me what you’d like Doug to focus on when he reviews this.";
  if (decision.toolsUsed.includes("send_live_invite")) return "Tap Save my live spot to register for PREPHUB Live.";
  if (!saved.state && !input.thread.opener_sent && helpFunnelPattern.test(input.message ?? "")) {
    return "Are you looking to buy in Florida or Georgia?";
  }
  if (saved.score === 100) return "Would you like to start your application or talk through timing first?";
  if (saved.start_date) return "What would help you get ready for your start date?";
  if (saved.plan) return "When would you like to start your PREPHUB plan?";
  if (saved.gaps?.length) return "Which PREPHUB plan would you like to explore first?";
  if (saved.score != null) return "What areas did the assessment say you need to work on?";
  if (input.thread.opener_sent && /\b(?:assessment|score)\b/i.test(input.message ?? "")) {
    return "Let me know your score when you finish the assessment.";
  }
  return "What would you like help with today?";
}

const resultSchema = {
  type: "json_schema", name: "dot_instagram_reply", strict: true,
  schema: {
    type: "object", additionalProperties: false, required: ["text", "wait_for_state", "conversation_stage"],
    properties: { text: { type: "string" }, wait_for_state: { type: "boolean" }, conversation_stage: { type: "string", enum: stages } },
  },
};

export function inMessagingWindow(inboundAt: string | null | undefined, now: number): boolean {
  const age = now - Date.parse(inboundAt ?? "");
  return Number.isFinite(age) && age >= 0 && age < DAY_MS;
}

export function redact(value: string): string {
  return value.replace(/\b\d{3}[- ]\d{2}[- ]\d{4}\b/g, "[redacted]")
    .replace(/\b(?:\d[ -]?){9,19}\b/g, "[redacted]");
}

function boundedText(value: unknown, size: number): string {
  return typeof value === "string" ? redact(value).trim().slice(0, size) : "";
}

function fieldUpdates(value: unknown): SavedFields {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const fields = value as Record<string, unknown>;
  const next: SavedFields = {};
  if (fields.state === "FL" || fields.state === "GA") next.state = fields.state;
  if (typeof fields.score === "number" && [0, 25, 50, 75, 100].includes(fields.score)) next.score = fields.score;
  if (Array.isArray(fields.gaps)) {
    const gaps = fields.gaps.slice(0, 10).map((item) => boundedText(item, 160)).filter(Boolean);
    if (gaps.length) next.gaps = gaps;
  }
  const plan = boundedText(fields.plan, 160);
  const timeline = boundedText(fields.timeline, 500);
  const date = boundedText(fields.start_date, 10);
  if (plan) next.plan = plan;
  if (timeline) next.timeline = timeline;
  if (/^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date))) next.start_date = date;
  return next;
}

function formatText(value: unknown): string {
  const text = boundedText(value, 1_000);
  const sentences = new Intl.Segmenter("en", { granularity: "sentence" });
  const parts = text.split(/\r?\n/).flatMap((line) =>
    Array.from(sentences.segment(line.trim()), (part) => part.segment.trim()).filter(Boolean)
  );
  const selected = parts.length > 2 ? [parts[0], parts[parts.length - 1]] : parts;
  return selected.join("\n\n");
}

function solicitsSensitiveData(text: string): boolean {
  return text.split(/\r?\n/).some((line) => {
    if (!/\b(?:SSN|social security number|tax returns?|pay stubs?|bank statements?|bank account(?: number)?|financial documents?|credit reports?)\b/i.test(line)) return false;
    if (/\b(?:never|don't|do not)\s+(?:send|share|upload)\b/i.test(line) &&
        !/\b(?:send|share|upload)\b.*\b(?:here|in (?:this )?chat|by DM)\b.*\b(?:but|or)\b/i.test(line)) return false;
    return /\b(?:send|share|give|provide|reply with|upload|what is|what's|enter|need)\b/i.test(line);
  });
}

function safeModelText(value: unknown): string {
  const text = formatText(value);
  if (solicitsSensitiveData(text) ||
      /the first thing we want to do is find out where you currently stand in the homebuying process/i.test(text)) {
    throw new Error("unsafe_reply");
  }
  return text;
}

export function protectDmReply(text: string): string {
  const financialDetails = /[$€£]|\b(?:dollars?|bucks?|usd|fico|social security|ssn|bank statements?|tax returns?|pay stubs?|credit reports?|financial documents?)\b|\b\d[\d.,]*\s*(?:k|grand)\b/i;
  const individualAmounts = /\b(?:credit score|income|salary|debt(?:s)?|tax(?:es)?|payment|borrow|qualify|assistance)\b/i;
  const numbers = /\b\d+|\b(?:one|two|three|four|five|six|seven|eight|nine|ten|hundred|thousand|million)\b/i;
  const parts = Array.from(new Intl.Segmenter("en", {granularity:"sentence"}).segment(text),
    ({segment}) => segment.trim()).filter(Boolean);
  const safe = parts.filter((part) => !financialDetails.test(part) &&
    !(individualAmounts.test(part) && numbers.test(part.replace(/\b(?:0|25|50|75|100)%/g, ""))));
  if (!safe.length) return text ? "Log in to PREPHUB to review the details and next steps." : "";
  if (safe.length !== parts.length && !nextStep(safe.at(-1)!)) safe.push("Log in to PREPHUB to review your next steps.");
  return safe.length === parts.length ? text : safe.join("\n\n");
}

async function decideDotReply(input: Input, config: Config): Promise<Decision> {
  const decision: Decision = {
    text: "", buttons: [], fields: {}, opener: false, handoff: false, waitForState: false, toolsUsed: [], stage: input.thread.conversation_stage ?? "new",
  };
  if (input.thread.handoff) return decision;
  const now = Date.now();
  if (input.event === "timeout" && (input.thread.opener_sent || !input.thread.timer_started_at ||
      !inMessagingWindow(input.thread.last_inbound_at, now) ||
      now - Date.parse(input.thread.timer_started_at) < 7_200_000 ||
      Date.parse(input.thread.last_inbound_at ?? "") > Date.parse(input.thread.timer_started_at))) return decision;

  if (input.event === "inbound") {
    const message = input.message?.trim() ?? "";
    const score = reportedScore(message);
    if (input.thread.prephubLookupAttempted && !input.thread.prephubStatus) {
      const retryAsked = input.thread.fields.dot_email_retry_asked;
      if (!retryAsked) decision.fields.dot_email_retry_asked = true;
      return { ...decision, text: retryAsked
        ? "Log in to PREPHUB and tell me which areas are left."
        : "Could you double-check the spelling of the email you used on the assessment?",
        buttons: [prephubLogin] };
    }
    const respondingToPlanOffer = /^(?:yes|sure|please|show me)[.! ]*$/i.test(message) &&
      /want me to (?:point you to the plan you requested|show you the plan that fits)\?/i.test(
        input.thread.history.findLast((turn) => turn.role === "assistant")?.content ?? "");
    if (score !== undefined || (input.thread.prephubStatus && (input.thread.prephubLookupAttempted || respondingToPlanOffer ||
        /\b(?:prephub|readiness|assessment|status|progress|score|linked|connected|verified)\b/i.test(message) &&
        !/\b(?:start|take|begin) (?:the |an |my )?assessment\b/i.test(message)))) {
      const statusReply = sharedStatusReply(input, decision, score);
      if (statusReply) return statusReply;
      if (score !== undefined && input.thread.prephubStatus === null) {
        Object.assign(decision.fields, { readiness_score: score, score });
        return { ...decision, text: "Log in to PREPHUB and tell me which areas are left, or send the email you used on the assessment.",
          buttons: [prephubLogin], stage: inferredStage(input, decision) };
      }
    }
    const savedScore = input.thread.fields.readiness_score ?? input.thread.fields.score;
    const namedGaps = gapPlans.filter((plan) => plan.terms.test(message)).map((plan) => plan.name);
    const lastReply = input.thread.history.findLast((turn) => turn.role === "assistant")?.content ?? "";
    const answersGapQuestion = /is it credit, income & debts, work history, or taxes\?|tell me (?:which areas are left|the areas)/i.test(lastReply) &&
      !/\?|\b(?:help|how|what|can|could|do|does|why|where|no|not|except|already|finished)\b/i.test(message);
    const declaresGaps = /\b(?:gaps? (?:are|is)|areas? left (?:are|is)|need to work on|still need (?:to work on)?)\b/i.test(message);
    if (score !== undefined || (savedScore !== undefined && savedScore < 100 && namedGaps.length &&
        (answersGapQuestion || declaresGaps))) {
      const existing = input.thread.fields.prep_gaps ?? input.thread.fields.gaps ?? [];
      const gaps = namedGaps.length && (answersGapQuestion || declaresGaps) ? namedGaps : existing;
      return scoreStep(input, decision, score, gaps);
    }
  }

  const lastAssistant = input.thread.history.findLast((turn) => turn.role === "assistant")?.content ?? "";
  const standaloneState = /^\s*(?:florida|georgia|fl|ga)[.!?]*\s*$/i.test(input.message ?? "");
  const stateQuestion = stateQuestionPattern.test(lastAssistant);
  const clarifyState = input.event === "inbound" && standaloneState && !stateQuestion;
  const context = {
    first_name: boundedText(input.firstName, 60),
    saved_fields: input.thread.fields,
    recent_daisy_call_recorded: Boolean(input.thread.prephubStatus?.last_daisy_call),
    current_funnel_stage: inferredStage(input, decision),
    last_dm_at: input.thread.last_dm_at ?? null,
    history: input.thread.history.map((turn) => ({ role: turn.role, content: redact(turn.content) })),
    current_inbound: input.event === "inbound" ? redact(input.message ?? "") : null,
    event: input.event,
    opener_already_sent: input.thread.opener_sent,
    sms_updates: input.thread.smsContext ?? "unavailable",
    clarify_standalone_state: clarifyState,
  };
  const instructions = clarifyState
    ? config.playbook + "\n\nFor this turn, they only typed a place name. Acknowledge exactly what they typed and ask how you can help or what they mean. Do not mention homebuying, assistance, an amount, a score, or an assessment. Do not say or imply you know where they live or want to buy."
    : config.playbook;
  const transcript: unknown[] = [{ role: "user", content: JSON.stringify(context) }];
  const deadline = now + 18_000;
  let repaired = false;
  let repairFallback = "";
  let repairStage: Stage | undefined;
  const finish = (text: string, modelStage?: Stage) => {
    if (input.event === "inbound" && !decision.handoff && !decision.opener && !decision.requestSms &&
        (decision.fields.score !== undefined || (decision.fields.gaps?.length &&
          (input.thread.fields.readiness_score ?? input.thread.fields.score ?? 100) < 100))) {
      if (decision.fields.score !== undefined) {
        const statusReply = sharedStatusReply(input, decision, decision.fields.score);
        if (statusReply) return statusReply;
      }
      return scoreStep(input, decision, decision.fields.score, decision.fields.gaps ??
        input.thread.fields.prep_gaps ?? input.thread.fields.gaps ?? []);
    }
    decision.text = protectDmReply(text);
    decision.stage = inferredStage(input, decision, modelStage);
    decision.waitForState = input.event === "inbound" && !input.thread.opener_sent && !decision.handoff &&
      !(decision.fields.state ?? input.thread.fields.state) && stateQuestionPattern.test(text);
    return decision;
  };
  for (let round = 0; round < 5; round++) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      if (repaired) return finish(repairFallback, repairStage);
      throw new Error("dot_timeout");
    }
    const response = await config.fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: { authorization: `Bearer ${config.apiKey}`, "content-type": "application/json" },
      body: JSON.stringify({
        model: config.model, instructions, input: transcript,
        ...(clarifyState || repaired ? {} : {
          tools: input.thread.smsContext === "available" && input.event === "inbound" ? [...tools, requestSmsTool] : tools,
          parallel_tool_calls: false,
        }),
        store: false, text: { format: resultSchema },
        max_output_tokens: 700,
      }),
      signal: AbortSignal.timeout(repaired ? Math.min(remaining, 4_000) : remaining),
    }).catch((error) => {
      if (repaired) return null;
      throw error;
    });
    if (!response?.ok) {
      if (repaired) return finish(repairFallback, repairStage);
      throw new Error(`dot_model_http_${response?.status}`);
    }
    const data = await response.json() as { status?: string; output?: ModelItem[] };
    if (data.status !== "completed" || !Array.isArray(data.output)) {
      if (repaired) return finish(repairFallback, repairStage);
      throw new Error("dot_incomplete");
    }
    const calls = data.output.filter((item) => item.type === "function_call");
    if (!calls.length) {
      const item = data.output.flatMap((x) => x.content ?? []).find((x) => x.type === "output_text");
      if (!item?.text) {
        if (repaired) return finish(repairFallback, repairStage);
        throw new Error("dot_empty");
      }
      const reply = JSON.parse(item.text);
      const text = safeModelText(reply.text);
      const neutral = !clarifyState || !/\b(?:assessment|score|buy(?:ing)?|homebuying|assistance|qualify|\d+|you(?:’re|'re| are) in|you live)\b/i.test(text);
      const needsState = input.event === "inbound" && !clarifyState && !decision.handoff &&
        !input.thread.opener_sent && !(decision.fields.state ?? input.thread.fields.state) &&
        /\b(?:qualif\w*|down payment assistance)\b/i.test(input.message ?? "");
      const advances = nextStep(text) && (!needsState || stateQuestionPattern.test(text));
      if (neutral && advances) return finish(text, reply.conversation_stage);
      if (repaired) return finish(repairFallback, repairStage);
      repaired = true;
      repairStage = reply.conversation_stage;
      const action = forwardFallback(input, decision, clarifyState);
      const first = Array.from(new Intl.Segmenter("en", { granularity: "sentence" }).segment(text))[0]?.segment.trim();
      repairFallback = neutral && first && !first.endsWith("?") ? first + "\n\n" + action : action;
      transcript.push(...data.output, {
        role: "user",
        content: clarifyState
          ? "Rewrite your last reply as a neutral acknowledgement of the word they typed and one open-ended question."
          : "Rewrite your last reply in at most two short sentences. It must end with a specific question or one immediate next step. Use this next action when relevant: " + action,
      });
      continue;
    }

    transcript.push(...data.output);
    for (const call of calls) {
      if (!call.name || !call.call_id) throw new Error("invalid_tool_call");
      let accepted = true;
      switch (call.name) {
        case "save_fields": {
          const updates = fieldUpdates(JSON.parse(call.arguments ?? "{}"));
          for (const field of Object.keys(updates) as (keyof SavedFields)[]) {
            const previous = decision.fields[field] ?? input.thread.fields[field];
            if (JSON.stringify(previous) === JSON.stringify(updates[field])) delete updates[field];
          }
          accepted = Object.keys(updates).length > 0;
          if (accepted) Object.assign(decision.fields, updates);
          break;
        }
        case "send_full_opener":
          accepted = !input.thread.opener_sent && !decision.opener && !decision.handoff;
          if (accepted) {
            decision.opener = true;
            decision.text = assessmentOpener(context.first_name);
            decision.buttons = [assessment];
          }
          break;
        case "offer_sms_updates":
          accepted = input.thread.smsContext === "available" && input.event === "inbound" && !decision.handoff;
          decision.requestSms = accepted;
          break;
        case "send_live_invite":
          decision.buttons = live;
          break;
        case "handoff_to_doug":
          decision.handoff = true;
          break;
        default:
          throw new Error("unknown_tool");
      }
      if (accepted) decision.toolsUsed.push(call.name);
      transcript.push({
        type: "function_call_output", call_id: call.call_id,
        output: JSON.stringify(accepted ? { status: "accepted" } : {
          status: call.name === "save_fields" ? "no_changed_fields" : "already_sent_or_handed_off",
        }),
      });
    }
    if (decision.opener || decision.requestSms) return finish(decision.text);
  }
  if (repaired) return finish(repairFallback, repairStage);
  throw new Error("dot_tool_limit");
}

const encouragementStart = /^(?:excellent|congratulations|congrats|nice work|great (?:job|work|start)|well done|way to go|good (?:work|job|start)|you did it|that[’']s (?:great|a great start)|thanks for (?:sharing|finishing))/i;

async function writeEncouragement(config: Config): Promise<string> {
  const fallback = "Nice work finishing the assessment!";
  try {
    const response = await config.fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: { authorization: 'Bearer ' + config.apiKey, "content-type": "application/json" },
      body: JSON.stringify({
        model: config.model, store: false, max_output_tokens: 60,
        instructions: "Write one short, warm opening sentence congratulating someone for completing a homebuyer readiness assessment. Start with encouragement, for example Nice work, Great job, or Congratulations. No numbers, qualification claims, questions, or next steps.",
        input: "Congratulate the person on completing the assessment.",
      }),
      signal: AbortSignal.timeout(2400),
    });
    if (!response.ok) return fallback;
    const data = await response.json() as { output?: ModelItem[] };
    const text = data.output?.flatMap((item) => item.content ?? []).find((item) => item.type === "output_text")?.text?.trim();
    return text && text.length <= 80 && encouragementStart.test(text) &&
      !/[\d?$€£]|[.!][^.!]*[.!]|\b(?:approved|qualify|guarantee|buy|apply|homeowner|loan)\b/i.test(text)
      ? text + (/[.!]$/.test(text) ? "" : "!") : fallback;
  } catch {
    return fallback;
  }
}

export async function runDotAgent(input: Input, config: Config): Promise<Decision> {
  const decision = await decideDotReply(input, config);
  const sharedScore = input.event === "inbound" &&
    (reportedScore(input.message?.trim() ?? "") !== undefined || decision.fields.score !== undefined);
  if (sharedScore && decision.text && !decision.handoff && !input.thread.handoff && !encouragementStart.test(decision.text)) {
    const parts = Array.from(new Intl.Segmenter("en", {granularity:"sentence"}).segment(decision.text),
      ({segment}) => segment.trim()).filter(Boolean);
    const next = parts.length > 2 ? [parts[0], parts.at(-1)].join(" ") : decision.text;
    decision.text = await writeEncouragement(config) + " " + next;
  }
  return decision;
}
