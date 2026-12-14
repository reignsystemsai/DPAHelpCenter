import test from 'node:test';
import assert from 'node:assert/strict';
import {asksWhoIsOnline,onlinePresenceReport} from '../supabase/functions/manager-daisy/online-presence.mjs';

test('online questions use an exact read-only route', () => {
  for (const question of ['Who’s online?', "Who's online right now?", 'Who is online in Prep Hub?',
    'Daisy, tell me who is online.', 'Is anyone online?', 'How many clients are online?']) {
    assert.equal(asksWhoIsOnline(question), true, question);
  }
  for (const question of ['Who is online and call them', 'Call Alice', 'Who is online in the Slack group?']) {
    assert.equal(asksWhoIsOnline(question), false, question);
  }
});

test('the owner report names each client and current section, keeping website visits anonymous', async () => {
  const at = '2026-12-14T15:12:00.000Z';
  const data = [{website_count:2,as_of:at,prephub_clients:[
    {name:'Test Buyer',tab:'taxes'},{name:'Second Test',tab:'credit'}
  ]}];
  const client = {rpc: async name => {
    assert.equal(name, 'daisy_owner_online_presence');
    return {data};
  }};
  assert.deepEqual(await onlinePresenceReport(client,{role:'owner'}),{
    ok:true,answer:'PrepHub: Test Buyer (Taxes), Second Test (Credit). Website: 2 anonymous visitors.',
    as_of:at,action_drafts:[],query_evidence:[],script_changes:[]
  });
  data[0].website_count=0;
  data[0].prephub_clients=[];
  assert.equal((await onlinePresenceReport(client,{role:'owner'})).answer,'Nobody is online right now.');
});

test('a non-owner cannot even read the presence RPC, and unavailable data is not an empty site', async () => {
  const client={rpc:async()=>assert.fail('Non-owner must not call presence RPC')};
  await assert.rejects(onlinePresenceReport(client,{role:'partner'}),/Owner access required/);
  await assert.rejects(onlinePresenceReport({rpc:async()=>({error:{}})},{role:'owner'}),/temporarily unavailable/);
});
