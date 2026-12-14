import assert from 'node:assert/strict';
import test from 'node:test';
import { codeJobCheck, inspectCodePull } from './cody-code.mjs';

const repo = 'reignsystemsai/DPAHelpCenter';
const ticket = '12345678-0000-4000-8000-000000000000';
const branch = 'cody/12345678-build';
const head = 'a'.repeat(40);
const base = 'b'.repeat(40);
const claim = {
  request: 'CODE: REPO: ' + repo + ' Add a fixture',
  ticket_id: ticket,
  artifact: 'Pull request: https://github.com/' + repo + '/pull/1\nBranch: ' + branch + '\nHead: ' + head,
};
const pr = { number: 1, state: 'open', draft: false, changed_files: 1, head: { ref: branch, sha: head, repo: { full_name: repo } },
  base: { ref: 'main', sha: base, repo: { full_name: repo } } };
const response = body => ({ ok: true, json: async () => body });

test('code builds require a successful test command to be marked complete', () => {
  const passed = { code: 0, hadTests: true };
  assert.equal(codeJobCheck(passed, passed), '');
  assert.match(codeJobCheck(passed, { code: 1, hadTests: true }), /tests failed/);
  assert.match(codeJobCheck(passed, { code: 0, hadTests: false }), /removed/);
  assert.match(codeJobCheck({}, { code: 0, hadTests: false }), /independently verified/);
});

test('audit reads the actual exact-SHA PR patches', async () => {
  const pull = await inspectCodePull(claim, { fetcher: async url => response(url.includes('/files?')
    ? [{ filename: 'fixture.md', patch: '+fixture', status: 'added' }]
    : pr) });
  assert.equal(pull.head, head);
  assert.equal(pull.base, base);
  assert.equal(pull.files[0].patch, '+fixture');
});

test('audit rejects other repositories, mutable revisions and incomplete GitHub evidence', async () => {
  await assert.rejects(inspectCodePull({ ...claim, artifact: claim.artifact.replace(repo, 'untrusted/repo') }, {
    fetcher: async () => assert.fail('Do not query an untrusted repository'),
  }), /outside/);
  await assert.rejects(inspectCodePull(claim, { fetcher: async () => response({ ...pr, draft: true }) }), /unavailable/);
  await assert.rejects(inspectCodePull(claim, { fetcher: async url => response(url.includes('/files?') ? [{}] : pr) }), /complete/);
  let reads = 0;
  await assert.rejects(inspectCodePull(claim, { fetcher: async url => response(url.includes('/files?')
    ? [{ filename: 'fixture.md', patch: '+fixture' }]
    : reads++ === 0 ? pr : { ...pr, head: { ...pr.head, sha: 'c'.repeat(40) } }) }), /changed/);
});
