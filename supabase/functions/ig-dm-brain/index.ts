const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;
const MAX_BODY_BYTES = 48_000;
const STAGES = [
  "opener", "agrees", "score_under_100", "score_100", "gaps",
  "plan_choice", "purchase_timeline", "action_plan", "start_date", "invite",
] as const;

type Stage = typeof STAGES[number];

const FIELD_NAMES = [
  "email", "readiness_score", "prep_gaps", "purchase_timeline",
  "preferred_location", "selected_plan", "start_date",
] as const;
type FieldName = typeof FIELD_NAMES[number];
type Fields = Partial<Record<FieldName, string | number | string[] | null>>;
type Turn = { role: "lead" | "agent"; text: string };

type Input = {
  contact_id: string;
  ig_username: string;
  first_name: string;
  message_text: string;
  last_10_messages: Turn[];
  conversation_stage: Stage;
  conversation_state: Fields;
  last_dm_at: string;
  agent_owns_thread: boolean;
};

const BUTTONS = {
  assessment: {
    title: "Start assessment",
    url: "https://www.dpahelpcenter.com/",
  },
  register: {
    title: "Save my live spot",
    url: "https://www.dpahelpcenter.com/webinar/prephub-live/?utm_source=instagram",
  },
  plans: {
    title: "View PREPHUB plans",
    url: "https://www.dpahelpcenter.com/prephub/",
  },
  prephub: {
    title: "Log in to PREPHUB",
    url: "https://www.dpahelpcenter.com/prephub/",
  },
} as const;

const nullableString = { type: ["string", "null"] };
const replySchema = {
  type: "object",
  additionalProperties: false,
  required: ["reply_text", "next_stage", "extracted_fields", "handoff", "button_actions"],
  properties: {
    reply_text: nullableString,
    next_stage: { type: "string", enum: STAGES },
    handoff: { type: "boolean" },
    extracted_fields: {
      type: "object",
      additionalProperties: false,
      required: FIELD_NAMES,
      properties: {
        email: nullableString,
        readiness_score: { enum: [0, 25, 50, 75, 100, null] },
        prep_gaps: { type: ["array", "null"], items: { type: "string" } },
        purchase_timeline: nullableString,
        preferred_location: nullableString,
        selected_plan: nullableString,
        start_date: nullableString,
      },
    },
    button_actions: {
      type: "array",
      items: { type: "string", enum: Object.keys(BUTTONS) },
    },
  },
};

type Config = {
  secret: string;
  testContact: string;
  model: string;
  apiKey: string;
  playbook: () => Promise<string>;
  fetch: typeof fetch;
  now: () => number;
};

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function string(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function cleanText(value: string): string {
  return value
    .replace(/\b\d{3}[- ]\d{2}[- ]\d{4}\b/g, "[redacted]")
    .replace(/\b(?:\d[ -]?){9,19}\b/g, "[redacted]");
}

function fields(value: unknown): Fields {
  const source = object(value);
  const result: Fields = {};
  for (const name of FIELD_NAMES) {
    const field = source[name];
    if (field === null) {
      result[name] = null;
    } else if (name === "readiness_score") {
      if (typeof field === "number" && [0, 25, 50, 75, 100].includes(field)) {
        result[name] = field;
      }
    } else if (name === "prep_gaps") {
      if (Array.isArray(field)) {
        result[name] = field.slice(0, 10).map((item) => cleanText(string(item, 160))).filter(Boolean);
      }
    } else if (typeof field === "string") {
      result[name] = cleanText(string(field, 254));
    }
  }
  return result;
}

function parseInput(value: unknown): Input | null {
  const item = object(value);
  const contact = typeof item.contact_id === "number" && Number.isSafeInteger(item.contact_id)
    ? String(item.contact_id)
    : string(item.contact_id, 120);
  const text = string(item.message_text, 2_000);
  const inbound = string(item.last_dm_at, 45);
  const stage = item.conversation_stage as Stage;
  if (!contact || !text || !Number.isFinite(Date.parse(inbound)) || !STAGES.includes(stage)) {
    return null;
  }
  if (!Array.isArray(item.last_10_messages) || typeof item.agent_owns_thread !== "boolean") {
    return null;
  }
  const history: Turn[] = item.last_10_messages.slice(-10).map((entry) => {
    const turn = object(entry);
    return {
      role: turn.role === "agent" ? "agent" : "lead",
      text: cleanText(string(turn.text, 2_000)),
    };
  });
  return {
    contact_id: contact,
    ig_username: string(item.ig_username, 60),
    first_name: cleanText(string(item.first_name, 60)),
    message_text: cleanText(text),
    last_10_messages: history,
    conversation_stage: stage,
    conversation_state: fields(item.conversation_state),
    last_dm_at: inbound,
    agent_owns_thread: item.agent_owns_thread,
  };
}

async function readJson(request: Request): Promise<unknown> {
  if (!request.body) throw new Error("missing_body");
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let body = "";
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.length;
      if (bytes > MAX_BODY_BYTES) {
        await reader.cancel();
        throw new Error("body_too_large");
      }
      body += decoder.decode(chunk.value, { stream: true });
    }
    return JSON.parse(body + decoder.decode());
  } finally {
    reader.releaseLock();
  }
}

function sameSecret(expected: string, actual: string): boolean {
  if (!expected || expected.length !== actual.length) return false;
  let difference = 0;
  for (let i = 0; i < expected.length; i += 1) {
    difference |= expected.charCodeAt(i) ^ actual.charCodeAt(i);
  }
  return difference === 0;
}

const replySentences = new Intl.Segmenter("en", { granularity: "sentence" });

function formatReplyText(value: string): string {
  const lines = value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (lines.length > 1) return lines.join("\n\n");
  return Array.from(replySentences.segment(value), ({ segment }) => segment.trim())
    .filter(Boolean).join("\n\n");
}

function isFirstReply(input: Input): boolean {
  return input.conversation_stage === "opener" &&
    !input.last_10_messages.some((turn) => turn.role === "agent");
}

function greetingName(firstName: string): string {
  return /^[\p{L}\p{M}][\p{L}\p{M} .’'-]{0,39}$/u.test(firstName) ? ` ${firstName}` : "";
}

export function stateQuestion(firstName: string): string {
  return `Hey${greetingName(firstName)}! 😊 This is Doug. Great question.\n\nAre you looking to buy in Florida or Georgia?`;
}

export function assessmentOpener(firstName: string, state?: "FL" | "GA"): string {
  const name = greetingName(firstName);
  const opener = `Hey${name}! How are you doing? This is Doug, Down Payment Doug. 😊\n\nThe first thing we want to do is find out where you currently stand in the homebuying process.\n\nClick this link and complete the free Homebuyer Readiness Assessment. It only takes about two minutes, and there's no credit check.\n\nWhether you're 0%, 25%, 50%, 75%, or 100% ready, we'll determine what we need to do to strategically move you toward homeownership.\n\nLet me know your score when you're done. I look forward to helping you!`;
  const stateLine = state === "FL" ? "In Florida, there's up to $35,000 in down payment / closing cost assistance for those who qualify."
    : state === "GA" ? "In Georgia, there's up to $12,500 in down payment / closing cost assistance for those who qualify." : null;
  return stateLine ? `${opener}\n\n${stateLine}` : opener;
}

function reply(parsed: unknown, input: Input): Response {
  const result = object(parsed);
  const stage = result.next_stage as Stage;
  if (typeof result.handoff !== "boolean" || !STAGES.includes(stage)) {
    return Response.json({ error: "invalid_draft" }, { status: 502 });
  }

  const actions: unknown[] = Array.isArray(result.button_actions) ? result.button_actions : [];
  const isAssessmentOpener = !result.handoff && isFirstReply(input) &&
    stage === "opener" && actions.includes("assessment");
  const rawText = isAssessmentOpener
    ? stateQuestion(input.first_name)
    : cleanText(string(result.reply_text, 1_000));
  const text = formatReplyText(rawText);
  const comparableText = rawText.replace(/\s+/g, " ");
  const duplicate = input.last_10_messages.some(
    (turn) => turn.role === "agent" && turn.text.replace(/\s+/g, " ") === comparableText,
  );
  const buttons = Array.from(new Set(isAssessmentOpener ? [] : actions)).flatMap((action) =>
    typeof action === "string" && Object.hasOwn(BUTTONS, action)
      ? [BUTTONS[action as keyof typeof BUTTONS]]
      : []
  );

  return Response.json({
    reply_text: duplicate ? null : text || null,
    next_stage: result.handoff || duplicate ? input.conversation_stage : stage,
    extracted_fields: fields(result.extracted_fields),
    handoff: result.handoff,
    buttons: !text || duplicate || result.handoff ? [] : buttons,
    can_auto_send: false,
  });
}

export function createHandler(config: Config) {
  return async (request: Request): Promise<Response> => {
    if (request.method !== "POST") {
      return Response.json({ error: "method_not_allowed" }, { status: 405 });
    }
    if (!sameSecret(config.secret, request.headers.get("x-ig-dm-secret") ?? "")) {
      return Response.json({ error: "unauthorized" }, { status: 401 });
    }

    let input: Input | null;
    try {
      input = parseInput(await readJson(request));
    } catch {
      return Response.json({ error: "invalid_body" }, { status: 400 });
    }
    if (!input) return Response.json({ error: "invalid_input" }, { status: 400 });
    if (!config.testContact || input.contact_id !== config.testContact) {
      return Response.json({ error: "test_contact_required" }, { status: 403 });
    }
    if (!config.model || !config.apiKey) {
      return Response.json({ error: "dot_unconfigured" }, { status: 503 });
    }

    const age = config.now() - Date.parse(input.last_dm_at);
    if (input.agent_owns_thread || age < 0 || age >= TWENTY_FOUR_HOURS_MS) {
      return Response.json({
        reply_text: null,
        next_stage: input.conversation_stage,
        extracted_fields: {},
        handoff: input.agent_owns_thread,
        buttons: [],
        can_auto_send: false,
      });
    }

    if (isFirstReply(input) && /^how do i qualify[?!.]*$/i.test(input.message_text.trim())) {
      return reply({
        next_stage: "opener",
        extracted_fields: {},
        handoff: false,
        button_actions: ["assessment"],
      }, input);
    }

    try {
      const instructions = await config.playbook();
      const response = await config.fetch("https://api.openai.com/v1/responses", {
        method: "POST",
        headers: {
          authorization: `Bearer ${config.apiKey}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          model: config.model,
          instructions: instructions + "\nFor button_actions, include assessment in the same message when giving the assessment opener. Use plans when inviting the contact to review PREPHUB plans. Use register and prephub only when the reply offers those actions.",
          input: JSON.stringify({
            first_name: input.first_name,
            message_text: input.message_text,
            last_10_messages: input.last_10_messages,
            conversation_stage: input.conversation_stage,
            conversation_state: input.conversation_state,
            now: new Date(config.now()).toISOString(),
          }),
          store: false,
          max_output_tokens: 1_200,
          text: { format: { type: "json_schema", name: "dot_dm_reply", strict: true, schema: replySchema } },
        }),
        signal: AbortSignal.timeout(8_000),
      });
      if (!response.ok) return Response.json({ error: "dot_unavailable" }, { status: 502 });

      const result = await response.json();
      if (result.status !== "completed" || !Array.isArray(result.output)) {
        return Response.json({ error: "incomplete_draft" }, { status: 502 });
      }
      const output = result.output
        .filter((item: Record<string, unknown>) => item.type === "message" && Array.isArray(item.content))
        .flatMap((item: { content: Record<string, unknown>[] }) => item.content)
        .find((item: Record<string, unknown>) => item.type === "output_text");
      if (typeof output?.text !== "string") {
        return Response.json({ error: "draft_unavailable" }, { status: 502 });
      }

      const draft = JSON.parse(output.text);
      if (config.now() - Date.parse(input.last_dm_at) >= TWENTY_FOUR_HOURS_MS) {
        return Response.json({ error: "messaging_window_expired" }, { status: 409 });
      }
      return reply(draft, input);
    } catch {
      return Response.json({ error: "draft_unavailable" }, { status: 502 });
    }
  };
}

if (import.meta.main) {
  Deno.serve(createHandler({
    secret: Deno.env.get("IG_DM_BRAIN_SECRET") ?? "",
    testContact: Deno.env.get("IG_DM_TEST_CONTACT_ID") ?? "",
    model: Deno.env.get("DOT_RESPONSES_MODEL") ?? "",
    apiKey: Deno.env.get("OPENAI_API_KEY") ?? "",
    playbook: () => Deno.readTextFile(new URL("./dot-playbook.md", import.meta.url)),
    fetch,
    now: Date.now,
  }));
}
