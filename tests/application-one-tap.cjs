const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {stripTypeScriptTypes} = require('node:module');
const {test} = require('node:test');
const vm = require('node:vm');

const entryToken = '10000000-0000-0000-0000-000000000001';
const referral = '10000000-0000-0000-0000-000000000002';
const touch = '10000000-0000-0000-0000-000000000003';
const lead = 'DPA-TEST-100';
const site = 'https://www.dpahelpcenter.com';
const read = file => readFileSync(file, 'utf8');

function edgeHelper(name, env = {}) {
  const source = stripTypeScriptTypes(read('supabase/functions/_shared/' + name + '.ts'));
  const scope = {URL, ...env};
  vm.runInNewContext(source.replace(/^export /gm, ''), scope);
  return scope;
}

test('application links use a direct same-site destination and keep both tracking identifiers', async () => {
  const issue = [];
  const {prephubEntry} = edgeHelper('prephub-entry');
  const {emailActivity} = edgeHelper('prephub-email-activity', {Deno:{env:{get:()=>'https://backend.example'}}});
  const db = {rpc: async (name, params) => {
    issue.push([name, {...params}]);
    return {data:name === 'prephub_make_email_activity' ? touch : entryToken};
  }};
  const direct = new URL(await prephubEntry(db, lead, 'application'));
  direct.searchParams.set('ref', referral);
  const tracking = await emailActivity(db, lead);
  assert.equal(tracking.link(direct.href), site + '/application/?ref=' + referral + '&touch=' + touch + '#entry=' + entryToken);
  assert.deepEqual(issue[0], ['prephub_issue_entry_link', {p_lead:lead, p_destination:'application'}]);
  assert.equal(await prephubEntry(db, lead), site + '/prephub/open.html#' + entryToken);
  assert.equal(tracking.link(site + '/application/'), site + '/application/');
  assert.equal(tracking.link('https://example.invalid/application/#entry=' + entryToken), 'https://example.invalid/application/#entry=' + entryToken);
});

function browser(url, destination = 'application', applicationResult) {
  const calls = [];
  const nodes = new Map();
  let current = new URL(url);
  const client = {
    auth:{
      onAuthStateChange(){},
      async getSession(){return {data:{session:null}};},
      async verifyOtp({token_hash,type}){
        calls.push(['verify',token_hash,type]);
        if(type!=='email')return {data:{session:null},error:Error('Fresh accounts need email token verification')};
        return {data:{session:{access_token:'verified-session'},user:{email:'test@example.invalid'}}};
      },
    },
    async rpc(action,{p_lead_id}){calls.push([action,p_lead_id]);return {};},
  };
  const listeners = new Map();
  const state = {value:'',addEventListener(type,listener){listeners.set(type,listener);}};
  const element = id => {
    if(!nodes.has(id)) nodes.set(id,{hidden:false,textContent:'',elements:{namedItem:()=>state},addEventListener(){},querySelector:()=>element('child')});
    return nodes.get(id);
  };
  const context = {
    URL, URLSearchParams, encodeURIComponent,
    window:{supabase:{createClient:()=>client},addEventListener(){}},
    document:{getElementById:element,querySelector:element,visibilityState:'visible'},
    location:{
      get hash(){return current.hash;},
      get search(){return current.search;},
      get pathname(){return current.pathname;},
      get href(){return current.href;},
      get origin(){return current.origin;},
      replace(next){calls.push(['navigate',next]);},
    },
    history:{replaceState(_data,_title,next){current = new URL(next,current);}},
    localStorage:{removeItem(){},setItem(){}},
    async fetch(url, options){
      if(url.endsWith('/prephub-entry')){
        calls.push(['exchange',JSON.parse(options.body).token]);
        return {ok:true,json:async()=>({otp:'verified-otp',lead_id:lead,destination})};
      }
      if(url.endsWith('/prephub-application')){
        calls.push(['load',options.headers.Authorization,JSON.parse(options.body)]);
        return applicationResult ? {ok:true,json:async()=>applicationResult} : {ok:false,json:async()=>({error:'End of test'})};
      }
      calls.push(['tracking',url,options.body]);
      return {ok:true};
    },
  };
  vm.runInNewContext(read('prephub/entry-auth.js'), context);
  return {calls,context,element,selectState(value){state.value=value;listeners.get('change')();},get url(){return current.href;}};
}

test('fresh application tab signs in and requests the specific verified lead with both clicks tracked', async () => {
  const f = browser(site + '/application/?ref=' + referral + '&touch=' + touch + '&lead=wrong#entry=' + entryToken);
  vm.runInNewContext(read('application/application.js'), f.context);
  await new Promise(setImmediate);
  assert.deepEqual(f.calls.filter(([kind])=>kind !== 'tracking'), [
    ['exchange',entryToken], ['verify','verified-otp','email'], ['claim_prephub_lead',lead],
    ['load','Bearer verified-session',{action:'load',leadReference:lead}],
  ]);
  assert(f.calls.some(([,url,body])=>String(url).endsWith('action=application-visit') && JSON.parse(body).ref === referral));
  assert(f.calls.some(([,url])=>String(url).endsWith('prephub-email-activity?id='+touch)));
  assert.equal(f.url, site + '/application/?lead=' + lead);
});

test('a PREPHUB entry token cannot route a visitor into an application', async () => {
  const f = browser(site + '/application/#entry=' + entryToken, 'prephub');
  vm.runInNewContext(read('application/application.js'), f.context);
  await new Promise(setImmediate);
  assert.deepEqual(f.calls, [['exchange',entryToken]]);
  assert.match(f.element('opening').textContent,/does not open this page/);
});

test('already delivered application links keep their application destination and referral', async () => {
  const f = browser(site + '/prephub/open.html?ref=' + referral + '&touch=' + touch + '#' + entryToken);
  vm.runInNewContext(read('prephub/open.js'), f.context);
  await new Promise(setImmediate);
  assert.deepEqual(f.calls.at(-1), ['navigate',site + '/application/?lead=' + lead + '&ref=' + referral]);
});

test('the 75% email link verifies a signup token and reaches its intended preparation page', async () => {
  const f = browser(site + '/prephub/open.html?view=taxes&touch=' + touch + '#' + entryToken, 'prephub');
  vm.runInNewContext(read('prephub/open.js'), f.context);
  await new Promise(setImmediate);
  assert.deepEqual(f.calls.filter(([kind])=>kind !== 'tracking'), [
    ['exchange',entryToken], ['verify','verified-otp','email'], ['claim_prephub_lead',lead],
    ['navigate',site + '/prephub/?lead=' + lead + '&view=taxes'],
  ]);
});


test('public application offer follows the selected state and hides amount and qualification for unknown', () => {
  const f = browser(site + '/application/');
  vm.runInNewContext(read('application/application.js'), f.context);
  for (const [state, title, qualified] of [
    ['', 'Assistance Starts Here', false],
    ['FL', 'Get up to $35,000', true],
    ['GA', 'Get up to $12,500', true],
    ['', 'Assistance Starts Here', false],
  ]) {
    f.selectState(state);
    assert.equal(f.element('application-offer-title').textContent, title);
    assert.equal(f.element('application-offer-qualification').hidden, !qualified);
  }
});

test('one-tap Georgia lead sees the saved-state amount in the authenticated workspace', async () => {
  const f = browser(site + '/application/#entry=' + entryToken, 'application', {leadState:'GA', step:0});
  vm.runInNewContext(read('application/application.js'), f.context);
  await new Promise(setImmediate);
  assert.equal(f.element('application-offer-title').textContent, 'Get up to $12,500');
  assert.equal(f.element('application-offer-qualification').hidden, false);
  assert.equal(f.element('intro').hidden, false);
  assert.equal(f.element('workspace').hidden, false);
});
