// Local verification tool. Run from @narys/app with tsx as described in architecture-overview.md.
// Supply a trusted local object store. No checkout, network, hosted inference or publication.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { SirSnapshot } from '@narys/semantic-model/domain/sir-snapshot';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { RepositoryInventory } from '@narys/shared/architecture/application/pinned-repository-source';
import { GitTreePath } from '@narys/shared/architecture/domain/git-tree-path';
import { CanonicalExtractionComponents } from '../worker/src/feature/architecture/infrastructure/analysis/canonical-extraction-components.ts';
import { TypeScriptSirAnalysis } from '../worker/src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis.ts';

const [repository, revision, gitDir, output] = process.argv.slice(2);
assert.match(repository, /^[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+$/);
assert.match(revision, /^[a-f0-9]{40}$/);
assert(
  isAbsolute(gitDir) && isAbsolute(output),
  'Supply absolute paths for the Git store and a new export.',
);
const jena = process.env.NARYS_JENA_BIN;
assert(jena, 'Set NARYS_JENA_BIN for ontology admission.');
const signal = AbortSignal.timeout(300000);
function git(...args) {
  return execFileSync('git', ['--no-replace-objects', '--git-dir', gitDir, ...args], {
    signal,
    env: {
      PATH: process.env.PATH,
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_NO_LAZY_FETCH: '1',
      GIT_TERMINAL_PROMPT: '0',
    },
    maxBuffer: 64 * 1024 * 1024,
  });
}
assert.equal(git('cat-file', '-t', revision).toString().trim(), 'commit');
// Use a stable replay timestamp so the same revision and toolchain reproduce the same pin.
const startedAt = new Date(
  git('show', '-s', '--format=%cI', revision).toString().trim(),
).toISOString();
const tree = git('ls-tree', '-r', '-t', '--full-tree', '-z', revision);
const entries = [];
for (let start = 0; start < tree.length;) {
  const end = tree.indexOf(0, start);
  const tab = tree.indexOf(9, start);
  assert(tab > start && end > tab);
  const [mode, , objectId] = tree.subarray(start, tab).toString('ascii').split(' ');
  entries.push({ path: GitTreePath.fromBytes(tree.subarray(tab + 1, end)), mode, objectId });
  start = end + 1;
}
RepositoryInventory.verify(entries);
const inventory = CanonicalIdentity.sha256(CanonicalIdentity.serialize(entries));
const byPath = new Map(entries.map((entry) => [entry.path, entry]));
const [owner, name] = repository.split('/');
const run = {
  workspaceId: 'local-overview',
  runId: 'local-overview-' + revision,
  source: {
    branch: 'historical-replay',
    commit: revision,
    sourceCodeRepository: { id: repository, owner, name, url: 'https://github.com/' + repository },
  },
};
const components = await CanonicalExtractionComponents.load(resolve('../..'));
const source = {
  inventory: async () => inventory,
  readInventory: async () => entries,
  readFile: async ({ path, signal }) => {
    signal.throwIfAborted();
    const item = byPath.get(path.kind === 'text' ? GitTreePath.fromText(path.value) : path.value);
    return item?.mode === '100644' || item?.mode === '100755'
      ? git('cat-file', 'blob', item.objectId)
      : undefined;
  },
};
const prepared = await components
  .investigation(source)
  .prepare({ run, inventory, entries, signal });
assert.equal(prepared.kind, 'ready');
assert.equal(prepared.scope.included.length + prepared.scope.excluded.length, entries.length);
const origin = { repository, revision };
const input = {
  origin,
  startedAt,
  inventoryPaths: entries.map((e) => e.path),
  workspaceRoots: prepared.scope.planned,
  files: [...prepared.source].map(([path, bytes]) => ({ path, bytes })),
};
const draft = new TypeScriptSirAnalysis().extract(input);
const pinned = {
  read: (request, path) =>
    request.repository === repository && request.revision === revision
      ? prepared.source.get(path)
      : undefined,
};
draft.verifyEvidence(pinned, origin, []);
const schema = new SirSnapshotSchema();
schema.payload(draft.candidate());
const admitted = await SirSnapshot.admit(
  draft,
  { primary: origin, source: pinned, dependencies: [] },
  components.admission({ jena, signal }).ontology,
  {
    verify: async (candidate) => {
      assert.equal(
        candidate.snapshotId,
        new TypeScriptSirAnalysis().extract(input).candidate().snapshotId,
      );
    },
  },
);
const snapshot = admitted.serialize();
assert.equal(snapshot.snapshotId, draft.candidate().snapshotId);
writeFileSync(output, JSON.stringify(snapshot), { flag: 'wx', mode: 0o600 });
console.log(repository, revision, snapshot.snapshotId, snapshot.records.length, 'records');
