export type Turn = { role: "user" | "assistant"; content: string };
export type PrephubStatus = {
  readiness_score: number | null;
  areas: Record<"credit" | "income" | "employment" | "taxes", "done" | "missing" | "unknown">;
};
const stages = ["new", "state_asked", "state_known", "opener_sent", "assessment_started", "score_shared",
  "gap_named", "plan_chosen", "start_date_set", "score_100", "live_invited", "handoff"] as const;
type Stage = typeof stages[number];
type Fields = {
  dot_lookup_retry_asked?: boolean;
  dot_greeted?: boolean; dot_clarified?: boolean; dot_status_note?: "readiness" | "reply";
  assessment_offered?: boolean;
  dot_recovery_pending?: false | { state?: "FL" | "GA"; step?: "purchase_area" };
  dot_reply_fallback?: { id: string; stage: Stage; reason: string };
  state?: string; readiness_score?: number; score?: number; prep_gaps?: string[]; gaps?: string[];
  plan?: string; plan_reason?: string; timeline?: string; purchase_area?: string;
  start_date?: string; follow_up_date?: string; follow_up_subject?: string;
};
export type Thread = {
  history: Turn[]; fields: Fields; opener_sent: boolean; timer_started_at?: string | null;
  last_inbound_at?: string | null; handoff?: boolean; conversation_stage?: Stage;
  prephubStatus?: PrephubStatus | null; prephubLookupAttempted?: boolean; prephubLookupUnavailable?: boolean;
  smsContext?: string;
};
type Input = { firstName: string; thread: Thread; event: "inbound" | "timeout"; message?: string };
type Config = { apiKey: string; model: string; playbook: string; fetch: typeof fetch };

const links = {
  assessment: ["Start assessment", "https://www.dpahelpcenter.com/"],
  application: ["Start application", "https://www.dpahelpcenter.com/application/"],
  portal: ["Log in to PREPHUB", "https://www.dpahelpcenter.com/prephub/"],
  live: ["Save my live spot", "https://www.dpahelpcenter.com/webinar/prephub-live/?utm_source=instagram"],
} as const;
type Button = keyof typeof links;
const fieldNames = ["state", "score", "gaps", "plan", "plan_reason", "timeline", "purchase_area",
  "start_date", "follow_up_date", "follow_up_subject"] as const;
const resultFormat = {
  type: "json_schema", name: "dot_skill_sheet_v1", strict: true,
  schema: {
    type: "object", additionalProperties: false,
    required: ["reply", "card_text", "after_card", "assessment_offered", "program_topic", "stage", "buttons", "fields", "wait_for_state", "clarification", "handoff"],
    properties: {
      reply: { type: "string", description: "Plain conversation before any card. Separate each short, one-idea bubble with a blank line." },
      card_text: { type: ["string", "null"], description: "Only a short tap instruction when buttons are present" },
      after_card: { type: ["string", "null"], description: "Optional short plain conversation after the card. Separate each one-idea bubble with a blank line." },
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
  return text.trim().split(/\r?\n+/).map((line) => line.trim()).filter(Boolean).join("\n\n");
}

function easternCalendar(now: Date) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(now);
  const [year, month, day] = today.split("-").map(Number);
  const lastTuesday = (value: number) => {
    const end = new Date(Date.UTC(year, value, 0));
    end.setUTCDate(end.getUTCDate() - (end.getUTCDay() + 5) % 7);
    return end;
  };
  let session = lastTuesday(month);
  if (day > session.getUTCDate() || (day === session.getUTCDate() &&
      Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hourCycle: "h23" }).format(now)) >= 19)) {
    session = lastTuesday(month + 1);
  }
  return { today, live: session.toISOString().slice(0, 10) + " at 7 PM ET" };
}

const greeting = /^(?:hi|hey|hello|good (?:morning|afternoon|evening))\b/iu;
const secureDocument = /\b(?:ssn|social security|bank account|bank info|tax returns?|tax documents?)\b/i;
function validReply(raw: string, greeted: boolean, calendarEvent: boolean) {
  if (!raw || raw.length > 900 ||
      /(?:https?:\/\/|www\.|[\w.+-]+@[\w.-]+\.[a-z]{2,}|\b[a-z0-9-]+\.(?:com|gov|org|net|io|edu|co|us|info|app|ly)\b)/i.test(raw)) return false;
  const lines = raw.trim().split(/\r?\n/);
  if (!lines[0] || lines.some((line, i) => i && line.trim() && lines[i - 1].trim())) return false;
  if (lines.length === 1 && raw.length > 240) return false;
  if (greeted ? greeting.test(lines[0]) : !calendarEvent &&
      (!greeting.test(lines[0]) || !/\p{Extended_Pictographic}/u.test(lines[0]))) return false;
  return lines.every((line) => !secureDocument.test(line) ||
    !/\b(?:send|share|give|reply with|provide|upload|enter|paste|what is|what’s|tell me)\b/i.test(line) ||
    (/\b(?:inside|in|through|to) (?:the secure )?PREPHUB\b/i.test(line) &&
      !/\b(?:send|share|give|reply with|paste|here|by DM|ssn|social security|bank account|bank info)\b/i.test(line)));
}

export async function runDotAgent(input: Input, config: Config) {
  const { thread } = input;
  const savedStage = thread.conversation_stage ?? "new";
  const currentStage = savedStage === "opener_sent" && !thread.opener_sent
    ? (thread.fields.state || thread.fields.assessment_offered ? "state_known" : "state_asked")
    : savedStage;
  const empty = { text: "", cardText: "", afterCard: "", fields: {} as Fields, opener: false, handoff: false,
    buttons: [] as { type: "url"; caption: string; url: string }[],
    waitForState: false, toolsUsed: [] as string[], requestSms: false,
    stage: currentStage as Stage };
  const now = new Date();
  if (thread.handoff || (input.event === "timeout" &&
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
  const acceptsAssessment = input.event === "inbound" && !thread.opener_sent &&
    thread.fields.assessment_offered === true &&
    /^(?:yes|yeah|yep|sure|absolutely|ok(?:ay)?|please do|go ahead|send (?:it|(?:me )?the link)|please)[.!,\s]*(?:please|thanks|thank you|send (?:it|(?:me )?the link))?[.!,\s]*(?:\p{Extended_Pictographic}|\uFE0F)*$/iu.test(inbound);
  const qualificationQuestion = /^(?:(?:hi|hey|hello)[,!.\s]+)?(?:how|what|can|do|am|would)\b[^.!]*\b(?:qualif\w*|approv\w*|eligib\w*)\b/i.test(inbound);
  const directState = /^(florida|fl|georgia|ga)[.! ]*$/i.exec(input.message?.trim() ?? "")?.[1]?.toLowerCase();
  const confirmedState = thread.conversation_stage === "state_asked" && directState
    ? (directState.startsWith("fl") ? "FL" : "GA") : undefined;
  const lookup = thread.prephubLookupAttempted ? thread.prephubStatus : undefined;
  const areaLabels = { credit: "credit", income: "income and debts", employment: "work history", taxes: "taxes" } as const;
  const areaNames = (Object.keys(areaLabels) as (keyof typeof areaLabels)[])
    .filter((area) => lookup?.areas[area] === "missing").map((area) => areaLabels[area]);
  const lookupScore = lookup?.readiness_score;
  const lookupRetry = Boolean(thread.fields.dot_lookup_retry_asked);
  const context = {
    first_name: redact(input.firstName).slice(0, 60),
    event: input.event, ...easternCalendar(now), greeted,
    missed_reply: recovery || false,
    last_dot_reply: thread.history.findLast((message) => message.role === "assistant")?.content ?? null,
    clarified: Boolean(thread.fields.dot_clarified),
    confirmed_state_this_turn: confirmedState,
    assessment_sent: thread.opener_sent, assessment_offered: Boolean(thread.fields.assessment_offered), assessment_accepted: acceptsAssessment, stage: currentStage,
    known_fields: thread.fields,
    prephub_lookup: lookup === undefined ? undefined : lookup
      ? { result: "match", readiness_score: lookupScore, areas_left: areaNames }
      : { result: thread.prephubLookupUnavailable ? "unavailable" : "no_match", already_asked_to_retry: lookupRetry },
    history: thread.history.slice(-12).map(({ role, content }) => ({ role, content: redact(content).slice(0, 1100) })),
    inbound: redact(input.message ?? "").slice(0, 1500),
  };
  for (let attempt = 0; config.apiKey && attempt < 2; attempt++) {
    try {
      const response = await config.fetch("https://api.openai.com/v1/responses", {
        method: "POST",
        headers: { authorization: "Bearer " + config.apiKey, "content-type": "application/json" },
        body: JSON.stringify({
          model: config.model, instructions: config.playbook, input: JSON.stringify({
            ...context, ...(attempt > 0 ? { retry_instruction: "Rewrite for the current step using at most two short plain-text bubbles. Follow the required button layout when applicable." } : {}),
          }),
          text: { format: resultFormat }, store: false, max_output_tokens: 460,
        }),
        signal: AbortSignal.timeout(attempt ? 2400 : 3300),
      });
      if (!response.ok) continue;
      const data = await response.json();
      const item = data.output?.flatMap((message: {content?: {type: string; text?: string}[]}) => message.content ?? [])
        .find((part: {type: string}) => part.type === "output_text");
      if (data.status !== "completed" || !item?.text) continue;
      const result = JSON.parse(item.text);
      const plain = result.reply;
      const card = typeof result.card_text === "string" ? result.card_text.trim() : "";
      const after = typeof result.after_card === "string" ? result.after_card.trim() : "";
      const raw = [plain, card, after].filter(Boolean).join("\n\n");
      if (typeof plain !== "string" || (recovery && !/\b(?:sorry|apologize|apologies)\b/i.test(plain)) || !validReply(plain, greeted, input.event === "timeout") ||
          after && (after.length > 180 || !validReply(after, true, true)) ||
          !stages.includes(result.stage) || result.clarification && context.clarified) continue;
      const selected = [...new Set<Button>(result.buttons)];
      if (selected.some((key) => !Object.hasOwn(links, key))) continue;
      const bubbles = [plain, after].filter(Boolean).flatMap((part) => formatDotMessage(part).split("\n\n"));
      if (bubbles.length > 2 || bubbles.some((bubble) => bubble.length > 220)) continue;
      if (selected.length
        ? !card || card.length > 38 || /[\r\n]/.test(card) || !validReply(card, true, true)
        : card || after) continue;
      const sendsAssessment = selected.includes("assessment");
      if (confirmedState && (selected.length || !raw.includes("?"))) continue;
      if (sendsAssessment && input.event === "inbound" && thread.fields.state &&
          !thread.fields.assessment_offered && !thread.opener_sent) continue;
      if (acceptsAssessment && !sendsAssessment) continue;
      if (sendsAssessment && (thread.opener_sent || selected.length !== 1 || !after || bubbles.length !== 2)) continue;
      if (!sendsAssessment && !thread.opener_sent && result.stage === "opener_sent") continue;
      const fields: Fields = {};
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
      if (program && (confirmedState || selected.length || result.assessment_offered !== true ||
          !/\bhomebuy(?:er|ing)|\bassessment\b/i.test(plain) || !/\b(?:link|send it)\b[^?]*\?/i.test(plain))) continue;
      const scoreText = program === "five_percent_down"
        ? raw.replace(/\b5\s*%\s+down\b/gi, "") : raw;
      const claims = [...scoreText.replace(/\b0\s*%?\s*(?:[–—-]|to)\s*100\s*%/g, "").matchAll(/\b(\d+)\s*%/g)];
      if (claims.some((claim) => !supportedScore(Number(claim[1]))) ||
          selected.includes("application") && !supportedScore(100)) continue;
      if (Number.isInteger(latestScore) && latestScore >= 0 && latestScore <= 100 && supportedScore(latestScore)) {
        fields.score = fields.readiness_score = latestScore;
      }
      if (confirmedState) fields.state = confirmedState;
      if (thread.prephubLookupAttempted) {
        if (!lookup || result.clarification || !claims.some((claim) => Number(claim[1]) === lookupScore) ||
            !areaNames.every((area) => new RegExp(area.replace(" and ", "(?: and | & )"), "i").test(plain))) continue;
        if (typeof lookupScore === "number") fields.score = fields.readiness_score = lookupScore;
        fields.dot_lookup_retry_asked = false;
      }
      const amounts = raw.match(/\$[\d,]+/g) ?? [];
      if (amounts.length) {
        const amount = program === "fl_hometown_heroes" ? "$35,000" :
          program === "ga_dream" ? "$12,500" :
          program ? null : fields.state === "FL" ? "$35,000" : fields.state === "GA" ? "$12,500" : null;
        if (!amount || amounts.some((value) => value !== amount) ||
            !/\bup to\b/i.test(plain) || !/down payment \/ closing costs/i.test(plain) || !/\bif you qualify\b/i.test(plain) || selected.length > 0) continue;
      }
      const suppliedGaps: Record<string, RegExp> = {
        credit: /\bcredit\b/i, taxes: /\b(?:tax|taxes|returns)\b/i,
        "job history": /\b(?:job|work|employment)\b/i, income: /\b(?:income|debts?|dti)\b/i,
      };
      const verifiedGaps = { credit: "credit", taxes: "taxes", "job history": "employment", income: "income" } as const;
      const supportedGaps = (result.fields.gaps ?? []).filter((gap: keyof typeof verifiedGaps) =>
        Object.hasOwn(verifiedGaps, gap) &&
        (lookup?.areas[verifiedGaps[gap]] === "missing" || suppliedGaps[gap].test(source)));
      if (supportedGaps.length !== (result.fields.gaps ?? []).length) continue;
      if (supportedGaps.length) fields.gaps = fields.prep_gaps = supportedGaps;
      if (!greeted && greeting.test(raw.trim())) fields.dot_greeted = true;
      if (result.clarification) fields.dot_clarified = true;
      if (lookup) fields.dot_status_note = "readiness";
      return {
        ...empty, text: formatDotMessage(plain), cardText: card, afterCard: formatDotMessage(after), fields,
        stage: sendsAssessment ? "opener_sent" as const : result.stage as Stage,
        opener: sendsAssessment,
        handoff: Boolean(result.handoff), waitForState: Boolean(result.wait_for_state),
        buttons: selected.map((key) => ({ type: "url" as const, caption: links[key][0], url: links[key][1] })),
      };
    } catch {
      // The next draft uses the same approved sheet and the simpler retry format.
    }
  }
  if (input.event === "timeout") return empty;

  const firstName = redact(input.firstName).trim().split(/\s+/)[0]?.replace(/[^\p{L}\p{M}'’-]/gu, "").slice(0, 40);
  const greetingPrefix = greeted ? "" : firstName ? "Hi " + firstName + "! 😊 " : "Hi! 😊 ";
  const recoveryPrefix = recovery ? "Sorry about the delay! 😊 Let’s pick up where we left off.\n\n" : greetingPrefix;
  if (acceptsAssessment) {
    return {
      ...empty, stage: "opener_sent" as const, opener: true,
      text: (recovery ? "Sorry about the delay! 😊 " : greetingPrefix) + "Outstanding! Here's the link 😊",
      cardText: "Tap here to start 👇",
      afterCard: "When you're done, share your readiness score. I'll be here waiting for you! 😊",
      buttons: [{ type: "url", caption: links.assessment[0], url: links.assessment[1] }],
      fields: { assessment_offered: false, ...(recovery ? { dot_recovery_pending: false } : {}),
        ...(!greeted ? { dot_greeted: true } : {}),
        dot_reply_fallback: { id: "", stage: "opener_sent", reason: "assessment_draft_unavailable_after_retry" } },
    };
  }
  if (thread.prephubLookupAttempted) {
    const clearRecovery = recovery ? { dot_recovery_pending: false as const } : {};
    if (!lookup || typeof lookupScore !== "number") {
      return { ...empty, text: recoveryPrefix + (thread.prephubLookupUnavailable
        ? "I couldn’t check PREPHUB right now. You can sign in to PREPHUB to see your results."
        : lookupRetry ? "You can sign in to PREPHUB to see your readiness results."
        : "Could you double-check the spelling or number you used for the assessment?"),
        fields: { ...clearRecovery, ...(!greeted ? { dot_greeted: true } : {}),
          ...(!thread.prephubLookupUnavailable ? { dot_lookup_retry_asked: true } : {}) } };
    }
    const remaining = new Intl.ListFormat("en").format(areaNames);
    const nextStep = areaNames.length === 1 && areaNames[0] === "taxes"
      ? "Talk with your tax professional about filing, then upload your returns in PREPHUB."
      : remaining ? "Open PREPHUB to work on " + remaining + "." : "Open PREPHUB to review your next step.";
    const stage = lookupScore === 100 ? "score_100" : "score_shared";
    return { ...empty, stage, text: recoveryPrefix + "Great progress! 🙌 Your PREPHUB readiness is " + lookupScore + "%." +
      (remaining ? " Still to go: " + remaining + "." : "") + (recovery ? " " : "\n\n") + nextStep,
      fields: { ...clearRecovery, ...(!greeted ? { dot_greeted: true } : {}), score: lookupScore, readiness_score: lookupScore,
        dot_lookup_retry_asked: false, dot_status_note: "readiness",
        dot_reply_fallback: { id: "", stage, reason: "lookup_draft_unavailable_after_retry" } } };
  }
  const knownState = confirmedState ?? recoveryState ?? thread.fields.state;
  const place = knownState === "FL" ? "Florida" : knownState === "GA" ? "Georgia" : undefined;
  const fields: Fields = {
    ...(recovery ? { dot_recovery_pending: false } : {}),
    ...(!greeted ? { dot_greeted: true } : {}),
  };
  let stage = empty.stage;
  let text: string;
  let acknowledge = false;
  if (/\b(?:thank you|thanks|have a (?:good|great) (?:day|weekend))\b/i.test(input.message ?? "") &&
      /^(?:thank you|thanks|have a (?:good|great) (?:day|weekend))[!.,\s]*(?:and\s+)?(?:have a (?:good|great) (?:day|weekend))?[!.,\s]*$/i.test(input.message?.trim() ?? "")) {
    text = "You’re welcome! I look forward to helping you. Have a great day! 😊";
  } else if (qualificationQuestion) {
    if (!place && !thread.opener_sent) stage = "state_asked";
    const nextQuestion = place && !thread.fields.purchase_area
      ? "What part of " + place + " are you looking to buy in?"
      : "Are you looking to buy in Florida or Georgia?";
    text = "Great question" + (firstName ? ", " + firstName : "") + "! 😊 " + nextQuestion;
    acknowledge = true;
  } else if ((confirmedState || recoveryState || stage === "state_known" || stage === "state_asked") && place &&
      !thread.fields.assessment_offered && !thread.fields.purchase_area) {
    fields.state = knownState;
    stage = "state_known";
    text = (confirmedState && !recovery ? place + " is a great choice 🙌 " : "") +
      "What part of " + place + " are you looking to buy in?";
  } else if (stage === "state_known" && !thread.opener_sent) {
    fields.assessment_offered = true;
    text = "Would you like the link to the free Homebuyer Readiness Assessment?";
  } else if (stage === "new" && /\b(?:qualif\w*|approv\w*|programs?|buy(?:ing)? (?:a |my )?home|down payment|closing costs?)\b/i.test(input.message ?? "")) {
    stage = "state_asked";
    text = "Are you looking to buy in Florida or Georgia?";
  } else {
    const stageReplies = {
      new: "Have you had a chance to take the free Homebuyer Readiness Assessment yet?",
      state_asked: "Are you looking to buy in Florida or Georgia?",
      state_known: "Let me know your readiness score when you’re done 😊",
      opener_sent: "Let me know your readiness score when you’re done 😊",
      assessment_started: "Let me know your readiness score when you’re done 😊",
      score_shared: "Which areas are still open in PREPHUB? You can also share the email you used for the assessment.",
      gap_named: "How long do you think you’ll need for your next PREPHUB task?",
      plan_chosen: "When do you expect to start your PREPHUB plan?",
      start_date_set: "Please sign in to PREPHUB and keep working through your next task.",
      score_100: "When are you hoping to buy?",
      live_invited: "Please sign in to PREPHUB to see your next task.",
      handoff: "I’ll flag this for Doug so he can help you directly.",
    } satisfies Record<Stage, string>;
    text = stageReplies[stage];
  }
  return {
    ...empty, stage, text: (acknowledge && !recovery ? "" : recoveryPrefix) + text,
    waitForState: stage === "state_asked" && !thread.timer_started_at,
    fields: { ...fields, dot_reply_fallback: { id: "", stage,
      reason: config.apiKey ? "draft_unavailable_after_retry" : "model_unconfigured" } },
  };
}
