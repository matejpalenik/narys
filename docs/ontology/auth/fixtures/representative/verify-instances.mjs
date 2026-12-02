import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const representative = fileURLToPath(new URL('.', import.meta.url));
const root = fileURLToPath(new URL('../../../../../', import.meta.url));
const { sources } = JSON.parse(readFileSync(join(representative, 'source-evidence.json'), 'utf8'));
const manifest = JSON.parse(readFileSync(join(representative, '../../validation.json'), 'utf8'));
const narys = sources.narys;
const betterAuth = sources['better-auth'];
const packageRoot = join(root, 'apps/narys/node_modules/better-auth');
const authoredRoot = join(representative, 'source');
const ontologyFile = join(representative, '../../ontology.ttl');
const property = Object.fromEntries(
  readFileSync(ontologyFile, 'utf8')
    .split('\n\n')
    .flatMap((statement) => {
      const iri = statement.match(/^<([^>]+)> a owl:(?:ObjectProperty|DatatypeProperty) ;/m);
      const label = statement.match(/rdfs:label "([^"]+)"@en/);
      return iri && label ? [[label[1], `<${iri[1]}>`]] : [];
    }),
);

function hash(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function gitBlob(file) {
  return execFileSync('git', ['show', `${narys.revision}:${file}`], { cwd: root });
}

assert.equal(JSON.parse(readFileSync(join(packageRoot, 'package.json'), 'utf8')).version, betterAuth.version);
const installedPin = gitBlob('pnpm-lock.yaml')
  .toString()
  .match(/^  better-auth@1\.7\.29:\n    resolution: \{integrity: ([^}]+)\}/m)?.[1];
assert.equal(installedPin, betterAuth.revision);

const evidence = new Map();
for (const source of Object.values(sources)) {
  const files = new Map();
  for (const [file, digest] of Object.entries(source.files)) {
    let bytes;
    if (source.kind === 'git') {
      bytes = gitBlob(file);
    } else {
      bytes = readFileSync(join(source.kind === 'authored' ? authoredRoot : packageRoot, file));
    }
    assert.equal(hash(bytes), digest, file);
    if (source.kind === 'authored') assert.equal(`sha256:${digest}`, source.revision);
    files.set(file, bytes.toString().match(/[^\n]*\n|[^\n]+$/g) ?? []);
  }
  for (const [id, span] of Object.entries(source.spans)) {
    const lines = files.get(span.file);
    assert.ok(lines && 1 <= span.start && span.start <= span.end && span.end <= lines.length, id);
    const text = lines.slice(span.start - 1, span.end).join('');
    assert.equal(hash(text), span.sha256, id);
    for (const marker of span.contains) assert.ok(text.includes(marker), `${id} omits ${marker}`);
    const iri = source.namespace + id;
    assert.ok(!evidence.has(iri), iri);
    evidence.set(iri, [source.repository, source.revision, span.file, span.start, span.end]);
  }
}

const directory = mkdtempSync(join(tmpdir(), 'narys-auth-instance-check-'));
try {
  function select(graph, text) {
    const query = join(directory, 'query.rq');
    writeFileSync(query, text);
    const output = execFileSync(
      'sparql',
      ['--data', graph, '--query', query, '--results=JSON'],
      { encoding: 'utf8' },
    );
    return JSON.parse(output).results.bindings;
  }

  const coverage = {};
  const allObserved = new Set();
  const representativeGraphs = manifest.fixtures.filter((fixture) =>
    fixture.data.startsWith('fixtures/representative/'),
  );
  assert.equal(representativeGraphs.length, 4);
  for (const fixture of representativeGraphs) {
    const graph = join(representative, '../..', fixture.data);
    const rows = select(graph, `
      SELECT ?span ?repo ?revision ?path ?first ?last WHERE {
        ?span ${property['is at source revision']} ?source ;
          ${property['has source path']} ?path ;
          ${property['has start line']} ?first ;
          ${property['has end line']} ?last .
        ?source ${property['has repository identifier']} ?repo ;
          ${property['has revision identifier']} ?revision .
      }
    `);
    assert.ok(rows.length, fixture.id);
    for (const row of rows) {
      assert.deepEqual(
        [row.repo.value, row.revision.value, row.path.value, Number(row.first.value), Number(row.last.value)],
        evidence.get(row.span.value),
        row.span.value,
      );
      allObserved.add(row.span.value);
    }
    coverage[fixture.id] = rows.length;
  }
  assert.deepEqual(allObserved, new Set(evidence.keys()));

  // Replay the pinned authorization class with fake collaborators and no network.
  const gatePath = 'apps/narys/src/feature/architecture/application/workspace-access.ts';
  const appRequire = createRequire(join(root, 'apps/narys/package.json'));
  const typescript = appRequire('typescript');
  const { outputText: gateJs, diagnostics } = typescript.transpileModule(gitBlob(gatePath).toString(), {
    fileName: gatePath,
    compilerOptions: { module: typescript.ModuleKind.ESNext, target: typescript.ScriptTarget.ESNext },
    reportDiagnostics: true,
  });
  assert.deepEqual(diagnostics, []);
  const { WorkspaceAccess } = await import(`data:text/javascript;base64,${Buffer.from(gateJs).toString('base64')}`);
  const now = 100_000;
  const selectedWorkspace = 'workspace';
  const selectedRepository = 'example/selected';
  const scenarioInputs = {
    viewerRead: { role: 'viewer', permission: 'read' },
    viewerConfigure: { role: 'viewer', permission: 'configure' },
    maintainerRead: { role: 'maintainer', permission: 'read' },
    maintainerConfigure: { role: 'maintainer', permission: 'configure' },
    bootstrapConfigure: { permission: 'configure', bootstrap: true, workspaceExists: false },
    unavailableVerification: { role: 'maintainer', cacheAge: 60_000, verify: 'unavailable' },
    wrongWorkspace: { role: 'maintainer', roleWorkspace: 'other-workspace' },
    wrongRepositoryCache: { role: 'maintainer', cacheRepository: 'example/other', verify: 'denied' },
    sessionExpired: { role: 'viewer', expired: true },
  };
  const rows = select(join(representative, 'narys-complete.ttl'), `
    SELECT ?gate ?outcome ?reason WHERE {
      ?gate ${property['has authorization outcome']} ?outcome .
      OPTIONAL { ?gate ${property['has authorization reason']} ?reason }
    }
  `);
  const decisions = new Map(rows.map(({ gate, outcome, reason }) => [
    gate.value.slice(narys.namespace.length), { outcome: outcome.value, reason: reason?.value },
  ]));
  assert.deepEqual(new Set(decisions.keys()), new Set(Object.keys(scenarioInputs)));
  const replay = {};
  for (const [id, scenario] of Object.entries(scenarioInputs)) {
    const calls = [];
    const authorizer = new WorkspaceAccess({
      now: () => now,
      bootstrapGitHubIds: new Set(scenario.bootstrap ? ['example-account'] : []),
      store: {
        activeSession: (id) => id === 'test-session'
          ? { userId: 'test-user', expiresAt: scenario.expired ? now : now + 30_000 }
          : undefined,
        localRole: ({ workspaceId, userId }) =>
          userId === 'test-user' && workspaceId === (scenario.roleWorkspace ?? selectedWorkspace)
            ? scenario.role : undefined,
        workspaceExists: () => scenario.workspaceExists ?? true,
        githubAccountId: () => 'example-account',
        accessToken: () => 'fixture-only',
        lastVerifiedAt: ({ sessionId, repositoryId }) =>
          sessionId === 'test-session' && repositoryId === (scenario.cacheRepository ?? selectedRepository)
            ? now - (scenario.cacheAge ?? 59_999) : undefined,
        rememberVerification: () => {},
      },
      github: {
        verify: ({ repositoryId }) => {
          calls.push(repositoryId);
          return scenario.verify ?? 'allowed';
        },
      },
    });
    const result = await authorizer.authorize({
      sessionId: 'test-session',
      workspaceId: selectedWorkspace,
      repositoryId: selectedRepository,
      permission: scenario.permission ?? 'read',
      signal: new AbortController().signal,
    });
    const observed = result.kind === 'allow'
      ? { outcome: 'allow', reason: undefined }
      : { outcome: 'deny', reason: result.reason };
    assert.deepEqual(observed, decisions.get(id), id);
    assert.deepEqual(calls, scenario.verify ? [selectedRepository] : [], id);
    if (scenario.bootstrap) {
      assert.equal(result.kind, 'allow');
      assert.equal(result.grant.bootstrapMaintainer, true);
      assert.equal(result.grant.role, 'maintainer');
    }
    replay[id] = { ...observed, repositoryChecks: calls.length };
  }
  process.stdout.write(JSON.stringify({
    sourceRevision: narys.revision,
    checkedSourceRanges: evidence.size,
    fixtureRangeCoverage: coverage,
    authorizationReplay: replay,
    limitations: ['Better Auth sources were inspected in the installed, lockfile-pinned package. The replay uses the pinned authorization class and fake collaborators.'],
  }, null, 2) + '\n');
} finally {
  rmSync(directory, { recursive: true, force: true });
}
