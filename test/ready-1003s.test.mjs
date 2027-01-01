import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
const read = f => readFileSync(new URL("../" + f, import.meta.url), "utf8"), sql = read("supabase/migrations/20270102130000_ready_1003s.sql");
test("the 1003 list is the owner's only, and never carries what is in the application", () => {
  assert.match(sql, /m\.role = 'owner'/); assert.match(sql, /revoke all .* from public, anon, authenticated/); assert.doesNotMatch(sql, /encrypted_payload|ssn/i);
});
test("the file is named for the client", () => {
  const window = {}; new Function("window", "document", read("manager/application-review.js"))(window, {});
  assert.equal(window.name1003("Jane O'Neil-Smith"), "Jane O'Neil-Smith - 1003.xml"); assert.equal(window.name1003("José/../Peña"), "José..Peña - 1003.xml"); assert.equal(window.name1003(""), "Client - 1003.xml");
});
