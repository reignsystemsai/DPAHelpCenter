import { createHash } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, posix } from 'node:path';

const project = 'fklchtsxahepzfzgcqdp';
const branch = 'refs/heads/release/network-manager-live';
const approvedFunctions = new Set([
  'daisy-practice',
  'dot-event-worker',
  'ig-dm-brain',
  'prephub-call-guide',
  'manager-actions',
  'manychat-lead',
  'prephub-application',
  'prephub-autopilot',
  'prephub-engagement',
  'prephub-entry',
  'prephub-intake',
  'prephub-live-registration',
  'prephub-self-audit',
  'prephub-sms',
  'prephub-workbook-auth',
  'webinar-public',
]);
const dotGatewayJwt = false; // These endpoints authenticate the callback or worker in the handler.
const dotEntrypoint = 'supabase/functions/ig-dm-brain/agent-entry.ts';
const dotConfig = 'supabase/config.toml';
const dotPlaybook = 'supabase/functions/ig-dm-brain/agent-playbook.md';
const dotHistoricalMigrations = new Map([
  ['20261212044119', ['20261212045030', 'c038ed8bb596d5f624df781cfabec75d316989665c6391eb3f140ddb6e41b77f']],
  ['20261212051800', ['20261212060642', '50e94142564600a8fb5d6b2846f32bad79d3489fc30c7a574d21c77e1c43e7a8']],
  ['20261212061916', ['20261212062127', '1e88c40510157c098f09b64aed18d00792752538262f8f69001291e4c32a909a']],
  ['20261212064400', ['20261212070200', '8892f031fa240403c1c7e5033dc3e8ba4b532b0dfa4cd6f9c790e23741ba847e']],
  ['20261212065000', ['20261212072512', '8bbe78ae213f0a3edfc7491b096fff4007231b802cbd7ac09b85ae68eb014920']],
]);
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
  if (status !== 'A' || !match) {
    throw new Error('Production accepts new named SQL migrations. Review historical edits separately: ' + file);
  }
  const [, version, stem] = match;
  const sql = readFileSync(file, 'utf8');
  const digest = createHash('sha256').update(sql).digest('hex');
  migrations.push({ file, version, stem, name: 'ci_' + version + '_' + digest.slice(0, 12), digest, sql });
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
  const files = dependencies(name === 'ig-dm-brain' ? dotEntrypoint : 'supabase/functions/' + name + '/index.ts');
  if ([...files].some((file) => changed.has(file))) functions.add(name);
}
if (changed.has(dotConfig)) {
  functions.add('ig-dm-brain');
  functions.add('dot-event-worker');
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
    const isDot = name === 'ig-dm-brain' || name === 'dot-event-worker';
    if (!info && name === 'dot-event-worker' && !live.some((item) => item.slug === name)) {
      previous.push({ slug: name, version: 0, verify_jwt: dotGatewayJwt });
      continue;
    }
    if (!info || typeof info.verify_jwt !== 'boolean' || info.import_map) {
      throw new Error('Review the active function and authentication configuration for ' + name);
    }
    if (isDot && info.verify_jwt !== dotGatewayJwt) {
      throw new Error('Existing Dot gateway authentication differs from its reviewed configuration: ' + name);
    }
    previous.push(info);
  }

  if (functions.has('ig-dm-brain') || functions.has('dot-event-worker')) {
    const secrets = await request('/secrets').then((response) => response.json());
    const required = [
      'DOT_IG_CALLBACK_SHA256', 'DOT_IG_ATTRIBUTION_SECRET', 'OPENAI_API_KEY',
      'DOT_IG_WORKER_SECRET', 'DOT_IG_MANYCHAT_APP_KEY', 'DOT_IG_MANYCHAT_TRIGGER',
    ];
    const missing = required.filter((name) => !secrets.some((secret) => secret.name === name));
    if (missing.length) throw new Error('Configure protected Dot pilot inputs: ' + missing.join(', '));
    const preflight = await request('/database/query', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query: "select count(distinct name)::int as configured from vault.secrets where name in ('dot_ig_worker_url', 'dot_ig_worker_secret')",
        read_only: true,
      }),
    }).then((response) => response.json());
    if (preflight[0]?.configured !== 2) throw new Error('Configure Dot worker URL and authentication in Supabase Vault.');
  }

  if (migrations.length) {
    let history = initialHistory;
    for (const migration of migrations) {
      const prior = history.find((row) => row.name === migration.name);
      if (prior) {
        console.log('Migration already applied by CI: ' + migration.file);
        continue;
      }
      const historical = dotHistoricalMigrations.get(migration.version);
      if (historical && history.some((row) => row.name === migration.stem)) {
        const [version, digest] = historical;
        if (digest !== migration.digest || !history.some((row) => row.version === version && row.name === migration.stem)) {
          throw new Error('Historical Dot migration does not match the reviewed production entry: ' + migration.file);
        }
        console.log('Verified previously applied Dot migration: ' + migration.file);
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
    const entry = name === 'ig-dm-brain' ? dotEntrypoint : 'supabase/functions/' + name + '/index.ts';
    if (!existsSync(entry)) throw new Error('Function entrypoint is missing: ' + entry);
    if (name === 'ig-dm-brain' && (!existsSync(dotConfig) || !existsSync(dotPlaybook))) {
      throw new Error('Dot deploy configuration or playbook is missing.');
    }
    const args = ['functions', 'deploy', name, '--project-ref', project, '--use-api', '--yes'];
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
