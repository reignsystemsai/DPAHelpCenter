import test from "node:test"; import assert from "node:assert/strict";
import { needsText, slugFor, updateText } from "./words.mjs";
test("needs read like a sentence", () => { assert.equal(needsText([0]), "credit"); assert.equal(needsText([0, 2]), "credit and income"); assert.equal(needsText([0, 1, 2]), "credit, taxes and income"); assert.equal(needsText([]), ""); });
test("links are simple and never a website folder", () => { assert.equal(slugFor("Nina Cole")[0], "nina"); assert.equal(slugFor("Nina Cole")[1], "ninac"); assert.equal(slugFor("Manager Smith")[0], "managers"); assert.equal(slugFor("José Peña")[0], "jose"); assert.ok(slugFor("Bo").every((s) => /^[a-z0-9]{2,30}$/.test(s))); });
test("updates never carry numbers about the client", () => {
  const to = { name: "Nina Cole", bdm: false };
  for (const kind of ["prephub", "ready", "approved", "picked"]) assert.doesNotMatch(updateText({ kind, client: "Omar", needs: [0], own: false, to }).text, /\d/);
  assert.match(updateText({ kind: "prephub", client: "Omar", needs: [0], own: false, to }).text, /^Hi Nina, Omar came in through your link and is in PrepHub working on credit\./);
  assert.match(updateText({ kind: "approved", client: "Omar", needs: [], own: true, picked: "Nina Cole", to: { name: "Lawrence T", bdm: true } }).text, /assigned to Nina Cole/);
  assert.match(updateText({ kind: "ready", client: "Omar", needs: [], own: false, to: { name: "Lawrence T", bdm: true, for: "Nina Cole" } }).text, /sent in by Nina Cole/);
});
