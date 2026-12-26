import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {digits,STOPPED} from "../manager/form-started.mjs";
const read=f=>readFileSync(new URL("../"+f,import.meta.url),"utf8");
const html=read("index.html"),sql=read("supabase/migrations/20261226140000_form_started.sql");
test("tapping YES, I WANT HELP saves their contact info before any question",()=>{
  const tap=html.slice(html.indexOf("window.dpaSaveLeadAndContinue"),html.indexOf("function dpaRenderQuestion"));
  assert.ok(tap.indexOf("leadData.application_terms=")<tap.indexOf('dpaSaveStart("credit")'));
  assert.ok(tap.indexOf('dpaSaveStart("credit")')<tap.indexOf("dpaGoToStep(3),300"));
});
test("a failed save never stops the form",()=>assert.match(html,/form_start[\s\S]{0,900}\.catch\(\(\)=>\{\}\)/));
test("every question the form asks has a place to stop",()=>{
  for(const [,t] of html.matchAll(/\{type:"(\w+)",mini/g)) assert.ok(STOPPED[t==="employment"?"job":t],t);
  for(const k of Object.keys(STOPPED)) assert.ok(sql.includes(`'${k}'`),k);
});
test("the public can add an unfinished form but never read one",()=>{
  assert.match(sql,/revoke all on public\.form_started from public, anon, authenticated/);
  assert.match(sql,/function public\.form_start\(p jsonb\) returns void/);
  assert.doesNotMatch(sql,/manager_form_started\(\) to [^;]*anon/);
});
test("phones",()=>assert.equal(digits("+1 (305) 555-0101"),"3055550101"));
