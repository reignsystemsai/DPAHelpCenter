// The sample account: the same Manager screens with made-up customers.
// This runs before the page does and takes the place of the database, so a real customer can never load here.
// After a change: npm run sample
function sample() {
  const now = Date.now(), H = 36e5, D = 24 * H, at = (ms: number) => new Date(now + ms).toISOString();
  const me = '00000000-0000-4000-8000-000000000001', id = (n: number) => '00000000-0000-4000-9000-' + String(n).padStart(12, '0');
  // name, last, city, zip, credit, price, income, needs, days ago, how far along (0 to 4)
  const who: any[] = [
    ['Maya', 'Sample', 'Miami', '33129', 702, 415000, 88000, [], 0.1, 4], ['Andre', 'Sample', 'Orlando', '32801', 688, 360000, 79000, [], 0.2, 4],
    ['Tessa', 'Sample', 'Tampa', '33602', 655, 330000, 72000, [], 0.3, 3], ['Luis', 'Sample', 'Hialeah', '33010', 590, 310000, 64000, ['credit'], 0.1, 1],
    ['Priya', 'Sample', 'Kissimmee', '34741', 612, 345000, 81000, ['credit', 'taxes'], 0.2, 2], ['Marcus', 'Sample', 'Jacksonville', '32202', 671, 299000, 58000, ['dti'], 0.3, 1],
    ['Elena', 'Sample', 'Homestead', '33030', 640, 325000, 69000, ['taxes'], 0.4, 2], ['Jordan', 'Sample', 'Lakeland', '33801', 575, 280000, 52000, ['credit', 'job'], 1.2, 0],
    ['Nina', 'Sample', 'Fort Lauderdale', '33301', 695, 390000, 93000, [], 2.1, 2], ['Caleb', 'Sample', 'Brandon', '33510', 628, 305000, 61000, ['job'], 3.3, 1],
  ];
  const phone = (i: number) => '305555' + String(100 + i).padStart(4, '0');
  const leads = who.map((w, i) => ({
    id: id(i), first_name: w[0], last_name: w[1], email: w[0].toLowerCase() + '@example.com', phone: phone(i), city: w[2], zip: w[3], credit_score: w[4], home_price: w[5], estimated_dpa: 15000,
    household_income: w[6], focus_areas: w[7], nurture_state: 'FL', nurture_track: w[7].length ? 'prephub' : 'dpa', assessment: { source: 'DPA Help Center', state: 'FL' }, route: w[7].length ? 'prephub' : 'dpa',
    created_at: at(-w[8] * D), claimed_at: w[9] ? at(-w[8] * D + H / 4) : null, dpa_entered_at: w[7].length ? null : at(-w[8] * D + H / 3), initial_readiness_score: w[7].length ? 100 - 25 * w[7].length : 100,
    current_readiness_score: w[7].length ? 100 - 25 * w[7].length : 100, tax_return_history: w[7].includes('taxes') ? 'not_filed' : 'filed_2_years', employment_history: w[7].includes('job') ? 'gap' : 'employed_2_years',
  }));
  const ops = who.map((w, i) => ({
    lead_id: id(i), app_started: !w[7].length && w[9] > 1, application_submitted_at: !w[7].length && w[9] > 2 ? at(-H) : null, preapproval_received: !w[7].length && w[9] > 3, archived_at: null, deleted_at: null,
    updated_at: at(-H / 2), pipeline_stage: 'New Leads', transaction_workflow: {}, department_status: {}, owner_user_id: me,
  }));
  const comms: any[] = who.flatMap((w, i) => [
    { id: 'e' + i, lead_id: id(i), channel: 'email', direction: 'outbound', occurred_at: at(-w[8] * D + H / 10), status: 'opened', template_key: 'welcome', metadata: {} },
    { id: 't' + i, lead_id: id(i), channel: 'sms', direction: 'outbound', occurred_at: at(-w[8] * D + H / 9), status: 'delivered', template_key: 'welcome_text', metadata: {} },
    ...(w[9] > 1 ? [{ id: 'c' + i, lead_id: id(i), channel: 'call', direction: 'outbound', occurred_at: at(-w[8] * D + H), status: 'answered', template_key: 'call', metadata: {} }] : []),
  ]);
  const chats: Record<string, any[]> = {
    [id(0)]: [{ direction: 'outbound', body: "Congratulations, Maya! You're pre-approved.", at: at(-3 * H), status: 'delivered' }, { direction: 'inbound', body: 'Thank you! Saturday afternoon works for me.', at: at(-2 * H), status: 'received' }],
    [id(3)]: [{ direction: 'outbound', body: 'Hi Luis, your plan is ready in PrepHub.', at: at(-2 * H), status: 'delivered' }, { direction: 'inbound', body: 'Great, I will look at it tonight.', at: at(-H), status: 'received' }],
  };
  const unread = new Set([id(0), id(3)]);
  const call = (i: number, h: number, hub: string, more: any = {}) => ({ at: at(h * H), name: who[i][0] + ' ' + who[i][1], phone: phone(i), city: who[i][2], st: 'FL', hub, kind: 'booked', agent: 'Sample Agent', called: h < 0, picked: h < 0, talked: h < 0, ...more });
  const steps = (i: number) => { const s: any = {}; ['Picked up', 'Link sent', 'Report collected', 'Report reviewed'].slice(0, who[i][9] + 1).forEach((k, n) => { s[k] = at(-who[i][8] * D + (n + 1) * H / 4); }); return s; };
  const tables: Record<string, any[]> = {
    prephub_leads: leads, lead_operations: ops, lead_communications: comms, preparation_tasks: [], prephub_audit_leads: [], lead_notes: [], webinars: [], webinar_registrations: [], helux_cases: [],
    manager_members: [{ user_id: me, email: 'appreview@dpahelpcenter.com', display_name: 'Sample Agent', role: 'owner', active: true, round_robin_enabled: false }],
    prephub_assignment_agents: [{ id: me, name: 'Sample Agent', phone: '3055550199', email: 'agent@example.com', active: true }],
  };
  const rpcs: Record<string, (a: any) => any> = {
    manager_live_people: () => ({ people: [{ id: id(4), at: 'Credit' }], guests: 2 }),
    manager_online_counts: () => [{ website_count: 2, prephub_count: 1 }],
    manager_motherboard_activity: () => who.map((w, i) => ({ id: id(i), pu: w[9] > 0 ? [at(-w[8] * D + H)] : [], rc: w[9] > 1 ? [at(-w[8] * D + 2 * H)] : [] })),
    manager_creditleve_mirror: () => who.map((w, i) => ({ w, i })).filter(q => q.w[7].includes('credit')).map(({ w, i }) => ({ id: id(i), wid: id(i), name: w[0] + ' ' + w[1], phone: phone(i), city: w[2], st: 'FL', score: w[4], at: at(-w[8] * D), sec: 'new', steps: steps(i) })),
    manager_daisy_activity: () => ({ calls: [], hand: [] }), manager_report_facts: () => ({ steps: {}, signins: {} }), manager_journey_facts: () => ({ people: {}, asked: [] }),
    manager_booked_calls: () => ({ realtors: [{ name: 'Sample Agent', company: 'Sample Realty', phone: '3055550199', by: 'Sample Team', on_hold: false }], calls: [call(3, -1, 'credit'), call(4, 2, 'credit'), call(8, 3, 'mortgage'), call(2, 26, 'mortgage'), call(0, 50, 'realtor')] }),
    manager_engagement_ladder: a => (a?.p_lead_ids || []).map((l: string) => ({ lead_id: l, level: 3, reached_at: at(-H) })),
    manager_change_stamp: () => 'sample', bdm_lead_sources: () => ({}), prephub_sms_manager_summary: () => ({ steps: {} }), manager_nurture_track_status: () => null,
    prephub_sms_manager_inbox: a => ({ enabled: true, messages: chats[a?.p_lead] || [], threads: Object.keys(chats).map(l => ({ lead_id: l, name: leads.find(x => x.id === l)!.first_name + ' Sample', unread: unread.has(l), last_inbound_at: at(-H) })) }),
    prephub_sms_manager_reply: a => { (chats[a.p_lead] ||= []).push({ direction: 'outbound', body: a.p_body, at: new Date().toISOString(), status: 'queued' }); unread.delete(a.p_lead); return { ok: true }; },
    prephub_sms_manager_handled: a => { unread.delete(a.p_lead); return { ok: true }; },
  };
  const copy = (v: any) => v === undefined ? null : JSON.parse(JSON.stringify(v));
  // One stand-in for every database question: filters are kept, changes stay in this visit.
  const ask = (rows: any[], answer?: () => any) => {
    let out = rows, one = false, change: any = null;
    const q: any = {
      eq: (k: string, v: any) => { out = out.filter(r => !(k in r) || r[k] === v); return p; }, neq: (k: string, v: any) => { out = out.filter(r => r[k] !== v); return p; },
      in: (k: string, v: any[]) => { out = out.filter(r => !(k in r) || v.includes(r[k])); return p; }, range: (a: number, b: number) => { out = out.slice(a, b + 1); return p; }, limit: (n: number) => { out = out.slice(0, n); return p; },
      single: () => { one = true; return p; }, maybeSingle: () => { one = true; return p; }, update: (c: any) => { change = c; return p; },
      then: (ok: any, bad: any) => { if (change) out.forEach(r => Object.assign(r, change)); return Promise.resolve({ data: copy(answer ? answer() : one ? out[0] ?? null : out), error: null, count: out.length }).then(ok, bad); },
    };
    const p: any = new Proxy(q, { get: (t, k: string) => k in t ? t[k] : typeof k === 'string' && k !== 'catch' && k !== 'finally' ? () => p : undefined });
    return p;
  };
  const from = (t: string) => ask(tables[t] || []);
  const no = { message: 'This is not part of the sample account.' }, off = async () => ({ data: null, error: no });
  const session = { user: { id: me, email: 'appreview@dpahelpcenter.com' }, access_token: 'sample', expires_at: Math.floor(now / 1000) + 86400 * 30 };
  const channel: any = { on: () => channel, subscribe: () => channel, unsubscribe: () => {} };
  const client: any = {
    from, rpc: (n: string, a: any) => ask([], () => (rpcs[n] ? rpcs[n](a) : [])),
    functions: { invoke: async (n: string) => n === 'manager-prephub-engagement' ? { data: { leads: [] }, error: null } : { data: null, error: no } },
    auth: { getSession: async () => ({ data: { session }, error: null }), getUser: async () => ({ data: { user: session.user }, error: null }), refreshSession: async () => ({ data: { session }, error: null }), signOut: async () => ({ error: null }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
    channel: () => channel, removeChannel: () => {}, storage: { from: () => ({ list: async () => ({ data: [], error: null }), createSignedUrl: off, upload: off, getPublicUrl: () => ({ data: { publicUrl: '' } }) }) },
  };
  // The page's own database library cannot replace this, and nothing on the page can reach the real database.
  Object.defineProperty(window, 'supabase', { configurable: false, get: () => ({ createClient: () => client }), set: () => {} });
  const real = window.fetch.bind(window), shut = /(^|\.)supabase\.co$/i;
  window.fetch = ((u: any, o: any) => { const url = new URL(typeof u === 'string' ? u : u.url || String(u), location.href); return shut.test(url.hostname) ? Promise.resolve(new Response(JSON.stringify({ error: no.message }), { status: 403, headers: { 'content-type': 'application/json' } })) : real(u, o); }) as any;
  const open = XMLHttpRequest.prototype.open as any;
  XMLHttpRequest.prototype.open = function (this: any, m: string, u: any, ...r: any[]) { if (shut.test(new URL(u, location.href).hostname)) throw Error(no.message); return open.call(this, m, u, ...r); } as any;
  const Socket = window.WebSocket; (window as any).WebSocket = function (u: any, p: any) { if (shut.test(new URL(u, location.href).hostname)) throw Error(no.message); return new Socket(u, p); };
}
sample();
