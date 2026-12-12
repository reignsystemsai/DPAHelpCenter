import { assessmentOpener } from "./index.ts";

export type Turn = { role: "user" | "assistant"; content: string };
export type SavedFields = {
  state?: "FL" | "GA";
  readiness_score?: number;
  prep_gaps?: string[];
  score?: number;
  gaps?: string[];
  plan?: string;
  plan_reason?: string;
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
      required: ["state", "score", "gaps", "plan", "plan_reason", "start_date", "timeline"],
      properties: {
        state: { enum: ["FL", "GA", null] }, score: { enum: [0, 25, 50, 75, 100, null] },
        gaps: { type: ["array", "null"], items: { type: "string" } },
        plan: { type: ["string", "null"] }, plan_reason: { type: ["string", "null"] },
        start_date: { type: ["string", "null"] },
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
  { name: "Credit", terms: /\b(?:credit(?: score| history)?)\b/i },
  { name: "Income & debts", terms: /\b(?:income|debts?|dti)\b/i },
  { name: "Work history", terms: /\b(?:work(?: history)?|employment(?: history)?|job history)\b/i },
  { name: "Taxes", terms: /\b(?:tax(?:es| returns?| history)?|filing history)\b/i },
] as const;

export function reportedScore(message: string): number | undefined {
  const value = (message.match(bareScore) ?? message.match(statedScore))?.[1];
  if (value === undefined) return;
  return readinessValues[value.toLowerCase().replaceAll("-", " ")] ?? Number(value);
}

function nextLiveDate(now: Date): string {
  const eastern = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York", year: "numeric", month: "numeric", day: "numeric",
    hour: "numeric", hourCycle: "h23",
  }).formatToParts(now);
  const part = (type: string) => Number(eastern.find((value) => value.type === type)?.value);
  const lastTuesday = (month: number) => {
    const last = new Date(Date.UTC(part("year"), month, 0));
    last.setUTCDate(last.getUTCDate() - (last.getUTCDay() + 5) % 7);
    return last;
  };
  let date = lastTuesday(part("month"));
  if (date.getUTCDate() < part("day") || (date.getUTCDate() === part("day") && part("hour") >= 19)) {
    date = lastTuesday(part("month") + 1);
  }
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric" }).format(date);
}

type ScoreReply = {
  mode: "lookup" | "application" | "gap" | "remaining";
  score: number | null;
  verified: boolean;
  gaps: string[];
  nextAction: string;
};

async function writeScoreReply(config: Config, details: ScoreReply): Promise<string> {
  const invite = details.mode === "gap";
  const session = invite ? nextLiveDate(new Date()) : null;
  const prompt = config.playbook + "\n\nThis is a readiness-only turn. The opening paragraph must literally include Congratulations or Congrats, then an exclamation mark and an emoji. Keep the score out of the opening and put a blank line after it. Use one idea per short paragraph separated by a blank line. Use only the provided score and gaps. For lookup, offer both assessment email and PREPHUB sign-in to name the missing areas. Do not assume an email was already provided. For application, point them to the secure application and ask the supplied question. For remaining, direct them to sign in and name the missing areas. For gap, write the supplied percentage explicitly as a number with a % sign in progress, and name the remaining areas. Put the portal instruction in next_action. In invite, explicitly write the supplied date and 7 PM ET. Add the benefits of attending. Encourage them to finish their step and attend. Keep each section distinct. Use the supplied session date exactly, including its abbreviated month. The closing should mention the check-back when documents are requested and looking forward to seeing them live, then write a separate final sentence beginning with Tap Save my live spot. A document upload instruction must say to upload inside PREPHUB in the same sentence. Never ask them to send documents here. Never include private details, dollar amounts, or credit scores. Use the approved invitation voice: bring your questions, get guidance, and stay accountable to your homeownership goals.";
  const sections = invite ? ["opening", "progress", "next_action", "invite", "closing"] : ["opening", "next_action"];
  const format = {
    type: "json_schema", name: "dot_readiness_reply", strict: true,
    schema: { type: "object", additionalProperties: false, required: sections,
      properties: Object.fromEntries(sections.map((section) => [section, { type: "string" }])) },
  };
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await config.fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: { authorization: "Bearer " + config.apiKey, "content-type": "application/json" },
      body: JSON.stringify({
        model: config.model, store: false, max_output_tokens: 380,
        instructions: prompt + (attempt ? "\nReview the opener, supplied facts, portal-only upload, and final action before answering." : ""),
        input: JSON.stringify({ ...details, live_session: session ? session + " at 7 PM ET" : null }),
        text: { format },
      }),
      signal: AbortSignal.timeout(7200),
    }).catch(() => null);
    if (!response?.ok) continue;
    const data = await response.json() as { status?: string; output?: ModelItem[] };
    const item = data.output?.flatMap((output) => output.content ?? []).find((output) => output.type === "output_text");
    if (data.status !== "completed" || !item?.text) continue;
    const reply = JSON.parse(item.text) as Record<string, unknown>;
    const paragraphs = sections.map((section) => boundedText(reply[section], 420).replace(/\s*\r?\n\s*/g, " "));
    if (paragraphs.some((paragraph) => !paragraph)) continue;
    const opening = paragraphs[0] ?? "";
    const text = paragraphs.join("\n\n");
    if (!/\b(?:congratulations|congrats)\b/i.test(opening) || !/!.*\p{Extended_Pictographic}/u.test(opening) ||
        text.length > 850 || !(details.mode === "lookup" ? /\bemail\b/i.test(text) && /\b(?:log|sign) in to PREPHUB\b/i.test(text) : nextStep(text)) ||
        /[$€£]|\b(?:fico|ssn|social security|bank account|pay stubs?|bank statements?|credit reports?)\b/i.test(text) ||
        /\b(?:show|see|explore)\b[^.!?\n]*\bplan that fits\b/i.test(text)) continue;
    const scores = [...text.matchAll(/\b(\d+)\s*(?:%|percent)/gi)].map((match) => Number(match[1]));
    if (scores.some((score) => score !== details.score) || (details.verified && details.score !== null && !scores.length)) continue;
    const documentInstructions = paragraphs.filter((paragraph) => /\b(?:upload|send|share|give|provide|reply with)\b[^.!?\n]*\b(?:tax returns?|documents?)\b/i.test(paragraph) && !/\bcheck back\b/i.test(paragraph));
    if (documentInstructions.some((paragraph) => /\b(?:send|share|give|provide|reply with|here|in (?:this )?chat|(?:by|via) DM)\b/i.test(paragraph) ||
        (/\bupload\b[^.!?\n]*\b(?:tax returns?|documents?)\b/i.test(paragraph) &&
        !/\bupload\b[^.!?\n]*\b(?:in|inside|to|through) PREPHUB\b/i.test(paragraph)))) continue;
    if (invite && (!text.toLowerCase().replaceAll(".", "").includes(session!.toLowerCase()) || !/\b7(?::00)?\s*p\.?m\.?\s*ET\b/i.test(text) ||
        !/\bPREPHUB Live\b/i.test(text) || !/\bsave my live spot\b/i.test(text))) continue;
    if (details.gaps.includes("Taxes") && (!/\b(?:(?:2|two) most recent|last (?:2|two)) tax returns\b/i.test(text) ||
        !documentInstructions.length || !/\bcheck (?:back|in)\b/i.test(text))) continue;
    return text;
  }
  throw new Error("dot_readiness_reply_unavailable");
}

async function sharedStatusReply(input: Input, decision: Decision, config: Config, reported?: number): Promise<Decision | null> {
  const status = input.thread.prephubStatus;
  if (status === undefined) return null;
  if (!status) {
    if (input.thread.fields.dot_email_asked) return null;
    if (reported !== undefined) Object.assign(decision.fields, { readiness_score: reported, score: reported });
    decision.fields.dot_email_asked = true;
    const text = await writeScoreReply(config, { mode: "lookup", score: reported ?? null, verified: false,
      gaps: [], nextAction: "Offer PREPHUB sign-in to name their gaps, or ask for the assessment email." });
    return { ...decision, text, buttons: [prephubLogin], stage: inferredStage(input, decision) };
  }

  decision.fields.dot_status_note = "readiness";
  const keys = ["credit", "income", "employment", "taxes"] as const;
  const gaps = keys.flatMap((key, index) => status.areas[key] === "missing" ? [gapPlans[index].name] : []);
  return scoreStep(input, decision, config, status.readiness_score ?? undefined, gaps, true);
}

const gapActions: Record<string, string> = {
  Credit: "Choose a credit plan inside PREPHUB.",
  "Income & debts": "Update the income and debts section inside PREPHUB.",
  "Work history": "Update your work history inside PREPHUB.",
  Taxes: "Take care of your tax situation and upload your two most recent tax returns in PREPHUB when you have them.",
};

async function scoreStep(
  input: Input, decision: Decision, config: Config, score: number | undefined, gaps: readonly string[], verified = false,
): Promise<Decision> {
  const saved = { ...input.thread.fields, ...decision.fields };
  if (score !== undefined) Object.assign(decision.fields, { readiness_score: score, score });
  const currentScore = score ?? (verified ? null : saved.readiness_score ?? saved.score ?? null);
  if (currentScore === 100) {
    const question = !saved.timeline ? "When are you hoping to buy?"
      : !saved.state ? "Are you planning to buy in Florida or Georgia?"
      : "What city or area are you looking in?";
    const text = await writeScoreReply(config, { mode: "application", score: 100, verified, gaps: [], nextAction: question });
    return { ...decision, text, buttons: [application], stage: "score_100" };
  }

  const names = gapPlans.filter((plan) => gaps.some((gap) => plan.terms.test(gap))).map((plan) => plan.name);
  if (names.length) {
    Object.assign(decision.fields, { prep_gaps: names, gaps: names });
    const text = await writeScoreReply(config, { mode: "gap", score: currentScore, verified, gaps: names,
      nextAction: names.map((name) => gapActions[name]).join(" ") });
    return { ...decision, text, buttons: live, toolsUsed: [...decision.toolsUsed, "send_live_invite"], stage: "live_invited" };
  }

  const text = await writeScoreReply(config, { mode: "remaining", score: currentScore, verified, gaps: [],
    nextAction: "Log in to PREPHUB and tell me which areas are left." });
  return { ...decision, text, buttons: [prephubLogin], stage: inferredStage(input, decision) };
}

const assistanceAmountQuestion = /\b(?:how much|what amount|how many dollars)\b.*\b(?:get|receiv\w*|offer\w*|provid\w*|assistance|help|grant|available)\b|\b(?:how much|what amount)\b[?!. ]*$/i;
const generalQualificationQuestion = /^(?:hi[,!. ]+|hey[,!. ]+)?(?:how (?:do|can) (?:i|we) qualify|what (?:do (?:i|we) need|does it take) to qualify)(?:\s+for (?:down payment assistance|dpa|(?:a |an )?(?:home|mortgage|loan)))?[?!. ]*$/i;
const signOffPattern = /^(?:thanks(?: so much| a lot| again)?|thank you(?: so much| again)?|have (?:a |an )?(?:great|good|nice|wonderful) (?:weekend|day|night|evening)|take care|talk (?:to you )?(?:soon|later)|see you(?: later| soon)?|bye)(?:[,!. ]+(?:have (?:a |an )?(?:great|good|nice|wonderful) (?:weekend|day|night|evening)|take care|talk (?:to you )?(?:soon|later)|see you(?: later| soon)?|bye))?[\p{Extended_Pictographic}\p{Emoji_Modifier}\uFE0F\s!.]*$/iu;

function nextStatedWeekday(message: string, now: number): string | undefined {
  const hit = message.match(/\bnext (sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i);
  if (!hit) return;
  const date = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(now);
  const day = new Date(date + "T00:00:00Z");
  const names = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
  const distance = (names.indexOf(hit[1].toLowerCase()) - day.getUTCDay() + 7) % 7 || 7;
  day.setUTCDate(day.getUTCDate() + distance);
  return day.toISOString().slice(0, 10);
}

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
  if (!saved.state && !input.thread.opener_sent && assistanceAmountQuestion.test(input.message ?? "")) {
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
  const reason = boundedText(fields.plan_reason, 240);
  const timeline = boundedText(fields.timeline, 500);
  const date = boundedText(fields.start_date, 10);
  if (plan) next.plan = plan;
  if (reason) next.plan_reason = reason;
  if (timeline) next.timeline = timeline;
  if (/^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date))) next.start_date = date;
  return next;
}

function formatText(value: unknown, extended: boolean): string {
  const text = boundedText(value, extended ? 800 : 1_000);
  if (extended) return text.split(/\r?\n+/).map((paragraph) => paragraph.trim()).filter(Boolean).join("\n\n");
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

function safeModelText(value: unknown, extended = false): string {
  const text = formatText(value, extended);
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
    if (!input.thread.opener_sent && generalQualificationQuestion.test(message)) {
      return { ...decision, opener: true, text: assessmentOpener(boundedText(input.firstName, 60)),
        buttons: [assessment], toolsUsed: ["send_full_opener"], stage: "opener_sent" };
    }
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
      const statusReply = await sharedStatusReply(input, decision, config, score);
      if (statusReply) return statusReply;
      if (score !== undefined && input.thread.prephubStatus === null) {
        Object.assign(decision.fields, { readiness_score: score, score });
        const text = await writeScoreReply(config, { mode: "lookup", score, verified: false, gaps: [],
          nextAction: "Offer PREPHUB sign-in to name their gaps, or ask for the assessment email." });
        return { ...decision, text,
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
      return scoreStep(input, decision, config, score, gaps);
    }
  }

  const signingOff = input.event === "inbound" && signOffPattern.test(input.message?.trim() ?? "");
  const lastAssistant = input.thread.history.findLast((turn) => turn.role === "assistant")?.content ?? "";
  const standaloneState = /^\s*(?:florida|georgia|fl|ga)[.!?]*\s*$/i.test(input.message ?? "");
  const stateQuestion = stateQuestionPattern.test(lastAssistant);
  const clarifyState = input.event === "inbound" && standaloneState && !stateQuestion;
  const context = {
    first_name: boundedText(input.firstName, 60),
    today_eastern: new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(now),
    next_prephub_live: nextLiveDate(new Date(now)) + " at 7 PM ET",
    wrapping_up: signingOff,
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
    : signingOff ? config.playbook + "\n\nThis message is a closing. Write a warm sign-off, with no question, new ask, or link." : config.playbook;
  const transcript: unknown[] = [{ role: "user", content: JSON.stringify(context) }];
  const deadline = now + 18_000;
  let repaired = false;
  let repairFallback = "";
  let repairStage: Stage | undefined;
  const finish = async (text: string, modelStage?: Stage) => {
    if (input.event === "inbound" && !decision.handoff && !decision.opener && !decision.requestSms &&
        (decision.fields.score !== undefined || (decision.fields.gaps?.length &&
          (input.thread.fields.readiness_score ?? input.thread.fields.score ?? 100) < 100))) {
      if (decision.fields.score !== undefined) {
        const statusReply = await sharedStatusReply(input, decision, config, decision.fields.score);
        if (statusReply) return statusReply;
      }
      return scoreStep(input, decision, config, decision.fields.score, decision.fields.gaps ??
        input.thread.fields.prep_gaps ?? input.thread.fields.gaps ?? []);
    }
    decision.text = protectDmReply(text);
    const planConfirmed = Boolean(decision.fields.plan) && !decision.handoff && !decision.requestSms;
    if (planConfirmed) {
      decision.buttons = live;
      if (!decision.toolsUsed.includes("send_live_invite")) decision.toolsUsed.push("send_live_invite");
    }
    decision.stage = planConfirmed ? (decision.fields.start_date ? "start_date_set" : "plan_chosen")
      : inferredStage(input, decision, modelStage);
    decision.waitForState = input.event === "inbound" && !input.thread.opener_sent && !decision.handoff &&
      !(decision.fields.state ?? input.thread.fields.state) && assistanceAmountQuestion.test(input.message ?? "") && stateQuestionPattern.test(text);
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
        ...(clarifyState || signingOff || repaired ? {} : {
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
      const planConfirmed = Boolean(decision.fields.plan) && !decision.handoff && !decision.requestSms;
      const text = safeModelText(reply.text, planConfirmed);
      const neutral = !clarifyState || !/\b(?:assessment|score|buy(?:ing)?|homebuying|assistance|qualify|\d+|you(?:’re|'re| are) in|you live)\b/i.test(text);
      const needsState = input.event === "inbound" && !clarifyState && !decision.handoff &&
        !input.thread.opener_sent && !(decision.fields.state ?? input.thread.fields.state) &&
        assistanceAmountQuestion.test(input.message ?? "");
      const advances = signingOff ? Boolean(text) && !text.includes("?") && !decision.buttons.length
        : nextStep(text) && (!needsState || stateQuestionPattern.test(text));
      if (neutral && advances) return finish(text, reply.conversation_stage);
      if (repaired) return finish(repairFallback, repairStage);
      repaired = true;
      repairStage = reply.conversation_stage;
      const action = forwardFallback(input, decision, clarifyState);
      const first = Array.from(new Intl.Segmenter("en", { granularity: "sentence" }).segment(text))[0]?.segment.trim();
      repairFallback = signingOff ? "It was a pleasure talking to you. I look forward to seeing you!"
        : neutral && first && !first.endsWith("?") ? first + "\n\n" + action : action;
      transcript.push(...data.output, {
        role: "user",
        content: clarifyState
          ? "Rewrite your last reply as a neutral acknowledgement of the word they typed and one open-ended question."
          : signingOff ? "Write a warm sign-off in one or two sentences with no question or next task."
          : planConfirmed ? "Rewrite as a well-spaced plan confirmation in Doug’s voice. Affirm any known timeline and date without asking again. Invite them to PREPHUB Live, and end with a concrete PREPHUB task."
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
          if (updates.start_date) {
            updates.start_date = nextStatedWeekday(input.message ?? "", now) ?? updates.start_date;
          }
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

export const runDotAgent = decideDotReply;

