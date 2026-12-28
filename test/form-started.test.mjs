import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {digits,STOPPED} from "../manager/form-started.mjs";
const read=f=>readFileSync(new URL("../"+f,import.meta.url),"utf8");
const html=read("index.html"),sql=read("supabase/migrations/20261226140000_form_started.sql");
test("tapping Yes, I want help saves their contact info before any question",()=>{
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
import {text,email,link,first} from "../supabase/functions/form-finish/words.mjs";
import {finishBrief,finishClosings,finishTools} from "../supabase/functions/form-finish/daisy.mjs";
import {followUp} from "../manager/form-started.mjs";
const p={first:"MARIA lopez",token:"abcdefgh_-123456",may_contact:false},pub={business:"DPA Help Center",address:"30 N Gould St",nmls:"1",unsubscribeUrl:"https://x.co/u"};
const line=/id="smsDisclosure"[^>]*>([^<]+)</.exec(html)[1];
test("the switch starts off, its Terms name Daisy, and every record uses its exact words",()=>{
  assert.doesNotMatch(/<input id="smsOptIn"[^>]*>/.exec(html)[0],/checked/);
  assert.match(html,/<h3>Calls<\/h3><p>I agree to be called by DPA Help Center, including by its AI assistant Daisy, at the number provided\.<\/p>/); assert.ok(sql.includes(line.replaceAll("'","''"))); assert.ok(read("sms-terms/index.html").includes(line));
  assert.ok(html.includes('form_version:"home-steps-2026-12-27"')&&sql.includes("home-steps-2026-12-27"));
});
test("the text",()=>{const t=text(p);assert.match(t,/^Hi Maria, it's Doug with DPA Help Center\./);assert.match(t,/Reply STOP to opt out\.$/);assert.ok(t.includes(link(p.token)));assert.ok(t.length<306);assert.match(t,/^[\x20-\x7e]+$/);});
test("emails can be unsubscribed, and only people with the switch off are offered it",()=>{
  for(const kind of ["email","email_next_day"]){const m=email({...p,kind},pub);assert.match(m.html,/Finish my results/);assert.match(m.html,/https:\/\/x\.co\/u/);assert.match(m.text,/Unsubscribe/);}
  assert.match(email({...p,kind:"email_next_day"},pub).html,/texts=1/);
  assert.doesNotMatch(email({...p,kind:"email_next_day",may_contact:true},pub).html,/texts=1/);
  assert.doesNotMatch(email({...p,first:"<img src=x>",kind:"email"},pub).html,/<img src=x/);
});
test("Daisy has a last line for every ending and says she is an AI",()=>{
  const c=finishClosings({name:"Maria"});for(const o of finishTools.at(-1).parameters.properties.outcome.enum)assert.ok(c[o],o);
  assert.match(finishBrief({name:"Maria"}),/AI assistant at DPA Help Center/);
});
test("the list says what went out",()=>{assert.equal(followUp(null),"Not yet");assert.equal(followUp({kind:"call",status:"no_answer",at:0},()=>"Today"),"Daisy called, no answer · Today");assert.equal(followUp({kind:"text",status:"failed",at:0},()=>""),"Text did not go out");});
