import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {normalizeSmsConsent,SMS_DISCLOSURE_TEXT,SMS_DISCLOSURE_VERSION,SMS_BUTTON_TEXT,SMS_BUTTON_VERSION} from '../supabase/functions/_shared/sms-consent.ts';
const html=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');
test('Missing, unchecked, string and obsolete consent never enroll a client',()=>{
 for(const input of [undefined,{}, {opted_in:true}, {opted_in:'true',disclosure_version:SMS_DISCLOSURE_VERSION},{opted_in:false,disclosure_version:SMS_DISCLOSURE_VERSION},{opted_in:true,disclosure_version:'old'}])assert.equal(normalizeSmsConsent(input,'15555550101').opted_in,false);
});
test('Explicit checkbox saves authoritative disclosure and receipt, not caller-supplied text',()=>{
 const x=normalizeSmsConsent({opted_in:true,disclosure_version:SMS_DISCLOSURE_VERSION,disclosure_text:'fabricated',source_url:'https://example.com',client_submitted_at:'2026-10-22T00:00:00Z'},'15555550101','2026-10-22T00:00:01Z');
 assert.equal(x.opted_in,true);assert.equal(x.disclosure_text,SMS_DISCLOSURE_TEXT);assert.equal(x.source_url,'https://www.dpahelpcenter.com/');assert.equal(x.received_at,'2026-10-22T00:00:01Z');assert.equal(x.phone,'15555550101');
});
test('The button line is saved as a button, word for word, and only after the tap',()=>{
 const x=normalizeSmsConsent({opted_in:true,disclosure_version:SMS_BUTTON_VERSION,disclosure_text:'fabricated'},'15555550101');
 assert.equal(x.opted_in,true);assert.equal(x.capture_method,'contact_button');assert.equal(x.disclosure_text,SMS_BUTTON_TEXT);
 const line=html.match(/<span id="contactLine"[^>]*>(.*?)<\/span>/)[1].replace(/<[^>]+>/g,'');assert.equal(line,SMS_BUTTON_TEXT);
 assert.ok(html.indexOf('id="contactLine"')<html.indexOf('id="leadNextBtn"'));assert.ok(!html.includes('smsOptIn'));
 for(const f of ['sms-terms/index.html','supabase/migrations/20261230280000_contact_line.sql'])assert.ok(fs.readFileSync(new URL('../'+f,import.meta.url),'utf8').includes(line),f);
 assert.ok(html.includes('sms_consent:{opted_in:!!leadData.contact_ok'));assert.ok(html.includes('href="/privacy/"'));assert.ok(html.includes('href="/sms-terms/"'));
});
test('Homepage JavaScript remains valid',()=>{for(const m of html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g))if(m[1].trim())new vm.Script(m[1]);});
