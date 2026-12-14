import test from "node:test";
import assert from "node:assert/strict";
import { classify, cleanEmail, links, nextLiveEvent } from "./flow.mjs";
import { offScript } from "./overseer.mjs";
import { askEmail, greeting, liveInvite, manual, miss, nudge, planReply, readiness, readinessReply, wrap } from "./copy.mjs";

test("a hello or shared ad takes the greeting path and a first question returns to the state prompt", async () => {
  assert.equal(classify({ stage: "hello", message: "Hello" }).route, "greet");
  assert.equal(classify({ stage: "hello", message: "", sharedAd: true }).route, "greet");
  assert.match(greeting("Doug Thompson").text, /^Hey Doug! Nice to meet you\.\n\nHow are you doing\? 😊$/);
  const answer = await offScript({ stage: "hello", message: "How do I qualify?" }, async () => "Great question, Doug! 😊");
  assert.equal(answer.resume_stage, "hello");
  assert.equal(greeting("Doug", answer.reply).replies.length, 3);
});

test("Florida and Georgia cities, out-of-area buttons and a decline produce distinct native routes", async () => {
  assert.deepEqual(classify({ stage: "state", message: "I'm in Miami" }), { route: "state_selected", state: "FL" });
  assert.deepEqual(classify({ stage: "state", message: "Atlanta" }), { route: "state_selected", state: "GA" });
  assert.equal(classify({ stage: "state", message: "Somewhere else" }).route, "outside");
  assert.equal(classify({ stage: "interest", message: "not really" }).route, "off_script");
  const refusal = await offScript({ stage: "interest", message: "not really" });
  assert.equal(refusal.action, "close");
  assert.equal(refusal.bubble.link.label, "Save my spot");
  assert.deepEqual(await offScript({ stage: "interest", message: "yes" }), { action: "none" });
});

test("a side answer returns to the exact question, and a missing model answer stays there", async () => {
  const answer = await offScript({ stage: "readiness", message: "Do I have to complete it now? I'm at work" }, async () => "You can do it on your break.");
  assert.match(answer.reply, /break/);
  assert.equal(answer.resume_stage, "readiness");
  assert.equal((await offScript({ stage: "readiness", message: "I'm going through something" })).reply, "");
});

test("completion always prompts for an email and repairs the common typing errors", () => {
  for (const message of ["done", "OK", "75%", "100"]) {
    assert.equal(classify({ stage: "readiness", message }).route, "ask_email");
  }
  assert.match(askEmail.text, /send me the email/);
  assert.equal(cleanEmail("Doug @ gmial.con"), "doug@gmail.com");
  assert.equal(cleanEmail("Com", "doug @ gmial.co"), "doug@gmail.com");
  assert.equal(cleanEmail("Com", "doug @ gmial."), "doug@gmail.com");
  assert.match(miss.text, /double-check/);
  assert.match(manual.text, /tell me your score/);
});

test("100% is the only reply that includes the application link", () => {
  assert.equal(readinessReply({ name: "Doug Thompson", score: 100, areaKeys: [] }).link.url, links.application);
  const response = readinessReply({ name: "Doug", score: 75, areaKeys: ["credit", "credit"] });
  assert.deepEqual(response.replies, ["Credit"]);
  assert.equal(response.link, undefined);
  assert.doesNotMatch(response.text, /640|income amount|debt amount|document/);
  assert.equal(links.readiness, "https://www.dpahelpcenter.com/ig");
});

test("Credit, timeline and wrap-up keep the lead on the right step", async () => {
  assert.equal(classify({ stage: "area", message: "Credit" }).plan, "credit");
  assert.equal(planReply("credit").link.url, links.prephub + "?view=credit");
  assert.equal(classify({ stage: "timeline", message: "1 month" }).days, 30);
  assert.deepEqual(wrap.replies, ["Talk to Doug", "No, thanks"]);
  assert.equal(classify({ stage: "wrap", message: "No, thanks" }).route, "close");
  assert.equal((await offScript({ stage: "wrap", message: "Talk to Doug" })).action, "handoff");
  assert.equal(classify({ stage: "closed", message: "again" }).route, "stop");
  assert.equal(classify({ stage: "readiness", message: "not right now" }).route, "later");
  assert.equal(nudge.link.url, readiness.link.url);
});

test("both invites use the next Eastern event, including year and daylight rollover", () => {
  const dec = nextLiveEvent(Date.parse("2026-12-29T23:59:59Z"));
  assert.equal(dec.starts_at, "2026-12-30T00:00:00.000Z");
  const jan = nextLiveEvent(Date.parse(dec.starts_at));
  assert.equal(jan.starts_at, "2027-01-27T00:00:00.000Z");
  assert.equal(nextLiveEvent(Date.parse("2027-03-20T12:00:00Z")).starts_at, "2027-03-30T23:00:00.000Z");
  for (const first of [true, false]) {
    const invite = liveInvite("GA", jan, null, first);
    assert.match(invite.title + invite.line, /Tue, Jan 26, 7 PM ET/);
    assert.equal(invite.buttons.length, 1);
    assert.equal(invite.buttons[0].url, links.live);
  }
});

test("the model cannot generate unscripted URLs or force a workflow step", async () => {
  const invalid = await offScript({ stage: "timeline", message: "What about an unfamiliar phrase?" }, async () => "https://wrong.example");
  assert.deepEqual(invalid, { action: "resume", reply: "", resume_stage: "timeline" });
});

test("the portrait image and inline link share a response with a text-only fallback", async () => {
  const { instagramCardBlock } = await import("./manychat.mjs");
  const photo = "https://public.example/DPA_Live_FL_2026-12-29.png";
  const event = nextLiveEvent(Date.parse("2026-12-28T12:00:00Z"));
  const messages = instagramCardBlock(liveInvite("FL", event, photo, true)).content.messages;
  assert.deepEqual(messages[0], { type: "image", url: photo });
  assert.equal(messages.length, 2);
  assert.equal(messages[1].buttons, undefined);
  assert.match(messages[1].text, /7 PM ET[\s\S]+Here's the link: dpahelpcenter\.com\/webinar\/prephub-live$/);
  const fallback = instagramCardBlock(liveInvite("FL", event, null, true)).content.messages;
  assert.equal(fallback.length, 1);
  assert.equal(fallback[0].buttons, undefined);
  assert.match(fallback[0].text, /dpahelpcenter\.com\/webinar\/prephub-live$/);
});

test("presentation rotates repeated emoji, keeps one per card, and rejects visible URLs", async () => {
  const { presentBubble, lastMessageEmoji } = await import("./presentation.mjs");
  const prior = lastMessageEmoji([{role:"assistant",text:"First 😊"}, {role:"assistant",text:"Plain"}]);
  assert.equal(prior, "😊");
  assert.deepEqual(presentBubble({title:"Hi 😊", line:"Welcome 🎉"}, prior), {title:"Hi 😁", line:"Welcome"});
  assert.throws(() => presentBubble({text:"Visit dpahelpcenter.com/ig"}), /URLs/);
  assert.throws(() => presentBubble({text:"Welcome", link:{label:"https://example.com",url:links.live}}), /labels/);
  assert.equal(readiness.link.label,"Start → Get My DPA");
  assert.equal(nudge.link.label,"Start → Get My DPA");
});


test("a waiting-stage greeting repeats Step 6, while overseer failure keeps the current step", async () => {
  const { pilotReply } = await import("./pilot-reply.mjs");
  const waiting = { fields: { stage: "awaiting_email" }, contact: "1", firstName: "Test" };
  const tools = { offScript: input => offScript(input, async () => { throw Error("timeout"); }) };
  const hello = await pilotReply({ ...waiting, message: "Hello" }, tools);
  assert.equal(hello.bubble.text, "Hey! 😊 Go ahead and send me the email you used, so I can look you up and go over your readiness score with you.");
  assert.equal(hello.patch, undefined);
  const retry = await pilotReply({ ...waiting, message: "Which one belongs here?" }, tools);
  assert.equal(retry.bubble.text, "Go ahead and send me the email you used, so I can look you up and go over your readiness score with you.");
  assert.deepEqual(await pilotReply({ ...waiting, message: "Can I talk to Doug?" }, tools), { handoff: true });
  assert.equal((await pilotReply({ ...waiting, fields: {}, message: "hi" }, tools)).patch.stage, "greeting_reply");
});


test("expected greeting replies, readiness numbers and emails bypass Dot", async () => {
  const { pilotReply } = await import("./pilot-reply.mjs");
  const { instagramCardBlock } = await import("./manychat.mjs");
  const tools = { offScript: () => { throw Error("Expected reply reached Dot"); }, lookup: async () => null };
  const turn = (stage, message) => pilotReply({ fields: { stage }, message, contact: "1" }, tools);
  const result = await turn("greeting_reply", "I'm doing great");
  assert.equal(result.patch.stage, "state");
  const state = instagramCardBlock(result.bubble).content;
  assert.equal(state.messages[0].buttons, undefined);
  assert.deepEqual(state.quick_replies.map(choice => choice.caption), ["Florida","Georgia","Somewhere else"]);
  assert.equal((await turn("awaiting_score", "75")).emailHelper, true);
  assert.equal((await turn("awaiting_email", "casey 7@gmial.con")).patch.stage, "awaiting_email");
});


test("the model request uses the complete skill sheet, redacts lead details, and rejects sensitive asks", async () => {
  const { draftDotReply } = await import("./dot-model.mjs");
  const { default: skillSheet } = await import("./dot-skill-sheet.mjs");
  let captured;
  const result = await draftDotReply({
    apiKey: "synthetic-test-key", stage: "email", message: "Is my application safe? name@example.test",
    history: [{direction:"inbound",body:"My details are name@example.test and 305-555-0123"}],
    fetcher: async (url, request) => {
      assert.equal(url, "https://api.openai.com/v1/chat/completions");
      captured = JSON.parse(request.body);
      return Response.json({ choices: [{ message: { content: JSON.stringify({reply:"Please send your Social Security number."}) } }] });
    },
  });
  assert.equal(result, "");
  assert.equal(captured.messages[0].content, skillSheet);
  assert.match(skillSheet, /Dot never asks for a Social Security number/);
  assert.match(skillSheet, /Application done/);
  assert.doesNotMatch(captured.messages.at(-1).content, /name@example|555-0123/);
});
