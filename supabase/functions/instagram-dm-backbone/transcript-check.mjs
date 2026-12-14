import assert from "node:assert/strict";
import { classify, links, nextLiveEvent } from "./flow.mjs";
import { offScript } from "./overseer.mjs";
import {
  askEmail, decline, goodbye, greeting, liveInvite, manual, miss, outside, planReply,
  program, readiness, readinessReply, resumeBubble, timelineSaved, wrap,
} from "./copy.mjs";

const now = Date.parse("2026-12-14T02:00:00Z");
const event = nextLiveEvent(now);
const eventDate = "2026-12-29";
const liveImage = state => `DPA_Live_${state}_${eventDate}.png`;
const programImage = state => state === "FL" ? "DPA_Card_Florida.png" : "DPA_Card_Georgia.png";
const fixtures = new Map([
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
  { title: "Corrected email and Com", stage: "email", messages: ["CaseyJordan 7@example.con", "Com"], expect: "manual_score",
    expectedEmails: ["caseyjordan7@example.com", "caseyjordan7@example.com"] },
  { title: "Unknown email twice", stage: "email", messages: ["unknown1@example.test", "unknown2@example.test"], expect: "manual_score" },
  { title: "100% verified fixture", stage: "email", messages: ["jordan100@example.test"], expect: "wrap" },
  { title: "50% Credit, 3 months, live again and wrap-up", stage: "interest", state: "GA",
    messages: ["yes", "I did it already", "jordan50@example.test", "Credit", "3 months", "no, thanks"], expect: "closed" },
  { title: "Going through something", stage: "readiness", messages: ["I'm going through something"], expect: "paused" },
  { title: "House price at wrap-up", stage: "wrap", messages: ["The house I want is 183,000"], expect: "wrap" },
];

function format(bubble) {
  let message = bubble.text ?? "";
  if (bubble.link) message += `\n\n[${bubble.link.label}] ${bubble.link.url}`;
  if (bubble.replies?.length) message += "\n\n" + bubble.replies.map(reply => "[" + reply + "]").join(" ");
  return message;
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
    const message = format(bubble);
    assert.ok(message, `No reply text in ${scenario.title}`);
    assert.ok(!history.slice(turnStart).some(turn => turn.role === "assistant" && turn.text === message),
      `Duplicate in ${scenario.title}`);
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
        send({text: card.header});
        send({text: `[Image: ${card.image}]`});
        send({text: card.text, replies: card.replies});
        stage = "interest";
        break;
      }
      case "outside": send(outside); stage = "closed"; break;
      case "decline": send(decline); stage = "closed"; break;
      case "accept": {
        const live = liveInvite(state, event, liveImage(state), true);
        send({text: live.text});
        send({text: `[Image: ${live.image}]`, link: live.link});
        send(readiness);
        stage = "readiness";
        break;
      }
      case "ask_email": send(askEmail); stage = "email"; break;
      case "lookup":
      case "email_retry": {
        previousEmail = message;
        if (result.email) emails.push(result.email);
        const row = fixtures.get(result.email);
        const reply = row && readinessReply(row);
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
        send({text: "About how long will that take?", replies: ["2 weeks", "1 month", "3 months", "6+ months"]});
        stage = "timeline";
        break;
      case "save_timeline": {
        assert.equal(result.days, 90);
        send(timelineSaved);
        const live = liveInvite(state, event, liveImage(state), false);
        send({text: live.text});
        send({text: `[Image: ${live.image}]`, link: live.link});
        send(wrap);
        stage = "wrap";
        break;
      }
      case "close": send(goodbye("Jordan")); stage = "closed"; break;
      case "off_script": {
        const answer = await offScript(input);
        send(resumeBubble(answer));
        if (answer.action === "pause") stage = "paused";
        break;
      }
      default: assert.fail(`Unhandled route ${result.route} in ${scenario.title}`);
    }
    assert.ok(history.length > before + 1, `Silent turn in ${scenario.title}`);
  }
  assert.equal(stage, scenario.expect);
  if (scenario.expectedEmails) assert.deepEqual(emails, scenario.expectedEmails);
  const transcript = history.map(turn => `${turn.role === "user" ? "Lead" : "Bot"}: ${turn.text}`).join("\n\n");
  if (scenario.stage === "readiness" && scenario.expect === "readiness") assert.ok(transcript.includes(links.readiness));
  assert.doesNotMatch(transcript, /ig-dm-brain|dot-v3/);
  return transcript;
}

assert.match(event.date, /Tuesday, December 29/);
for (const [index, scenario] of cases.entries()) {
  console.log(`### ${index + 1}. ${scenario.title}\n\n${await run(scenario)}\n`);
}
