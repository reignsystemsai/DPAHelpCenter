import { createHash } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, posix } from 'node:path';

const project = 'fklchtsxahepzfzgcqdp';
const branch = 'refs/heads/release/network-manager-live';
const approvedFunctions = new Set([
  'first-days',
  'home-track',
  'track-site-visit',
  'daisy-texts',
  'prephub-documents',
  'prephub-credit-workbook',
  'prephub-team',
  'mail-ingest',
  'leadleve-booking',
  'bdm',
  'form-finish',
  'event-call',
  'welcome-call',
  'prep-call',
  'inbound-call',
  'tax-help',
  'home-booking',
  'daisy-practice',
  'dpa-google-ads-report',
  'doug-live-booking', 'leve-phone-login',
  'dot-daisy-daily-audit',
  'worker-launcher',
  'daisy-chat',
  'helix-commands',
  'doug-business-alerts',
  'stall-watch',
  'google-contacts-relay',
  'doug-approval-worker',
  'prephub-call-guide',
  'prephub-credit-journey',
  'prephub-assignment',
  'manager-actions',
  'manager-mail',
  'manager-daisy',
  'manager-daisy-call-result',
  'manager-prephub-engagement',
  'manager-trash',
  'manychat-lead',
  'ingest-message',
  'make-draft',
  'prephub-application',
  'prephub-autopilot',
  'prephub-engagement',
  'prephub-entry',
  'prephub-intake',
  'prephub-live-registration',
  'prephub-live-sequence',
  'prephub-live-spot-sms',
  'prephub-self-audit',
  'prephub-sms',
  'prephub-workbook-auth',
  'webinar-public',
  'prephub-instagram-card-upload',
  'instagram-dm-backbone',
  'dot-qc-watch',
  'program-possibilities',
  'prephub-reader',
  'prephub-explain',
  'prephub-reminders',
]);
// The alerts endpoint authenticates every request with a scoped server-side key.
const newFunctionJwt = new Map([['prephub-team', false], ['prephub-reader', false], ['prephub-explain', false], ['prephub-reminders', false], ['manager-mail', true], ['program-possibilities', true], ['first-days', false], ['home-track', false], ['track-site-visit', false], ['daisy-texts', false], ['mail-ingest', false], ['manager-daisy-call-result', false], ['bdm', false], ['form-finish', false], ['event-call', false], ['welcome-call', false], ['prep-call', false], ['inbound-call', false], ['tax-help', false], ['home-booking', false], ['prephub-assignment', false], ['stall-watch', false], ['dot-qc-watch', false], ['prephub-credit-journey', false], ['instagram-dm-backbone', false], ['prephub-live-sequence', false], ['prephub-live-spot-sms', false], ['dot-daisy-daily-audit', false], ['doug-live-booking', false], ['leve-phone-login', false], ['dpa-google-ads-report', false], ['doug-business-alerts', false], ['google-contacts-relay', false], ['doug-approval-worker', false], ['ingest-message', false], ['make-draft', false], ['daisy-chat', true], ['helix-commands', true], ['worker-launcher', true], ['prephub-instagram-card-upload', false]]);
const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });
const sha = (value) => /^[a-f0-9]{40}$/.test(value ?? '') && !/^0+$/.test(value);

if (event.ref !== branch || !sha(event.before) || !sha(event.after) || event.forced) {
  throw new Error('Production deployment requires an ordinary push to the live release branch.');
}
if (git('rev-parse', 'HEAD').trim() !== event.after) {
  throw new Error('The workspace does not contain the exact release commit.');
}
git('merge-base', '--is-ancestor', event.before, event.after);
const changes = git('diff', '--name-status', '--no-renames', event.before, event.after)
  .split('\n').filter(Boolean).map((line) => line.split('\t'));
const changed = new Set(changes.map(([, file]) => file));

// Run #7 stopped before deploying #154. Its SQL is already recorded in production
// migration history, so recover only its function changes on this successor push.
const failedRelease = '1789a952d1e873d634616f52dda37596bc17a524';
if (event.before === failedRelease) {
  const missedFunctions = git('diff', '--name-only', failedRelease + '^1', failedRelease,
    '--', 'supabase/functions/').split('\n').filter(Boolean);
  for (const file of missedFunctions) changed.add(file);
}

const recoveryFile = 'scripts/prephub-release-recovery.json';
const recovery = changed.has(recoveryFile)
  ? JSON.parse(readFileSync(recoveryFile, 'utf8'))
  : { functions: [], migrations: [] };
if (!Array.isArray(recovery.functions) || !Array.isArray(recovery.migrations) ||
    recovery.functions.some((name) => !approvedFunctions.has(name)) ||
    recovery.migrations.some((file) => typeof file !== 'string' ||
      !/^supabase\/migrations\/\d{14}_[a-z0-9_]+\.sql$/.test(file))) {
  throw new Error('Invalid reviewed release recovery scope.');
}
const migrationChanges = new Map(changes.map(([status, file]) => [file, status]));
for (const file of recovery.migrations) {
  if (!migrationChanges.has(file)) migrationChanges.set(file, 'A');
}
const migrations = [];
for (const [file, status] of migrationChanges) {
  if (!file.startsWith('supabase/migrations/')) continue;
  const match = /^supabase\/migrations\/(\d{14})_([a-z0-9_]+)\.sql$/.exec(file);
  // Only explicit recovery entries may correct an unrecorded failed migration.
  // applyRelease still rejects an existing version or different recorded digest.
  const reviewedRecovery = status === 'M' && recovery.migrations.includes(file);
  if ((status !== 'A' && !reviewedRecovery) || !match) {
    throw new Error('Production accepts new named SQL migrations. Review historical edits separately: ' + file);
  }
  const [, version, stem] = match;
  const sql = readFileSync(file, 'utf8');
  const digest = createHash('sha256').update(sql).digest('hex').slice(0, 12);
  migrations.push({ file, version, stem, name: 'ci_' + version + '_' + digest, sql });
}
migrations.sort((a, b) => a.file.localeCompare(b.file));

function dependencies(file, seen = new Set()) {
  if (seen.has(file)) return seen;
  seen.add(file);
  if (!existsSync(file)) return seen;
  const source = readFileSync(file, 'utf8');
  const imports = /(?:\b(?:from|import)\s*|\bimport\s*\(\s*)['"]([.]{1,2}\/[^'"]+)['"]/g;
  for (const [, relative] of source.matchAll(imports)) {
    dependencies(posix.normalize(posix.join(dirname(file), relative)), seen);
  }
  return seen;
}

const functions = new Set(recovery.functions);
for (const file of changed) {
  const match = /^supabase\/functions\/([^/]+)\//.exec(file);
  if (match && match[1] !== '_shared') {
    if (!approvedFunctions.has(match[1])) {
      throw new Error('Production function needs explicit pipeline onboarding: ' + match[1]);
    }
    functions.add(match[1]);
  }
}
for (const name of approvedFunctions) {
  const files = dependencies('supabase/functions/' + name + '/index.ts');
  if ([...files].some((file) => changed.has(file))) functions.add(name);
}
if ([...changed].some((file) => file.startsWith('supabase/functions/_shared/')) && !functions.size) {
  throw new Error('No approved function owns the modified shared file. Review its consumers before deployment.');
}

console.log(JSON.stringify({
  migrations: migrations.map(({ file }) => file),
  functions: [...functions].sort(),
}, null, 2));

function productionRequest() {
  const token = process.env.SUPABASE_ACCESS_TOKEN;
  if (!token) throw new Error('Add SUPABASE_ACCESS_TOKEN to GitHub Actions secrets before deploying.');
  const api = 'https://api.supabase.com/v1/projects/' + project;
  return async (path, options = {}) => {
    const response = await fetch(api + path, {
      ...options,
      headers: { Authorization: 'Bearer ' + token, ...options.headers },
      signal: AbortSignal.timeout(60_000),
      redirect: 'error',
    });
    if (!response.ok) throw new Error('Supabase ' + path + ' returned ' + response.status);
    return response;
  };
}

async function applyRelease(request) {
  const monitored = functions.size > 0 || migrations.length > 0;
  if (monitored && process.env.GITHUB_RUN_ATTEMPT !== '1') {
    throw new Error('Review the original release before retrying. Submit a fresh reviewed recovery change.');
  }

  const [live, initialHistory] = await Promise.all([
    request('/functions').then((response) => response.json()),
    request('/database/migrations').then((response) => response.json()),
  ]);
  console.log('Verified production Supabase access for Edge Functions and migration history.');
  const previous = [];
  for (const name of functions) {
    const info = live.find((item) => item.slug === name && item.status === 'ACTIVE');
    if (!info && !live.some((item) => item.slug === name) && newFunctionJwt.has(name)) {
      previous.push({ slug: name, version: 0, verify_jwt: newFunctionJwt.get(name) });
    } else {
      if (!info || typeof info.verify_jwt !== 'boolean' || info.import_map ||
          (newFunctionJwt.has(name) && info.verify_jwt !== newFunctionJwt.get(name))) {
        throw new Error('Review the active function and authentication configuration for ' + name);
      }
      previous.push(info);
    }
  }

  if (migrations.length) {
    let history = initialHistory;
    for (const migration of migrations) {
      const prior = history.find((row) => row.name === migration.name);
      if (prior) {
        console.log('Migration already applied by CI: ' + migration.file);
        continue;
      }
      if (history.some((row) => row.version === migration.version || row.name === migration.stem ||
        row.name?.startsWith('ci_' + migration.version + '_'))) {
        throw new Error('Migration identity already exists with a different history entry. Review manually: ' + migration.file);
      }
      await request('/database/migrations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: migration.sql, name: migration.name }),
      });
      history = await request('/database/migrations').then((response) => response.json());
      if (!history.some((row) => row.name === migration.name)) {
        throw new Error('Supabase did not record the migration: ' + migration.file);
      }
      console.log('Applied and verified migration: ' + migration.file);
    }
  }
  for (const before of previous) {
    const name = before.slug;
    const entry = 'supabase/functions/' + name + '/index.ts';
    if (!existsSync(entry)) throw new Error('Function entrypoint is missing: ' + entry);
    const args = ['functions', 'deploy', name, '--remote=' + project, '--use-api', '--yes'];
    if (!before.verify_jwt) args.push('--no-verify-jwt');
    execFileSync('supabase', args, { stdio: 'inherit' });
    const after = await request('/functions/' + name).then((response) => response.json());
    if (after.status !== 'ACTIVE' || after.version <= before.version ||
      after.verify_jwt !== before.verify_jwt) {
      throw new Error('Live function version or authentication did not match expectations: ' + name);
    }
    console.log('Verified ' + name + ' v' + after.version);
  }
}

if (process.argv.includes('--apply')) await applyRelease(productionRequest());
