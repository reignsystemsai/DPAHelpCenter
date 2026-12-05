import assert from 'node:assert/strict';
import test from 'node:test';
import {
  captureRollbackTargets, nextCohortSlot, prepareCohortGate, readCohortReport, readFunctionSource,
} from '../scripts/prephub-release-cohort.mjs';

const slug = 'prephub-sms';
const entrypoint = 'supabase/functions/' + slug + '/index.ts';
const template = 'manager/dpa-readiness-templates.mjs';
const sourceRoot = '/tmp/edge-function/source/';
const timestamp = (time) => Date.parse('2026-12-04T' + time + ':00Z');
const deploymentCompleted = timestamp('23:22');

function report(time, result) {
  const slot = new Date(timestamp(time)).toISOString();
  return { slot_at: slot, created_at: slot, result };
}

function staging() {
  let live = {
    slug, status: 'ACTIVE', version: 20, updated_at: timestamp('22:10'),
    verify_jwt: false, import_map: false, entrypoint_path: sourceRoot + entrypoint,
    ezbr_sha256: 'staging-good',
  };
  let files = new Map([[entrypoint, 'known-good SMS code\n'], [template, 'known-good template\n']]);
  const writes = [];
  const bundleChecks = [];
  let suppliedReport;
  let readParameters;
  const json = (value) => Response.json(value);
  const request = async (path, options = {}) => {
    if (path === '/functions/' + slug) return json(live);
    if (path === '/database/query/read-only') {
      readParameters = JSON.parse(options.body).parameters;
      return json(suppliedReport ? [suppliedReport] : []);
    }
    if (path === '/functions/' + slug + '/body') {
      assert.equal(options.headers.Accept, 'multipart/form-data');
      const boundary = 'release-cohort-fixture';
      const parts = [...files].map(([name, content]) =>
        '--' + boundary + '\r\nContent-Disposition: form-data; name="file"; filename="source"\r\n' +
        'Supabase-Path: ' + sourceRoot + name + '\r\n\r\n' + content + '\r\n');
      return new Response(parts.join('') + '--' + boundary + '--\r\n', {
        headers: { 'Content-Type': 'multipart/form-data; boundary=' + boundary },
      });
    }
    const url = new URL(path, 'https://staging.invalid');
    assert.equal(url.pathname, '/functions/deploy');
    assert.equal(url.searchParams.get('slug'), slug);
    assert.equal(options.method, 'POST');
    const metadata = JSON.parse(options.body.get('metadata'));
    assert.equal(metadata.entrypoint_path, entrypoint);
    assert.equal(metadata.verify_jwt, false);
    const contents = await Promise.all(options.body.getAll('file').map(async (file) => [file.name, await file.text()]));
    if (url.searchParams.get('bundleOnly') === 'true') {
      bundleChecks.push(contents);
    } else {
      writes.push(contents);
      files = new Map(contents);
      live = { ...live, version: live.version + 1 };
    }
    return json({});
  };
  return {
    request, writes, bundleChecks,
    current: () => live,
    readParameters: () => readParameters,
    publish: (value) => { suppliedReport = value; },
    deploy() {
      live = { ...live, version: live.version + 1, updated_at: deploymentCompleted, ezbr_sha256: 'staging-candidate' };
      files = new Map([[entrypoint, 'candidate SMS code\n'], [template, 'candidate template\n']]);
      return live;
    },
  };
}

async function rehearse(migrations = []) {
  const stage = staging();
  const targets = migrations.length ? new Map() :
    await captureRollbackTargets(stage.request, [stage.current()], report('23:00', 'PASS'));
  const deployed = stage.deploy();
  const gate = prepareCohortGate({
    request: stage.request, revision: 'staging-candidate', deployments: [deployed],
    targets, migrations, completedAt: deploymentCompleted,
  });
  return { stage, gate };
}

test('selects the first slot whose entire intake window follows deployment', () => {
  assert.equal(nextCohortSlot(timestamp('23:22')), timestamp('23:30'));
  assert.equal(nextCohortSlot(timestamp('23:26')), Date.parse('2026-12-05T00:00:00Z'));
  assert.equal(nextCohortSlot(Date.parse('2026-12-05T01:05Z')), Date.parse('2026-12-05T13:00:00Z'));
});

test('staging failure restores exactly one known-good revision and leaves auth intact', async () => {
  const { stage, gate } = await rehearse();
  const expected = [[template, 'known-good template\n'], [entrypoint, 'known-good SMS code\n']];
  assert.deepEqual(stage.bundleChecks, [expected]);
  assert.equal(await gate.evaluate(report('23:00', 'FAIL')), 'ignored');
  assert.equal(await gate.evaluate(report('23:30', 'FAIL')), 'rolled-back');
  assert.equal(await gate.evaluate(report('23:30', 'FAIL')), 'ignored');
  assert.deepEqual(stage.writes, [expected]);
  assert.equal(stage.current().version, 22);
  assert.equal(stage.current().verify_jwt, false);
});

test('a passing first cohort, a premature report and unrelated failures do not restore', async () => {
  const { stage, gate } = await rehearse();
  assert.equal(await gate.evaluate({ ...report('23:30', 'FAIL'), created_at: '2026-12-04T23:29:00Z' }), 'ignored');
  assert.equal(await gate.evaluate(report('23:30', 'PASS')), 'passed');
  assert.equal(await gate.evaluate({ ...report('23:30', 'FAIL'), slot_at: '2026-12-05T00:00:00Z' }), 'ignored');
  assert.equal(stage.writes.length, 0);
});

test('a migration without a verified reversal flags manual review without a rollback', async () => {
  const { stage, gate } = await rehearse(['supabase/migrations/new.sql']);
  assert.equal(await gate.evaluate(report('23:30', 'FAIL')), 'manual-review');
  assert.equal(stage.writes.length, 0);
});

test('a newer live revision supersedes the candidate without a rollback', async () => {
  const { stage, gate } = await rehearse();
  stage.deploy();
  assert.equal(await gate.evaluate(report('23:30', 'FAIL')), 'manual-review');
  assert.equal(stage.writes.length, 0);
});

test('a prior cohort that began before the live revision cannot validate a rollback target', async () => {
  const stage = staging();
  stage.deploy();
  await assert.rejects(captureRollbackTargets(stage.request, [stage.current()], report('23:00', 'PASS')),
    /No passing cohort has validated/);
  assert.equal(stage.bundleChecks.length, 0);
});

test('the read-only query is bound to the designated slot', async () => {
  const stage = staging();
  const expected = report('23:30', 'PASS');
  stage.publish(expected);
  assert.deepEqual(await readCohortReport(stage.request, expected.slot_at), expected);
  assert.deepEqual(stage.readParameters(), [expected.slot_at]);
});

test('provider bundle metadata can declare an entrypoint relative to its own source root', async () => {
  const boundary = 'provider-source-fixture';
  const request = async () => new Response([
    '--' + boundary,
    'Content-Disposition: form-data; name="metadata"; filename="metadata.json"',
    'Content-Type: application/json',
    '',
    JSON.stringify({ deno2_entrypoint_path: 'index.ts' }),
    '--' + boundary,
    'Content-Disposition: form-data; name="index.ts"',
    '',
    'export {};',
    '--' + boundary + '--',
    '',
  ].join('\r\n'), { headers: { 'Content-Type': 'multipart/form-data; boundary=' + boundary } });
  const snapshot = await readFunctionSource(request, staging().current());
  assert.equal(snapshot.entrypoint, 'index.ts');
  assert.equal(Buffer.from(snapshot.files[0][1], 'base64').toString(), 'export {};');
});
