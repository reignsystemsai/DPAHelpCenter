const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");
const { randomUUID } = require("node:crypto");

const watcher = fs.readFileSync(path.join(__dirname, "../stall-watch-extension/watch.js"), "utf8");

async function exercise(host, route) {
  const messages = [];
  const interactions = {};
  const start = Date.now();
  let now = start;
  let tick;
  const origin = "https://" + host;
  const location = { hostname: host, origin, pathname: route };
  const editor = {
    textContent: "", getClientRects: () => [1],
    closest: (selector) => selector === "main, form" ? {} : null,
    matches: () => host === "chatgpt.com",
    contains: (el) => el === editor,
  };
  const main = { querySelectorAll: () => [] };
  const document = {
    title: "Stall Watch draft verification",
    querySelector: () => main,
    querySelectorAll: (selector) => selector.includes("#prompt-textarea") ? [editor] : [],
    addEventListener: (name, cb) => { interactions[name] = cb; },
  };
  vm.runInNewContext(watcher, {
    document, location, getComputedStyle: () => ({ visibility: "visible" }),
    Date: class extends Date { static now() { return now; } },
    setInterval: (cb) => { tick = cb; },
    chrome: { runtime: { sendMessage: async ({payload}) => { messages.push(payload); return { queued: true }; } } },
  });
  const flush = () => new Promise(setImmediate);
  await flush();

  editor.textContent = "private fixture text";
  interactions.input({target: editor});
  await tick();
  now = start + 59000;
  await tick();
  assert.equal(messages.length, 0);
  now = start + 60000;
  await tick();
  assert.equal(messages.length, 1);
  assert.equal(messages[0].event, "stall_open");
  assert.equal(messages[0].escalate, false);

  // A successful page Send clears the composer and may assign the new conversation URL.
  interactions.click({target: {closest: () => ({})}});
  editor.textContent = "";
  location.pathname = route + "-sent";
  now = start + 61000;
  await tick();
  assert.equal(messages.length, 2);
  assert.equal(messages[1].event, "stall_cleared");
  assert.equal(messages[1].escalate, false);
  assert.equal(messages[1].url, messages[0].url);
  await tick();
  assert.equal(messages.length, 2);
  assert(!JSON.stringify(messages).includes("private fixture text"));
  return messages;
}

test("an unsent ChatGPT draft opens once and Send clears the original URL", async () => {
  const events = await exercise("chatgpt.com", "/c/" + randomUUID());
  if (process.env.STALL_WATCH_TEST_EVENTS) {
    fs.writeFileSync(process.env.STALL_WATCH_TEST_EVENTS, JSON.stringify(events));
  }
});
test("an unsent Claude draft opens once and Send clears the original URL", async () => {
  await exercise("claude.ai", "/chat/" + randomUUID());
});
