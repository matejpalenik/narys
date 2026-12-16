import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { SirProjection } from '@narys/projection/engine';
import { scopedProjectionVersion } from '@narys/projection/scoped-model';
import { ScopedProjectionWire } from '@narys/projection/scoped-wire';
import pins from '@narys/projection/scoped-policy-pins.json';
import type { Snapshot } from '@narys/semantic-model';
import {
  ArchitectureComparison,
  type ArchitectureComparisonResult,
} from '@narys/semantic-model/domain/architecture-comparison';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { SirDraft } from '@narys/semantic-model/domain/sir-draft';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { SirRevisionDeclarations } from '../../worker/src/feature/semantic-model/domain/sir-revision-declarations';
import { TypeScriptSirAnalysis } from '../../worker/src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';
import { nodeRevision } from '../fixtures/projection/node-revision';

const wire = new ScopedProjectionWire();

/** A closed, synthetic module inventory. No coverage claims extend to a real repository. */
class RevisionFixture {
  private constructor() {}

  static extract(revision: string, files: Record<string, string>) {
    const origin = { repository: 'fixture/task-changes', revision };
    const source = new Map(Object.entries(files).map(([path, text]) => [path, Buffer.from(text)]));
    const inventory = [...source].map(([path, bytes]) => ({
      path,
      mode: '100644' as const,
      objectId: createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex'),
    }));
    const candidate = new TypeScriptSirAnalysis()
      .extract({
        origin,
        startedAt: '2026-12-05T00:00:00.000Z',
        files: [...source].map(([path, bytes]) => ({ path, bytes })),
      })
      .candidate();

    // Only the source module inventory is exhaustive. Callable coverage stays partial.
    const modules = candidate.records.filter((r) => r.kind === 'SourceModule');
    assert.deepEqual(modules.map((r) => r.descriptiveName).sort(), [...source.keys()].sort());
    const { snapshotId: _, ...body } = candidate;
    const assessed = {
      ...body,
      coverage: [
        ...body.coverage.filter(
          (c) => c.subjectId !== body.sourceRevisionId || c.analysis !== 'structure',
        ),
        { subjectId: body.sourceRevisionId, analysis: 'structure', status: 'complete', gapIds: [] },
      ],
    };
    const draft = SirDraft.reconstruct(
      new SirSnapshotSchema().payload({
        ...assessed,
        snapshotId: CanonicalIdentity.snapshotId(assessed),
      }),
    );
    draft.verifyEvidence({ read: (_origin, path) => source.get(path) }, origin, []);
    const snapshot = draft.candidate();
    const { architecture } = SirRevisionDeclarations.collect(snapshot, source, {
      entries: inventory,
      digest: CanonicalIdentity.sha256(CanonicalIdentity.serialize(inventory)),
    });
    assert(architecture);
    assert.deepEqual(architecture.completeKinds, ['SourceModule']);
    return { snapshot, architecture };
  }

  static project(snapshot: Snapshot, recordId: string) {
    const request = wire.request({
      schemaVersion: scopedProjectionVersion,
      scope: {
        snapshotId: snapshot.snapshotId,
        anchor: { kind: 'record', recordId },
        lens: 'structure',
        perspective: 'architecture',
        context: { kind: 'contextless' },
        route: [],
        policyVersion: pins.version,
        policyDigest: pins.policyDigest,
      },
      mode: 'architecture',
      detail: 'overview',
      budget: { maxPrimary: 72, maxNodes: 144, maxEdges: 200 },
      expandedNodeIds: [],
    });
    const scene = wire.scene(
      SirProjection.forScopedRequest(snapshot, request, 'fixture').scene(request),
    );
    assert(scene.kind === 'graph' && scene.sourceStatus === 'fixture');
    const node = scene.nodes.find((n) => n.identity === 'primary' && n.primaryId === recordId);
    assert(node);
    return { snapshotId: scene.request.scope.snapshotId, node };
  }
}

const moved = 'export function taskTitle() { return "Tasks"; }';
const original = {
  'tasks.ts':
    'export class TaskList { list() { return []; } }\nexport function limit() { return 10; }\nexport interface Task { id: string; }',
  'queue.ts': 'export function enqueue() { return true; }',
  'title.ts': moved,
};
const before = RevisionFixture.extract('8'.repeat(40), original);
const after = RevisionFixture.extract('9'.repeat(40), {
  'tasks.ts':
    'export class TaskList { list() { return []; } add() { return true; } }\nexport function limit() { return 20; }\nexport interface Task { id: string; }',
  'cache.ts': 'export function readCache() { return 0; }',
  'heading.ts': moved,
});
const pair = ArchitectureComparison.compare(before.architecture, after.architecture, {
  kind: 'branch-landing',
  integrationId: 'fixture/task-changes',
});
assert.equal(pair.outcome, 'compared');

// Use the exact record on its observed side, including an assessed module and its
// callable with insufficient coverage in the same file.
const examples = {
  added: ['target', 'cache.ts'],
  removed: ['baseline', 'queue.ts'],
  undetermined: ['target', 'readCache'],
  modified: ['target', 'TaskList'],
  relocated: ['target', 'heading.ts'],
  unchanged: ['target', 'list'],
  'source-only': ['target', 'limit'],
} as const;
const scenes = Object.fromEntries(
  Object.entries(examples).map(([kind, [side, label]]) => {
    const matches = pair.subjectChanges.filter(
      (c) =>
        c.kind === kind &&
        (side === 'target'
          ? 'after' in c && c.after?.label === label
          : 'before' in c && c.before?.label === label),
    );
    const [change] = matches;
    assert(matches.length === 1 && change, `Expected one ${kind} comparison for ${label}`);
    const subject =
      side === 'target' ? 'after' in change && change.after : 'before' in change && change.before;
    assert(subject);
    if (change.kind === 'undetermined') assert.equal(change.reason, 'insufficient-coverage');
    if (change.kind === 'relocated') assert.equal(change.correspondence.move?.before, 'title.ts');
    const scene = RevisionFixture.project(
      side === 'target' ? after.snapshot : before.snapshot,
      subject.id,
    );
    assert.equal(scene.snapshotId, pair[side]);
    assert.equal(scene.node.recordKind, subject.kind);
    const binding = { side, snapshotId: scene.snapshotId, pairId: pair.pairId };
    const revision = nodeRevision(scene.node, binding, pair);
    assert(revision && revision.kind === kind);
    // Missing or stale comparison data cannot establish even an unchanged marker.
    assert.equal(
      nodeRevision(
        scene.node,
        { ...binding, side: side === 'target' ? 'baseline' : 'target' },
        pair,
      ),
      undefined,
    );
    assert.equal(nodeRevision(scene.node, { ...binding, pairId: 'another-pair' }, pair), undefined);
    assert.equal(
      nodeRevision(scene.node, binding, { ...pair, outcome: 'work-limited' }),
      undefined,
    );
    assert.equal(
      nodeRevision(scene.node, binding, { ...pair, outcome: 'incompatible' }),
      undefined,
    );
    assert.equal(nodeRevision(scene.node, binding, { ...pair, subjectChanges: [] }), undefined);
    if (kind === 'added' || kind === 'removed') {
      const opposite = kind === 'added' ? 'baselineCoverage' : 'targetCoverage';
      assert.equal(
        nodeRevision(scene.node, binding, {
          ...pair,
          [opposite]: { ...pair[opposite], completeKinds: [] },
        }),
        undefined,
      );
    }
    assert.equal(
      nodeRevision(scene.node, binding, { ...pair, subjectChanges: [change, change] }),
      undefined,
    );
    return [kind, { node: scene.node, revision }] as const;
  }),
);

// The workspace preview excludes unchanged subjects, including in its count.
// Present the approved examples first and retain the other results in engine order.
const changes = pair.subjectChanges.filter((change) => change.kind !== 'unchanged');
assert.equal(pair.subjectChanges.length, 12);
assert.equal(changes.length, 10);
assert.equal(changes.filter((change) => change.kind === 'undetermined').length, 3);
const featured = Object.entries(scenes).filter(([, scene]) => scene.revision.kind !== 'unchanged');
const order = featured.map(([, scene]) => scene.revision.recordId);
const subjects = changes.map((change) => {
  const target = 'after' in change && change.after;
  const subject = target || ('before' in change && change.before);
  assert(subject, 'This fixture expects one observed primary record per result');
  const side = target ? 'target' : 'baseline';
  const move = 'correspondence' in change && change.correspondence.move;
  const path = move ? { before: move.before, after: move.after } : undefined;
  const position = order.indexOf(subject.id);
  const example = featured[position];
  let source: string;
  if (example) {
    const [kind, scene] = example;
    assert(kind === change.kind && scene.revision.side === side);
    const ref = `scenes["${kind}"]`;
    source = path ? `{ ...${ref}, move: ${JSON.stringify(path)} }` : ref;
  } else {
    const { node, snapshotId } = RevisionFixture.project(
      target ? after.snapshot : before.snapshot,
      subject.id,
    );
    assert(node.identity === 'primary' && node.recordKind === subject.kind);
    const revision = nodeRevision(node, { pairId: pair.pairId, side, snapshotId }, pair);
    assert(revision && revision.kind === change.kind);
    source = JSON.stringify({ node, revision, move: path }, null, 2);
  }
  return {
    id: subject.id,
    rank: position < 0 ? order.length : position,
    source,
  };
});
assert.equal(new Set(subjects.map(({ id }) => id)).size, changes.length);
subjects.sort((a, b) => a.rank - b.rank);

function summary(result: ArchitectureComparisonResult) {
  assert(result.nature === 'source-revision' && result.purpose.kind === 'branch-landing');
  const { pairId, baseline, target, outcome } = result;
  return { pairId, baseline, target, purpose: result.purpose.kind, outcome };
}

// Exercise the comparison boundary independently of the worker's smaller inventory cap.
// Empty non-code files contribute to the inventory budget without changing the SIR modules.
const inventory = before.architecture.sourceInventory;
assert(inventory);
const emptyBlob = createHash('sha1').update('blob 0\0').digest('hex');
const entries = [
  ...inventory.entries,
  ...Array.from({ length: 20_000 }, (_, i) => ({
    path: `notes/${i}.txt`,
    mode: '100644' as const,
    objectId: emptyBlob,
  })),
];
const limited = ArchitectureComparison.compare(
  {
    ...before.architecture,
    sourceInventory: {
      entries,
      digest: CanonicalIdentity.sha256(CanonicalIdentity.serialize(entries)),
    },
  },
  after.architecture,
  pair.purpose,
);
const incompatible = ArchitectureComparison.compare(
  before.architecture,
  { ...after.architecture, compatibility: 'fixture/other-policy' },
  pair.purpose,
);
const identical = ArchitectureComparison.compare(
  before.architecture,
  RevisionFixture.extract('a'.repeat(40), original).architecture,
  pair.purpose,
);
assert.equal(limited.outcome, 'work-limited');
assert.equal(incompatible.outcome, 'incompatible');
assert.equal(identical.outcome, 'compared');
assert(identical.subjectChanges.length > 0);
assert(identical.subjectChanges.every((change) => change.kind === 'unchanged'));
for (const result of [limited, incompatible]) {
  assert.equal(result.subjectChanges.length, 0);
  assert.notEqual(result.pairId, pair.pairId);
}
const remaining = {
  identical: { ...summary(identical), changedSubjectCount: 0, subjects: [] },
  incompatible: summary(incompatible),
  limited: summary(limited),
};

const destination = new URL('../fixtures/revision-nodes.generated.ts', import.meta.url);
const output = `// Generated by scripts/generate-revision-nodes.mts. Do not edit.
// ${pair.purpose.integrationId} · ${pair.schemaVersion} · ${pair.policyVersion} · ${scopedProjectionVersion}
import type { Node } from '@narys/projection/model';
import type { RevisionComparisonData } from '@narys/ui/components/revision-comparison';
import type { NodeRevision } from '@narys/ui/components/revision-marker';

// prettier-ignore
export const scenes = ${JSON.stringify(scenes, null, 2)} as const satisfies Record<NodeRevision['kind'], { node: Node; revision: NodeRevision }>;

// prettier-ignore
const pair = ${JSON.stringify(summary(pair), null, 2)} as const;

// prettier-ignore
const remaining = ${JSON.stringify(remaining, null, 2)} as const;

// prettier-ignore
export const comparisons = {
  compared: {
    ...pair,
    changedSubjectCount: ${changes.length},
    subjects: [
      ${subjects
        .map(({ source }) => source)
        .join(',\n')
        .replaceAll('\n', '\n      ')}
    ],
  },
  ...remaining,
} as const satisfies Record<string, RevisionComparisonData>;
`;
if (process.argv.includes('--check')) {
  assert.equal(
    readFileSync(destination, 'utf8'),
    output,
    'Regenerate the revision stories and review the comparison before accepting drift.',
  );
  console.log(
    `Verified ${Object.keys(scenes).length} marker examples and ${changes.length} subject results against ${pair.pairId}, plus unchanged, incompatible and work-limited comparisons.`,
  );
} else writeFileSync(destination, output);
