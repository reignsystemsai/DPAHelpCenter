import test from "node:test"; import assert from "node:assert/strict"; import {readFileSync} from "node:fs";
import {EVENT,TOPICS,PROGRAMS,FIELDS,fill} from "../manager/event-track.mjs";
import {eventBrief,eventClosings,eventTools} from "../supabase/functions/event-call/daisy.mjs";
const read=f=>readFileSync(new URL("../"+f,import.meta.url),"utf8"),sql=read("supabase/migrations/20261226170000_event_track.sql");
const v={first:"Maria",date:"Tuesday, January 26",next:"Tuesday, January 26",topic:TOPICS["2027-01-26"],programs:PROGRAMS.GA,join:"https://www.dpahelpcenter.com/live/?k=AAAAAAAAAAAAAAAAAAAAAA.0123456789abcdef"};
test("every message has a time slot on the same day, hour, channel and side",()=>{
  for(const s of EVENT.filter(s=>s.ch!=="call")){const m=new RegExp(`\\('${s.id}','${s.ch==="text"?"sms":"email"}',(.*?),time '${s.at}','${s.side}'\\)`).exec(sql);assert.ok(m,s.id);if(s.days<0)assert.ok(m[1].includes(`p_event - ${-s.days}`),s.id);}
});
test("everything in braces fills in",()=>{for(const s of EVENT){assert.doesNotMatch(fill(s.subject+s.body,v),/[{}]/,s.id);for(const [,k] of (s.subject+s.body).matchAll(/\{(\w+)\}/g))assert.ok(FIELDS.includes(k));}});
test("texts keep the link and STOP and fit",()=>{for(const s of EVENT.filter(s=>s.ch==="text")){const t=fill(s.body,v);assert.match(t,/Reply STOP to opt out\.$/);assert.ok(t.includes(v.join));assert.ok(t.length<306,String(t.length));}});
test("Georgia buyers are not sent the Florida programs",()=>assert.doesNotMatch(fill(EVENT[0].body,v),/Florida/));
test("copy rules",()=>{for(const s of EVENT)assert.doesNotMatch(s.body,/down payment and closing|—/);});
test("Daisy has a last line for every ending on both calls",()=>{for(const side of ["out","in"]){const p={name:"Maria",side,when:"tomorrow night",topic:"credit"},c=eventClosings(p);for(const o of eventTools(side).at(-1).parameters.properties.outcome.enum)assert.ok(c[o],side+o);assert.match(eventBrief(p),/AI assistant at DPA Help Center/);assert.doesNotMatch(eventBrief(p),/undefined|\$\{/);}});
test("nothing still says the event is 30 minutes",()=>{for(const f of ["webinar/prephub-live/approved-copy.mjs","webinar/prephub-live/templates.mjs"])assert.doesNotMatch(read(f),/30 minutes|1800000/);});
