import assert from 'node:assert/strict';
import test from 'node:test';
import {renderDpaAccessEmail,renderDpaAuditEmail,renderDpaEmail} from '../manager/dpa-email-brand.mjs';
import {renderDpaReadinessEmail,DPA_READINESS_STAGES} from '../manager/dpa-readiness-templates.mjs';
import {preparationEmailHtml,preparationEmailText} from '../manager/prephub-plan-email.mjs';
import {renderNurtureEmail,templates} from '../manager/nurture-templates.mjs';
import {prephubPlanSms,resolveDpaOfferState} from "../manager/dpa-state-offer.mjs";
import {renderLivePiece} from '../webinar/prephub-live/templates.mjs';

const address = '30 N Gould St, Ste R, Sheridan, WY 82801';
const unsubscribeUrl = 'https://www.dpahelpcenter.com/unsubscribe/';
const accessUrl = 'https://www.dpahelpcenter.com/prephub/';
const publisher = {address,unsubscribeUrl,accessUrl};
const branded = html => {
  for (const marker of ['DPA HELP CENTER','#021124','#D22630','Inter,Arial','Gelasio,Georgia',address,unsubscribeUrl]) {
    assert.ok(html.includes(marker),marker);
  }
};

test('readiness, intake, all access variants, and consent share the publisher shell', () => {
  for (const stage of Object.keys(DPA_READINESS_STAGES)) {
    branded(renderDpaReadinessEmail(stage,{...publisher,firstName:'Alex',workshopUrl:accessUrl,applicationUrl:accessUrl}).html);
  }
  branded(preparationEmailHtml('Alex',75,['taxes'],accessUrl,publisher));
  for (const kind of ['prephub','application','application-code','workbook-code']) {
    branded(renderDpaAccessEmail(kind,{...publisher,code:'123456'}));
  }
  const consent = renderDpaAuditEmail('consent',{...publisher,subject:'Call preference',contactUrl:accessUrl});
  branded(consent);
  assert.match(consent,/It’s optional/);
  branded(renderDpaAuditEmail('next_step',{...publisher,subject:'Next step',preparationUrl:accessUrl,applicationUrl:accessUrl}));
});

test('requires a publisher address and valid unsubscribe link and escapes user copy', () => {
  assert.throws(() => renderDpaEmail({title:'No address',unsubscribeUrl}),/address/);
  assert.throws(() => renderDpaEmail({title:'Invalid link',address,unsubscribeUrl:'javascript:alert(1)'}),/unsubscribe/);
  const html = renderDpaEmail({...publisher,title:'<Doug>',actions:[{label:'unsafe',url:'javascript:alert(1)'}]});
  assert.match(html,/&lt;Doug&gt;/);
  assert.doesNotMatch(html,/javascript:|<Doug>/);
});


test('all nurture templates use the approved webinar wordmark and retain their actions', () => {
  const signedLink = accessUrl + 'open.html#test-entry';
  const workshopUrl = 'https://www.dpahelpcenter.com/webinar/test/';
  const webinar = renderLivePiece('28d', {
    event: Date.parse('2026-12-30T00:00:00Z'), register:workshopUrl, unsubscribe:unsubscribeUrl
  }).html;
  for (const marker of ['DPA HELP CENTER','#021124','#D22630','Inter, Arial','Gelasio, Georgia',address]) {
    assert.ok(webinar.includes(marker), marker);
  }
  for (const key of Object.keys(templates)) {
    const message = renderNurtureEmail(key, {
      first:'Alex',score:75,section:'Credit',video:workshopUrl,login:signedLink,
      applicationURL:signedLink.replace("/prephub/open.html","/application/"),address,unsubscribe:unsubscribeUrl
    });
    branded(message.html);
    const start = /^day-/.test(key); // Before the first login: one button to their plan, and only day 5 carries the video.
    if (!start || key === 'day-5') assert.ok(message.html.includes(workshopUrl), key);
    if (['dpa-welcome','ready','application','manychat-welcome'].includes(key)) {
      assert.ok(message.html.includes(signedLink.replace('/prephub/open.html','/application/')),key);
    }
    if (start || /^(income|taxes)-/.test(key)) assert.match(message.html, /open\.html\?view=(overview|documents|income|employment|taxes)#test-entry/, key);
    else if (!['dpa-welcome','ready','application'].includes(key)) assert.ok(message.html.includes(signedLink),key);
    assert.doesNotMatch(message.subject + message.body, /\b(?:PrepHub|Prep Hub)\b/);
  }
});

test('intake plan and welcome retain the deployed offer and qualification by state', () => {
  for (const [state, headline] of [['FL','Get up to $35,000'],['GA','Down payment assistance starts here'],[null,'Down payment assistance starts here']]) {
    const plan = preparationEmailHtml('Alex',75,['taxes'],accessUrl,{...publisher,state});
    const welcome = renderDpaReadinessEmail('ready',{
      ...publisher,state,firstName:"Alex",workshopUrl:accessUrl,applicationUrl:'https://www.dpahelpcenter.com/application/'
    });
    const fallback = renderNurtureEmail('dpa-welcome',{
      ...publisher,state,unsubscribe:unsubscribeUrl,first:'Alex'
    });
    for (const html of [plan,fallback.html]) {
      branded(html);
      assert.ok(html.includes(headline),headline);
    }
    branded(welcome.html);
    const subject = state === "FL"
      ? "Alex, you could get "+headline.slice(4).toLowerCase()+" toward your down payment / closing costs"
      : "Down payment assistance starts here";
    assert.equal(welcome.subject,subject);
    assert.equal(welcome.text.split("\n\n")[0],subject);
    assert.ok(welcome.html.includes(subject));
    if(state==="FL") assert.match(welcome.html,/Florida Hometown Heroes/);
    if(state!=="FL") assert.doesNotMatch(welcome.html,/Georgia Dream|12,500/);
    assert.deepEqual(welcome.ctas.map(([label])=>label),["Get my assistance","Start my application"]);
    assert.doesNotMatch(welcome.html+welcome.subject+welcome.text,/✅|🎉|🎊|◆|●|Doug Thompson/);
    assert.match(welcome.html,/Douglas Thompson/);
    assert.match(welcome.html,/You’re closer than you think. Here’s your next step./);
    const text = prephubPlanSms({firstName:"Alex",score:75,section:"taxes",state,url:accessUrl});
    assert.ok(text.includes(headline));
    assert.equal(text.includes("For those who qualify, program rules apply."),state === "FL");
    if (state === "FL") assert.match(welcome.html,/For those who qualify, program rules apply/);
  }
});


test("intake state wins over ZIP, then ZIP wins over phone", () => {
  assert.equal(resolveDpaOfferState({assessment:{state:"Florida",zip:"30303",source:"GA"},phone:"4045550100"}),"FL");
  assert.equal(resolveDpaOfferState({assessment:{state:"GA",zip:"32801"},phone:"6895550100"}),"GA");
  assert.equal(resolveDpaOfferState({assessment:{zip:"30303",utm_campaign:"FL"},phone:"6895550100"}),"GA");
  assert.equal(resolveDpaOfferState({assessment:{utm_campaign:"GA"},phone:"6895550100"}),"FL");
  assert.equal(resolveDpaOfferState({assessment:null,phone:"4045550100"}),"GA");
  assert.equal(resolveDpaOfferState({assessment:{zip:"10001",source:"Florida"},phone:"2025550100"}),null);
});


test("each offer-bearing message shows only its resolved state or a neutral offer", () => {
  for(const state of ["FL","GA",null]){
    const other = state === "FL" ? /Georgia Dream|Georgia highlight|12,500/i
      : /Georgia Dream|Florida Hometown Heroes|Georgia highlight|Florida highlight|35,000|12,500|35K/i;
    const own = state === "FL" ? /35,000/ : /Down payment assistance starts here/i;
    const texts = [
      ...[0,25,50,75,100].flatMap(score=>[
        preparationEmailHtml("Douglas",score,["taxes"],accessUrl,{...publisher,state}),
        preparationEmailText("Douglas",score,["taxes"],accessUrl,state),
      ]),
      ...["welcome","welcome-back","dpa-welcome","ready","manychat-welcome"].map(key=>renderNurtureEmail(key,{
        ...publisher,first:"Douglas",state,stage:"new",unsubscribe:unsubscribeUrl
      }).html),
      renderDpaReadinessEmail("ready",{...publisher,state,firstName:"Douglas",workshopUrl:accessUrl,applicationUrl:accessUrl}).html,
      prephubPlanSms({firstName:"Douglas",score:50,section:"taxes",state,url:accessUrl}),
      renderLivePiece("28d",{event:Date.UTC(2026,11,30),state,unsubscribe:unsubscribeUrl}).html,
    ];
    for(const text of texts){
      assert.match(text,own);
      assert.doesNotMatch(text,other);
    }
  }
});
