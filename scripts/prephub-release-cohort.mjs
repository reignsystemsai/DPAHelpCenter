import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

const minute = 60_000;
const halfHour = 30 * minute;
const easternTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'America/New_York',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

// Round submissions start five minutes before the report's nominal slot.
export function nextCohortSlot(after) {
  let slot = Math.ceil((after + 5 * minute) / halfHour) * halfHour;
  while (easternTime.format(slot) < '08:00' || easternTime.format(slot) > '20:00') {
    slot += halfHour;
  }
  return slot;
}

const reportQuery = `
  select slot_at, created_at, metrics #>> '{test_round,result}' as result
  from public.prephub_half_hour_reports
  where slot_at <= now() and created_at >= slot_at
    and metrics #>> '{test_round,result}' in ('PASS', 'FAIL')
    and ($1::timestamptz is null or slot_at = $1::timestamptz)
  order by slot_at desc limit 1
`;

export async function readCohortReport(request, slot = null) {
  const response = await request('/database/query/read-only', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: reportQuery, parameters: [slot] }),
  });
  const rows = await response.json();
  if (!Array.isArray(rows)) throw new Error('Unexpected cohort report response.');
  return rows[0];
}

// The management endpoint can identify files with a Supabase-Path MIME header.
// Decode the MIME parts without writing provider-controlled paths to disk.
const decodeBundle = String.raw`
import base64, json, sys
from email import policy
from email.parser import BytesParser

message = BytesParser(policy=policy.default).parsebytes(
    b"Content-Type: " + sys.argv[1].encode("ascii") + b"\r\n\r\n" + sys.stdin.buffer.read()
)
if not message.is_multipart():
    raise ValueError("Expected a multipart function bundle")
parts = []
for part in message.iter_parts():
    body = part.get_payload(decode=True)
    field = part.get_param("name", header="Content-Disposition")
    path = part.get("Supabase-Path") or part.get_filename()
    if field == "metadata":
        parts.append({"metadata": json.loads(body)})
    elif path or (field and field != "file"):
        parts.append({"path": path or field, "data": base64.b64encode(body).decode("ascii")})
print(json.dumps(parts))
`;

function sourcePath(path, roots) {
  const normalized = path.startsWith('file://') ? new URL(path).pathname : path;
  const root = roots.find((prefix) => prefix && normalized.startsWith(prefix));
  const relative = root ? normalized.slice(root.length) : normalized;
  if (!/^[a-z0-9_@.-]+(?:\/[a-z0-9_@.-]+)*$/i.test(relative) ||
      relative.split('/').some((part) => part === '.' || part === '..')) {
    throw new Error('Unsupported path in the remote function bundle.');
  }
  return relative;
}

export async function readFunctionSource(request, live) {
  const expected = 'supabase/functions/' + live.slug + '/index.ts';
  const liveEntrypoint = live.entrypoint_path?.replace(/^file:\/\//, '');
  if (!liveEntrypoint?.endsWith('index.ts')) {
    throw new Error('Unverified entrypoint for ' + live.slug);
  }
  const response = await request('/functions/' + live.slug + '/body', {
    headers: { Accept: 'multipart/form-data' },
  });
  const contentType = response.headers.get('content-type') ?? '';
  if (!/^multipart\//i.test(contentType) || /[\r\n]/.test(contentType)) {
    throw new Error('Unexpected function bundle format for ' + live.slug);
  }
  const parts = JSON.parse(execFileSync('python3', ['-c', decodeBundle, contentType], {
    input: Buffer.from(await response.arrayBuffer()),
    maxBuffer: 16 * 1024 * 1024,
  }));
  const metadata = parts.find((part) => part.metadata)?.metadata;
  if (metadata?.import_map_path || metadata?.static_patterns?.length) {
    throw new Error('Review the custom bundle configuration for ' + live.slug);
  }
  const bundleEntrypoint = (metadata?.deno2_entrypoint_path || metadata?.entrypoint_path || liveEntrypoint)
    .replace(/^file:\/\//, '');
  const roots = [bundleEntrypoint, liveEntrypoint]
    .map((path) => path.match(/^\/tmp\/user_fn_[a-z0-9_-]+\/source\//i)?.[0] ??
      (path.endsWith('/' + expected) ? path.slice(0, -expected.length) : ''));
  const files = parts.filter((part) => part.path).map(({ path, data }) => [sourcePath(path, roots), data]);
  files.sort(([left], [right]) => left.localeCompare(right));
  const declared = sourcePath(bundleEntrypoint, roots);
  const entrypoint = [declared, expected].find((entry) => files.some(([path, data]) => path === entry && data));
  if (!entrypoint || !entrypoint.endsWith('index.ts') || new Set(files.map(([path]) => path)).size !== files.length) {
    throw new Error('Could not match the snapshot entrypoint for ' + live.slug +
      ' (declared ' + declared + ', files: ' + files.map(([path]) => path).join(', ') + ')');
  }
  const digest = createHash('sha256').update(JSON.stringify([entrypoint, files])).digest('hex');
  return { entrypoint, files, digest };
}

function sameLiveRevision(left, right) {
  return left.slug === right.slug && left.status === 'ACTIVE' && left.version === right.version &&
    left.updated_at === right.updated_at && left.ezbr_sha256 === right.ezbr_sha256 &&
    left.verify_jwt === right.verify_jwt && !left.import_map;
}

async function getFunction(request, name) {
  const response = await request('/functions/' + name);
  return response.json();
}

async function deploySnapshot(request, live, source, bundleOnly = false) {
  const data = new FormData();
  data.set('metadata', JSON.stringify({
    name: live.slug,
    entrypoint_path: source.entrypoint,
    verify_jwt: live.verify_jwt,
    import_map_path: '',
    static_patterns: [],
  }));
  for (const [path, contents] of source.files) {
    data.append('file', new Blob([Buffer.from(contents, 'base64')]), path);
  }
  const query = new URLSearchParams({ slug: live.slug, ...(bundleOnly ? { bundleOnly: 'true' } : {}) });
  await request('/functions/deploy?' + query, { method: 'POST', body: data });
}

export async function captureRollbackTargets(request, functions, report) {
  if (report?.result !== 'PASS' || !Number.isFinite(Date.parse(report.slot_at))) {
    throw new Error('A trusted passing cohort is required to identify a known-good release.');
  }
  const targets = new Map();
  for (const live of functions) {
    if (!Number.isFinite(live.updated_at) || Date.parse(report.slot_at) - 5 * minute < live.updated_at) {
      throw new Error('No passing cohort has validated the live revision of ' + live.slug);
    }
    const source = await readFunctionSource(request, live);
    await deploySnapshot(request, live, source, true);
    if (!sameLiveRevision(await getFunction(request, live.slug), live)) {
      throw new Error('Live revision changed while validating the snapshot for ' + live.slug);
    }
    targets.set(live.slug, { live, source });
    console.log('Recorded known-good ' + live.slug + ' v' + live.version + ' source ' + source.digest);
  }
  return targets;
}

export function prepareCohortGate({ request, revision, deployments, targets, migrations, completedAt }) {
  const slot = nextCohortSlot(completedAt);
  const slotIso = new Date(slot).toISOString();
  let finished = false;

  // One decision per push attempt. GitHub serializes production pushes and
  // the deploy runner rejects workflow reruns that could repeat a rollback.
  return {
    slot,
    async evaluate(report) {
      if (finished || Date.parse(report?.slot_at) !== slot ||
          !(Date.parse(report.created_at) >= slot) || !['PASS', 'FAIL'].includes(report.result)) {
        return 'ignored';
      }
      finished = true;
      console.log('Cohort ' + slotIso + ' for ' + revision + ': ' + report.result);
      if (report.result === 'PASS') return 'passed';
      if (migrations.length) {
        console.error('Manual review required. No verified reversal is recorded for: ' + migrations.join(', '));
        return 'manual-review';
      }
      for (const deployed of deployments) {
        if (!targets.has(deployed.slug) ||
            !sameLiveRevision(await getFunction(request, deployed.slug), deployed)) {
          console.error('Manual review required. Live revision or rollback target differs for ' + deployed.slug);
          return 'manual-review';
        }
      }
      for (const deployed of deployments) {
        const { live, source } = targets.get(deployed.slug);
        if (!sameLiveRevision(await getFunction(request, live.slug), deployed)) {
          throw new Error('Live revision changed during rollback of ' + live.slug + '. Review deployment state.');
        }
        await deploySnapshot(request, live, source);
        const restored = await getFunction(request, live.slug);
        if (restored.status !== 'ACTIVE' || restored.version <= deployed.version ||
            restored.verify_jwt !== live.verify_jwt || restored.import_map ||
            (await readFunctionSource(request, restored)).digest !== source.digest) {
          throw new Error('Could not verify restored source or authentication for ' + live.slug);
        }
        console.log('Restored ' + live.slug + ' source from v' + live.version + ' as v' + restored.version);
      }
      return 'rolled-back';
    },
  };
}

export async function waitForCohort(request, gate) {
  const until = gate.slot + 10 * minute;
  const slot = new Date(gate.slot).toISOString();
  console.log('Waiting for trusted cohort report at ' + slot);
  while (Date.now() < until) {
    if (Date.now() >= gate.slot) {
      const result = await gate.evaluate(await readCohortReport(request, slot));
      if (result !== 'ignored') return result;
    }
    await sleep(Math.min(minute, until - Date.now()));
  }
  throw new Error('No trusted result for the designated cohort slot ' + slot + '. Review deployment state.');
}
