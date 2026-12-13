import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const callbackKey = 'a'.repeat(64);
const sweepKey = 'local-dot-sweep';
const digest = value => createHash('sha256').update(value).digest('hex');
const contact = '900000001';
const origin = 'https://dot-tests.invalid';
const RealDate = Date;
const json = (body, status = 200) => Response.json(body, { status });

export async function loadRoute(source) {
  let route;
  globalThis.Deno = {
    serve: handler => { route = handler; },
    readTextFile: (path) => readFile(path, 'utf8'),
    env: { get: key => ({
      DOT_CALLBACK_SHA256: digest(callbackKey), DOT_SWEEP_SHA256: digest(sweepKey),
      SUPABASE_URL: origin, SUPABASE_SERVICE_ROLE_KEY: 'local', MANYCHAT_API_KEY: 'local',
      OPENAI_API_KEY: 'local',
    })[key] },
  };
  await import(pathToFileURL(resolve(source, 'serve.ts')));
  assert.equal(typeof route, 'function');
  return route;
}

export function simulator(route) {
  let now = RealDate.parse('2026-12-12T18:00:00Z');
  let draft = {};
  let initialized = false;
  let thread = {
    contact_id: contact, revision: 0, history: [], fields: {}, handoff: false,
    last_inbound_at: null, last_dm_at: null,
  };
  const timestamp = () => new RealDate(now).toISOString();
  const record = { replies: [], writes: [], lookups: [], alerts: [], model: [], unexpected: [] };
  const nativeTimeout = globalThis.setTimeout;
  const nativeFetch = globalThis.fetch;
  globalThis.Date = class extends RealDate {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  };
  globalThis.setTimeout = (callback, delay, ...args) => nativeTimeout(callback, delay === 850 ? 10 : delay, ...args);

  globalThis.fetch = async (input, options = {}) => {
    const url = new URL(input);
    const { pathname, searchParams } = url;
    const args = options.body ? JSON.parse(options.body) : {};
    if (url.origin === origin && pathname.startsWith('/rest/v1/rpc/')) {
      assert.equal(args.p_contact, contact);
      const rpc = pathname.split('/').at(-1);
      if (['dot_link_email_owner_pilot', 'dot_lookup_linked_pilot_prephub', 'dot_lookup_verified_prephub_v119'].includes(rpc)) {
        record.lookups.push({ rpc, args });
        return draft.lookup === 'down' ? json({}, 503) : json(draft.lookup ?? null);
      }
    }
    if (url.origin === origin && pathname === '/rest/v1/prephub_dot_ig_agent_thread') {
      if (options.method === 'POST') {
        assert.equal(args.contact_id, contact);
        initialized = true;
        return new Response(null, { status: 204 });
      }
      if (!initialized) return json([]);
      if (searchParams.has('revision') && searchParams.get('revision') !== 'eq.' + thread.revision) return json([]);
      if (searchParams.has('contact_id') && searchParams.get('contact_id') !== 'eq.' + contact) return json([]);
      if (searchParams.get('handoff') === 'is.false' && thread.handoff) return json([]);
      if (searchParams.get('last_inbound_at') === 'not.is.null' && !thread.last_inbound_at) return json([]);
      if (options.method === 'PATCH') {
        thread = { ...thread, ...args };
        record.writes.push(structuredClone(thread.fields));
      }
      return json([thread]);
    }
    if (url.origin === origin && pathname === '/rest/v1/prephub_autopilot_snapshot') return json([]);
    if (url.origin === origin && pathname === '/rest/v1/doug_business_alerts') {
      record.alerts.push(args);
      return json({}, 201);
    }
    if (url.origin === 'https://api.manychat.com' && pathname === '/fb/sending/sendContent') {
      assert.equal(args.subscriber_id, Number(contact));
      const age = now - RealDate.parse(thread.last_inbound_at);
      assert.ok(age >= 0 && age < 86_400_000, 'Attempted delivery outside the Instagram messaging window');
      if (draft.deliveryFailure) return json({ status: 'error' }, 422);
      record.replies.push({ at: timestamp(), ...args.data });
      return json({ status: 'success' });
    }
    if (url.origin === 'https://api.openai.com' && pathname === '/v1/responses') {
      assert.match(args.instructions, /^# DOT SKILL SHEET v1\.20 \(FINAL\)/);
      const context = JSON.parse(args.input);
      record.model.push({ model: args.model, context });
      const request = context.rejection ? draft.backup : draft.primaryDown ? undefined : draft.primary;
      const proposal = typeof request === 'function' ? request(context) : request;
      return proposal === undefined ? json({}, 503) : json({ status: 'completed', output: [
        { content: [{ type: 'output_text', text: JSON.stringify(proposal) }] },
      ] });
    }
    record.unexpected.push(url.origin + pathname);
    throw new Error('Outbound request denied by simulator: ' + url.origin + pathname);
  };

  return {
    record,
    get thread() { return structuredClone(thread); },
    advance(ms) { now += ms; },
    configure(options) { draft = options; },
    seed(values) {
      initialized = true;
      thread = { ...thread, ...structuredClone(values) };
    },
    async send(text, options = {}) {
      const before = record.replies.length;
      const body = { contact_id: contact, message_text: text, first_name: options.name ?? 'Juelz' };
      if (options.id) body.event_id = options.id;
      if (options.at) body.inbound_at = options.at;
      const response = await route(new Request(origin + '/functions/v1/dot-v3', { method: 'POST',
        headers: { 'content-type': 'application/json', 'x-ig-dm-secret': callbackKey }, body: JSON.stringify(body) }));
      assert.equal(response.status, 200);
      const reply = await response.json();
      assert.equal(reply.version, 'v2');
      assert.equal(reply.content.type, 'instagram');
      assert.deepEqual(reply.content.messages, [], 'dot-v3 delivers through sendContent, not in the callback body');
      return record.replies.slice(before).flatMap(item => item.content.messages);
    },
    async sweep() {
      const before = record.replies.length;
      const response = await route(new Request(origin + '/functions/v1/dot-v3/sweep', { method: 'POST',
        headers: { 'content-type': 'application/json', 'x-worker-secret': sweepKey }, body: '{"mode":"sweep"}' }));
      assert.equal(response.status, 200);
      return record.replies.slice(before).flatMap(item => item.content.messages);
    },
    close() {
      globalThis.fetch = nativeFetch;
      globalThis.Date = RealDate;
      globalThis.setTimeout = nativeTimeout;
      assert.deepEqual(record.unexpected, []);
    },
  };
}
