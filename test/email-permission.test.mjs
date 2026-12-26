import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync, readdirSync} from "node:fs";
const read=f=>readFileSync(new URL("../"+f,import.meta.url),"utf8");
const sql=readdirSync(new URL("../supabase/migrations/",import.meta.url)).filter(f=>f>="20261226130000").map(f=>read("supabase/migrations/"+f)).join("\n");

test("the home form popup covers emails and the button saves that yes",()=>{
  const html=read("index.html");
  const saved=/application_terms=\{version:"([^"]+)"[^}]*text:"([^"]+)"/.exec(html);
  const shown=html.match(/<p class="fx-terms">(.*?)<\/p>/)[1].replace(/<[^>]+>/g,"");
  assert.equal(shown,saved[2]);
  const popup=/<h3>Emails<\/h3><p>(.*?)<\/p>/.exec(html)[1];
  assert.match(popup,/may email me[\s\S]*unsubscribe/);
  assert.ok(html.includes(`opted_in:leadData.application_terms?.version==="${saved[1]}"`));
  assert.ok(sql.includes(saved[2]+" Terms popup, Emails: "+popup));
});
for(const page of ["info","ig-call"]) test(`${page} saves email permission from the button`,()=>{
  const html=read(page+"/index.html");
  assert.match(html,/marketing_email_consent: \{ opted_in: true, version: '2026-12-02', capture_method: 'booking_button' \}/);
  assert.match(html,/By tapping Book my call, you agree to our/);
});
test("the Terms cover email and unsubscribing",()=>{
  assert.match(read("terms/index.html"),/<h2>Emails<\/h2>[\s\S]*may email you[\s\S]*unsubscribe/);
});
test("no lead form looks for a checkbox that is not on the page",()=>{
  for(const f of ["index.html","info/index.html","ig-call/index.html"]) assert.doesNotMatch(read(f),/marketingEmailOptIn/);
});
