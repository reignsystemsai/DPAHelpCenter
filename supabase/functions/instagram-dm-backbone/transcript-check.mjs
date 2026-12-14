import assert from "node:assert/strict";
import { classify, links, nextLiveEvent } from "./flow.mjs";
import { personalReadinessCard } from "./personal-card.mjs";
import { instagramCardBlock } from "./manychat.mjs";
import { lastMessageEmoji, presentBubble } from "./presentation.mjs";
import { offScript } from "./overseer.mjs";
import {
  askEmail, goodbye, greeting, liveInvite, manual, miss, outside, planReply,
  program, readiness, resumeBubble, wrap,
} from "./copy.mjs";

const now = Date.parse("2026-12-14T02:00:00Z");
const event = nextLiveEvent(now);
const eventDate = "2026-12-29";
const liveImage = state => `DPA_Live_${state}_${eventDate}.png`;
const programImage = state => state === "FL" ? "DPA_Card_Florida.png" : "DPA_Card_Georgia.png";
const fixtures = new Map([
  ["caseyjordan7@example.com", { name: "Casey", score: 50, areaKeys: ["credit", "income"] }],
  ["jordan100@example.test", { name: "Jordan", score: 100, areaKeys: [] }],
  ["jordan50@example.test", { name: "Jordan", score: 50, areaKeys: ["credit", "taxes"] }],
]);

const cases = [
  { title: "Plain hi", stage: "hello", messages: ["hi"], expect: "greeting_reply" },
  { title: "How do I qualify? first", stage: "hello", messages: ["How do I qualify?"], expect: "state" },
  { title: "Can you help me? twice", stage: "hello", messages: ["Can you help me?", "Can you help me?"], expect: "state" },
  { title: "Orlando area", stage: "state", messages: ["Orlando area"], expect: "interest" },
  { title: "Texas", stage: "state", messages: ["Texas"], expect: "closed" },
  { title: "Not really", stage: "interest", state: "GA", messages: ["not really"], expect: "closed" },
  { title: "Form and secure link", stage: "readiness", messages: ["What's the form about?", "Is the link secure?"], expect: "readiness" },
  { title: "At work", stage: "readiness", messages: ["Do I have to complete it now? I'm at work"], expect: "readiness" },
  { title: "Completed, no number", stage: "readiness", messages: ["I did it already"], expect: "email" },
  { title: "Corrected email and Com", stage: "email", messages: ["CaseyJordan 7@example.con", "Com"], expect: "area",
    expectedEmails: ["caseyjordan7@example.com", "caseyjordan7@example.com"] },
  { title: "Unknown email twice", stage: "email", messages: ["unknown1@example.test", "unknown2@example.test"], expect: "manual_score" },
  { title: "100% verified fixture", stage: "email", messages: ["jordan100@example.test"], expect: "wrap" },
  { title: "50% Credit, 3 months, live again and wrap-up", stage: "interest", state: "GA",
    messages: ["yes", "Save my spot", "I did it already", "jordan50@example.test", "Credit", "3 months", "Save my spot", "no, thanks"], expect: "closed" },
  { title: "Going through something", stage: "readiness", messages: ["I'm going through something"], expect: "paused" },
  { title: "House price at wrap-up", stage: "wrap", messages: ["The house I want is 183,000"], expect: "wrap" },
];

function format(bubble) {
  const message = bubble.title
    ? `[Portrait image: ${bubble.image}]\n${bubble.title}\n\n${bubble.line}`
    : bubble.text;
  const buttons = [
    ...(bubble.buttons ?? []).map(button => button.caption),
    ...(bubble.link ? [bubble.link.label] : []),
    ...(bubble.replies ?? []),
  ];
  return buttons.length ? `${message}\n\n${buttons.map(label => `[${label}]`).join(" ")}` : message;
}

async function run(scenario) {
  const history = [];
  const emails = [];
  let stage = scenario.stage;
  let state = scenario.state ?? "FL";
  let previousEmail = "";
  let misses = 0;
  let turnStart = 0;

  function send(bubble) {
    const visible = presentBubble(bubble, lastMessageEmoji(history));
    const wire = instagramCardBlock(visible).content.messages;
    assert.deepEqual(wire.map(message => message.type), visible.image ? ["image", "text"] : ["text"]);
    const symbols = [visible.title, visible.line?.replace(/👇$/u, ""), visible.text].join(" ").match(/\p{Extended_Pictographic}/gu) ?? [];
    assert.ok(symbols.length <= 1);
    if (symbols.length) assert.notEqual(symbols[0], lastMessageEmoji(history));
    const message = format(visible);
    assert.ok(message, `No reply text in ${scenario.title}`);
    assert.ok(!history.slice(turnStart).some(turn => turn.role === "assistant"),
      `Stacked message in ${scenario.title}`);
    history.push({role: "assistant", text: message});
  }

  for (const message of scenario.messages) {
    const before = history.length;
    turnStart = before;
    history.push({role: "user", text: message});
    const input = {stage, message, previousEmail, history: history.slice(0, -1)};
    const result = classify(input);
    switch (result.route) {
      case "greet":
        send(greeting("Jordan"));
        stage = "greeting_reply";
        break;
      case "first_question": {
        const answer = await offScript(input);
        send(greeting("Jordan", answer.reply));
        stage = "state";
        break;
      }
      case "state_selected": {
        state = result.state;
        const card = program(state, programImage(state));
        send(card);
        stage = "interest";
        break;
      }
      case "outside": send(outside); stage = "closed"; break;
      case "accept":
        send(liveInvite(state, event, liveImage(state), true));
        stage = "first_live";
        break;
      case "readiness":
        assert.equal(readiness.link.url, links.readiness);
        send(readiness);
        stage = "readiness";
        break;
      case "wrap":
        send(wrap);
        stage = "wrap";
        break;
      case "area_repeat":
        emails.push(classify({ stage: "email", message, previousEmail }).email);
        send({ text: "I have your email. Which area would you like to start with?", replies: ["Credit", "Income & debts"] });
        break;
      case "ask_email": send(askEmail); stage = "email"; break;
      case "lookup":
      case "email_retry": {
        previousEmail = message;
        if (result.email) emails.push(result.email);
        const row = fixtures.get(result.email);
        const reply = row && personalReadinessCard(row, row.areaKeys.includes("taxes")
          ? "readiness-fixture-50-credit-taxes.png" : `readiness-fixture-${row.score}.png`);
        if (reply) {
          send(reply);
          stage = row.score === 100 ? "wrap" : "area";
        } else if (++misses === 1) {
          send(miss);
        } else {
          send(manual);
          stage = "manual_score";
        }
        break;
      }
      case "plan":
        send(planReply(result.plan));
        stage = "timeline";
        break;
      case "save_timeline": {
        assert.equal(result.days, 90);
        send(liveInvite(state, event, liveImage(state), false));
        stage = "timeline_live";
        break;
      }
      case "close": send(goodbye("Jordan")); stage = "closed"; break;
      case "off_script": {
        const answer = await offScript(input);
        send(resumeBubble(answer));
        if (answer.action === "pause") stage = "paused";
        if (answer.action === "close") stage = "closed";
        break;
      }
      default: assert.fail(`Unhandled route ${result.route} in ${scenario.title}`);
    }
    assert.ok(history.length > before + 1, `Silent turn in ${scenario.title}`);
  }
  assert.equal(stage, scenario.expect);
  if (scenario.expectedEmails) assert.deepEqual(emails, scenario.expectedEmails);
  const transcript = history.map(turn => `${turn.role === "user" ? "Lead" : "Bot"}: ${turn.text}`).join("\n\n");
  if (scenario.stage === "readiness" && scenario.expect === "readiness") assert.ok(transcript.includes("[Start here → Get my assistance]"));
  assert.doesNotMatch(history.filter(turn => turn.role === "assistant").map(turn => turn.text).join(" "), /https?:\/\/|www\.|dpahelpcenter\.com/i);
  return transcript;
}

assert.match(event.date, /Tuesday, December 29/);
for (const [index, scenario] of cases.entries()) {
  console.log(`### ${index + 1}. ${scenario.title}\n\n${await run(scenario)}\n`);
}
