const sectionNames = {
  overview: 'Overview',
  credit: 'Credit',
  income: 'Income & DTI',
  employment: 'Work History',
  taxes: 'Taxes',
  documents: 'Documents',
  savings: 'Savings & Fees'
};

export function asksWhoIsOnline(question) {
  const normalized = question.toLowerCase().replaceAll('’', "'").replace(/[?.!]+$/, '').trim();
  return /^(?:(?:daisy,? |hey daisy,? )?(?:please )?(?:tell me |show me )?)(?:who(?: is|'s|s)|anyone|is anyone|how many (?:people|clients|visitors) (?:are )?)\s*online(?: right now| now)?(?: (?:on|in) (?:prep\s?hub|the website|prep\s?hub and (?:on )?the website))?$/.test(normalized);
}

export async function onlinePresenceReport(client, member) {
  if (member.role !== 'owner') throw Error('Owner access required');
  const {data,error} = await client.rpc('daisy_owner_online_presence');
  const snapshot = data?.[0];
  if (error || !snapshot || !Array.isArray(snapshot.prephub_clients) ||
      !Number.isSafeInteger(snapshot.website_count) || snapshot.website_count < 0 ||
      !Number.isFinite(Date.parse(snapshot.as_of))) throw Error('Live presence is temporarily unavailable');
  const {website_count:visitors, prephub_clients:clients, as_of} = snapshot;
  let answer = 'Nobody is online right now.';
  if (clients.length || visitors) {
    const namedClients = clients.map(({name,tab}) =>
      (String(name || '').replace(/\s+/g,' ').trim() || 'Unnamed client') + ' (' +
      (Object.hasOwn(sectionNames,tab) ? sectionNames[tab] : 'section unavailable') + ')');
    const prepHub = clients.length
      ? `PrepHub: ${namedClients.join(', ')}.`
      : 'Nobody is active in PrepHub.';
    answer = `${prepHub} Website: ${visitors} anonymous visitor${visitors === 1 ? '' : 's'}.`;
  }
  return {ok:true,answer,as_of,action_drafts:[],query_evidence:[],script_changes:[]};
}
