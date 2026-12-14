import { areas, firstName, links, states } from "./flow.mjs";

const bubble = (...ideas) => ideas.join("\n\n");
const link = (label, url) => ({ label, url });
const saveSpot = link("Save my spot", links.live);
const node = (caption, target) => ({ type: "node", caption, target });
const firstLiveButtons = [
  { type: "url", caption: "Save my spot", url: links.live,
    actions: [{ action: "add_tag", tag_name: "PREPHUB first Live tapped" }] },
];
const timelineLiveButtons = [
  { type: "url", caption: "Save my spot", url: links.live,
    actions: [{ action: "add_tag", tag_name: "PREPHUB timeline Live tapped" }] },
];
const shortDate = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric",
});
const startHere = link("Start → Get My DPA", links.readiness);
const greet = name => firstName(name) ? `Hey ${firstName(name)}!` : "Hey!";
const stateQuestion = "Are you a first-time homebuyer in Florida or Georgia?";
const emoji = /\p{Extended_Pictographic}(?:\uFE0F)?/gu;

export const prompts = {
  greeting_reply: { text: "How are you doing? 😊" },
  state: { text: stateQuestion, replies: ["Florida", "Georgia", "Somewhere else"] },
  interest: { text: "Is that something that would interest you?", replies: ["Yes!"] },
  first_live: { text: "Would you like to save your spot for the live?", link: saveSpot },
  timeline_live: { text: "Would you like to save your spot for the live?", link: saveSpot },
  awaiting_application: { text: "Let me know when you finish your application.", link: link("Start my application", links.application) },
  awaiting_booking: { text: "Let me know if you’d like to set up a time to talk." },
  booking_opened: { text: "How did it go with picking a time to talk?" },
  readiness: { text: "When you're done, come back and let me know, okay? 👍", link: startHere },
  email: { text: "Go ahead and send me the email you used, so I can look you up and go over your readiness score with you." },
  manual_score: { text: "Just tell me your score and the areas it showed you 😊" },
  area: { text: "Which one would you like to start with?", replies: Object.values(areas).map(area => area.label) },
  timeline: { text: "About how long will that take?", replies: ["2 weeks", "1 month", "3 months", "6+ months"] },
  // The wrap-up question is sent once by ManyChat, then the stored choice stays available.
  wrap: { text: "Anything else I can help with?", replies: ["Talk to Doug", "No, thanks"] },
};

export function greeting(name, answer) {
  return answer
    ? { ...prompts.state, text: bubble(`${greet(name)} Nice to meet you 😊`, answer.replace(emoji, "").trim(), stateQuestion) }
    : { text: bubble(`${greet(name)} Nice to meet you.`, prompts.greeting_reply.text) };
}

export function resumeBubble(answer) {
  if (answer.bubble) return answer.bubble;
  const prompt = prompts[answer.resume_stage];
  if (answer.action !== "resume" || !prompt) return { text: answer.reply };
  if (!prompt.text) return { ...prompt, text: answer.reply };
  if (!answer.reply) return prompt;
  const question = answer.reply.match(emoji) ? prompt.text.replace(emoji, "").trim() : prompt.text;
  return { ...prompt, text: answer.reply === "Hey! 😊" ? `${answer.reply} ${question}` : bubble(answer.reply, question) };
}

export const statePrompt = {
  ...prompts.state,
  text: bubble("Glad to hear that! 😎", `Real quick, ${stateQuestion[0].toLowerCase()}${stateQuestion.slice(1)}`),
};
export const outside = { text: bubble("Oh, I'm sorry to hear that.", "I only help people in Florida or Georgia right now.") };
export const decline = { text: bubble("No problem!", "If anything changes, I'm right here 😊"), link: saveSpot };
export const readiness = {
  text: bubble("Outstanding! 😁 The first step is getting your readiness score, 0 to 100%. It takes about 2 minutes.",
    "When you're done, come back and tell me what percentage it gave you, okay? 👍"),
  link: startHere,
};
export const dougHandoff = { text: "Absolutely! I'll have Doug reach out to you 😊" };
export const askEmail = { text: bubble("Excellent 😁", prompts.email.text) };
export const miss = { text: bubble("I couldn't find that one.", "Can you double-check the email?") };
export const manual = { text: bubble("No worries!", prompts.manual_score.text) };
export const later = { text: bubble("No problem!", "Tap Start → Get My DPA anytime. You're welcome to join me live if you have questions."),
  buttons: [startHere, saveSpot].map(button => ({type: "url", caption: button.label, url: button.url})) };
export const nudge = { text: bubble("Just checking in 😊", "Tap Start → Get My DPA whenever you're ready."), link: startHere };
export const wrap = { text: "Is there anything else I can help you with?", ...prompts.wrap };

export function program(state, image) {
  const info = states[state];
  if (!info) return null;
  return {
    image, title: `Excellent 😊 ${info.name} has programs up to ${info.amount}`,
    line: prompts.interest.text,
    buttons: [node("Yes!", `Step 4 · ${info.name} live invite`)],
  };
}

export function liveInvite(state, nextEvent, image, first, tapUrl = links.live) {
  if (!Object.hasOwn(states, state) || !nextEvent?.starts_at) return null;
  const date = shortDate.format(new Date(nextEvent.starts_at));
  return first ? {
    image, title: `Real quick, before I forget 😎 I go live ${date}, 7 PM ET`,
    line: "You'll need this, save your spot for later 👇", buttons: firstLiveButtons.map(button => ({ ...button, url: tapUrl })),
  } : {
    image, title: "Outstanding! I'll check back then 😊",
    line: `Meanwhile, I go live ${date}, 7 PM ET. Bring your questions!`,
    buttons: timelineLiveButtons.map(button => ({ ...button, url: tapUrl })),
  };
}

export function readinessReply({ name, score, areaKeys }) {
  if (!Number.isInteger(score) || score < 0 || score > 100) return null;
  const who = firstName(name);
  const gotIt = emoji => who ? `Got it, ${who}! ${emoji}` : `Got it! ${emoji}`;
  if (score === 100) return {
    text: bubble(gotIt("🎉"), "PREPHUB shows you're at 100%. You're ready!", "Your next step is your application."),
    link: link("Start my application", links.application),
  };
  const remaining = [...new Set(areaKeys)].filter(key => Object.hasOwn(areas, key));
  if (!remaining.length) return null;
  const names = remaining.map(key => areas[key].label);
  const prose = names.map(name => name.toLowerCase());
  const areaList = prose.length > 1 ? `${prose.slice(0, -1).join(", ")}, and ${prose.at(-1)}` : prose[0];
  return { ...prompts.area, replies: names,
    text: bubble(gotIt("😊"), `PREPHUB shows you're at ${score}%, with ${names.length} ${names.length === 1 ? "area" : "areas"} left to work on: ${areaList}.`,
      `Inside PREPHUB you'll see a plan for each one. ${prompts.area.text}`) };
}

export function planReply(key) {
  if (!Object.hasOwn(areas, key)) return null;
  return { ...prompts.timeline, text: bubble(`Excellent! 🎉 Inside PREPHUB, you can open your ${areas[key].label.toLowerCase()} plan.`, prompts.timeline.text),
    link: link("Open PREPHUB", `${links.prephub}?view=${areas[key].section}`) };
}

export function goodbye(name) {
  const who = firstName(name);
  return { text: bubble(who ? `Thank you ${who}!` : "Thank you!", "You're closer than you think 😎") };
}
