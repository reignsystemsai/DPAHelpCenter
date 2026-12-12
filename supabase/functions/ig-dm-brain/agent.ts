import { assessmentOpener } from "./index.ts";

export type Turn = { role: "user" | "assistant"; content: string };
export type SavedFields = {
  state?: "FL" | "GA";
  score?: number;
  gaps?: string[];
  plan?: string;
  start_date?: string;
  timeline?: string;
};
export type Thread = {
  history: Turn[];
  fields: SavedFields;
  opener_sent: boolean;
  timer_started_at?: string | null;
  last_inbound_at?: string | null;
  handoff?: boolean;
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
};
type Input = {
  firstName: string;
  thread: Thread;
  event: "inbound" | "timeout";
  message?: string;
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
const live: Button[] = [
  { type: "url", caption: "Save my live spot", url: "https://www.dpahelpcenter.com/webinar/prephub-live/?utm_source=instagram" },
  { type: "url", caption: "Log in to PREPHUB", url: "https://www.dpahelpcenter.com/prephub/" },
];
const resultSchema = {
  type: "json_schema", name: "dot_instagram_reply", strict: true,
  schema: {
    type: "object", additionalProperties: false, required: ["text", "wait_for_state"],
    properties: { text: { type: "string" }, wait_for_state: { type: "boolean" } },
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

export async function runDotAgent(input: Input, config: Config): Promise<Decision> {
  const decision: Decision = {
    text: "", buttons: [], fields: {}, opener: false, handoff: false, waitForState: false, toolsUsed: [],
  };
  if (input.thread.handoff) return decision;
  const now = Date.now();
  if (input.event === "timeout" && (input.thread.opener_sent || !input.thread.timer_started_at ||
      !inMessagingWindow(input.thread.last_inbound_at, now) ||
      now - Date.parse(input.thread.timer_started_at) < 7_200_000 ||
      Date.parse(input.thread.last_inbound_at ?? "") > Date.parse(input.thread.timer_started_at))) return decision;

  const lastAssistant = input.thread.history.findLast((turn) => turn.role === "assistant")?.content ?? "";
  const standaloneState = /^\s*(?:florida|georgia|fl|ga)[.!?]*\s*$/i.test(input.message ?? "");
  const stateQuestion = /(?:florida\s+or\s+georgia|georgia\s+or\s+florida)[^?]*\?/i.test(lastAssistant);
  const clarifyState = input.event === "inbound" && standaloneState && !stateQuestion;
  const context = {
    first_name: boundedText(input.firstName, 60),
    saved_fields: input.thread.fields,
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
  for (let round = 0; round < 5; round++) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new Error("dot_timeout");
    const response = await config.fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: { authorization: `Bearer ${config.apiKey}`, "content-type": "application/json" },
      body: JSON.stringify({
        model: config.model, instructions, input: transcript,
        ...(clarifyState ? {} : {
          tools: input.thread.smsContext === "available" && input.event === "inbound" ? [...tools, requestSmsTool] : tools,
          parallel_tool_calls: false,
        }),
        store: false, text: { format: resultSchema },
        max_output_tokens: 700,
      }),
      signal: AbortSignal.timeout(remaining),
    });
    if (!response.ok) throw new Error(`dot_model_http_${response.status}`);
    const data = await response.json() as { status?: string; output?: ModelItem[] };
    if (data.status !== "completed" || !Array.isArray(data.output)) throw new Error("dot_incomplete");
    const calls = data.output.filter((item) => item.type === "function_call");
    if (!calls.length) {
      const item = data.output.flatMap((x) => x.content ?? []).find((x) => x.type === "output_text");
      if (!item?.text) throw new Error("dot_empty");
      const reply = JSON.parse(item.text);
      const text = safeModelText(reply.text);
      if (clarifyState && (!text.includes("?") || /\b(?:assessment|score|buy(?:ing)?|homebuying|assistance|qualify|\d+|you(?:’re|'re| are) in|you live)\b/i.test(text))) {
        transcript.push(...data.output, {
          role: "user",
          content: "Rewrite your last reply as a neutral acknowledgement of the word they typed and one open-ended question.",
        });
        continue;
      }
      decision.text = text;
      decision.waitForState = input.event === "inbound" && !input.thread.opener_sent &&
        !decision.handoff && Boolean(decision.text) && reply.wait_for_state === true;
      return decision;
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
            decision.text = assessmentOpener(context.first_name, decision.fields.state ?? input.thread.fields.state);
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
    if (decision.opener || decision.requestSms) return decision;
  }
  throw new Error("dot_tool_limit");
}
