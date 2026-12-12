import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { SirProjection } from '@narys/projection/engine';
import { ScopedProjectionWire } from '@narys/projection/scoped-wire';
import pins from '@narys/projection/scoped-policy-pins.json';
import { StructureReadBudget } from '@narys/projection/structural-projection-read';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import {
  ArchitectureComparison,
  type ArchitectureRevision,
} from '@narys/semantic-model/domain/architecture-comparison';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { RecordKinds } from '@narys/semantic-model/vocabulary';
import {
  WorkspaceComposition,
  type WorkspaceOverlay,
} from '../../src/feature/semantic-model/application/projection/workspace-composition';

it('preserves the observed graph and places only eligible independent overlays', async () => {
  const fixture = new SirSnapshotSchema().decode(
    readFileSync(
      new URL(import.meta.resolve('@narys/semantic-model/fixtures/bank-account.sir.json')),
      'utf8',
    ),
  );
  const callable = fixture.records.find((row) => row.kind === RecordKinds.Callable);
  if (callable === undefined) throw new Error('Missing fixture callable.');
  const wire = new ScopedProjectionWire();
  const request = wire.request({
    schemaVersion: pins.version,
    scope: {
      snapshotId: fixture.snapshotId,
      anchor: { kind: 'record', recordId: callable.id },
      lens: 'structure',
      perspective: 'implementation',
      context: { kind: 'contextless' },
      route: [],
      policyVersion: pins.version,
      policyDigest: pins.policyDigest,
    },
    detail: 'overview',
    mode: 'architecture',
    expandedNodeIds: [],
    budget: { maxPrimary: 40, maxNodes: 60, maxEdges: 120 },
  });
  const scene = wire.scene(
    SirProjection.forScopedRequest(fixture, request, 'fixture').scene(request),
  );
  if (scene.kind !== 'graph') throw new Error('Missing observed architecture.');
  const baseline = CanonicalIdentity.snapshotId('earlier approved semantic snapshot');
  const oldId = CanonicalIdentity.recordId(
    { repository: 'fixture/bank', revision: 'old' },
    callable.identity,
  );
  const anchor = {
    path: 'bank-account.ts',
    symbol: 'reviewed callable',
    rule: 'declaration' as const,
  };
  const observation = {
    kind: RecordKinds.Callable,
    label: 'Reviewed callable',
    anchor,
    shape: CanonicalIdentity.sha256('same checked observed operation shape'),
    evidenceIds: callable.evidenceIds,
  };
  const revision = {
    repository: 'fixture/bank',
    compatibility: 'fixture-sir',
    scopeId: fixture.sourceRevisionId,
    relationships: [],
    completeKinds: [],
    completePredicates: [],
  } satisfies Omit<ArchitectureRevision, 'snapshotId' | 'revision' | 'subjects'>;
  const compared = ArchitectureComparison.compare(
    {
      ...revision,
      snapshotId: baseline,
      revision: 'old',
      subjects: [{ ...observation, id: oldId }],
    },
    {
      ...revision,
      snapshotId: fixture.snapshotId,
      revision: 'current',
      subjects: [{ ...observation, id: callable.id }],
    },
    { kind: 'branch-landing', integrationId: 'approved fixture interval' },
  );
  const metadata = { snapshotId: fixture.snapshotId, version: 1, provenance: ['reviewed-input'] };
  const target = { kind: 'canonical' as const, recordId: callable.id };
  const proposal = { proposalId: 'change-plan' };
  const overlays: readonly WorkspaceOverlay[] = [
    { ...metadata, id: 'existing', kind: 'intended', authority: proposal, target },
    {
      ...metadata,
      id: 'new',
      kind: 'intended',
      authority: proposal,
      target: {
        kind: 'prospective',
        proposalId: 'change-plan',
        componentId: 'indexed-notifications',
      },
    },
    {
      ...metadata,
      id: 'working',
      kind: 'reported',
      authority: { reporterId: 'first-agent' },
      target,
    },
    {
      ...metadata,
      id: 'working',
      kind: 'reported',
      authority: { reporterId: 'second-agent' },
      target,
    },
    {
      ...metadata,
      id: 'checked',
      kind: 'assurance',
      authority: { verifierId: 'accepted-suite' },
      snapshotId: baseline,
      target: { kind: 'canonical', recordId: oldId },
    },
    {
      ...metadata,
      id: 'undetermined',
      kind: 'assurance',
      authority: { verifierId: 'independent-suite' },
      snapshotId: baseline,
      target,
    },
    {
      ...metadata,
      id: 'private',
      kind: 'reported',
      authority: { reporterId: 'closed-task' },
      target,
    },
  ];
  const bytes = JSON.stringify(scene);
  const run = (input: readonly WorkspaceOverlay[]) =>
    WorkspaceComposition.compose(
      scene,
      input,
      [compared],
      (overlay) => Promise.resolve(overlay.id !== 'private'),
      new StructureReadBudget({
        statements: 40,
        rows: 1024,
        bytes: 2_000_000,
        items: 300,
        timeoutMs: 2000,
      }),
    );
  const result = await run(overlays);
  expect(result).toEqual(await run(overlays.toReversed()));
  expect(result.observed).toBe(scene);
  expect(JSON.stringify(result.observed)).toBe(bytes);
  const attached = result.overlays.filter(({ resolution }) => resolution.kind === 'placed');
  expect(attached.map(({ overlay }) => overlay.kind).sort()).toEqual([
    'assurance',
    'intended',
    'reported',
    'reported',
  ]);
  expect(result.overlays.find(({ overlay }) => overlay.id === 'undetermined')?.resolution).toEqual({
    kind: 'unresolved',
    reason: 'stale-target',
  });
  expect(result.overlays.find(({ overlay }) => overlay.id === 'new')?.resolution).toEqual({
    kind: 'prospective',
    proposalId: 'change-plan',
    componentId: 'indexed-notifications',
  });
  expect(result.overlays.some(({ overlay }) => overlay.id === 'private')).toBe(false);
});
