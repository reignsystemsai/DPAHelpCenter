import assert from 'node:assert/strict';
import test from 'node:test';
import {renderDpaAccessEmail,renderDpaAuditEmail,renderDpaEmail} from '../manager/dpa-email-brand.mjs';
import {renderDpaReadinessEmail,DPA_READINESS_STAGES} from '../manager/dpa-readiness-templates.mjs';
import {preparationEmailHtml} from '../manager/prephub-plan-email.mjs';

const address = '30 N Gould St, Ste R, Sheridan, WY 82801';
const unsubscribeUrl = 'https://www.dpahelpcenter.com/unsubscribe/';
const accessUrl = 'https://www.dpahelpcenter.com/prephub/';
const publisher = {address,unsubscribeUrl,accessUrl};
const branded = html => {
  for (const marker of ['DPA HELP CENTER','#081F5C','#D22630','Inter,Arial','Gelasio,Georgia',address,unsubscribeUrl]) {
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
