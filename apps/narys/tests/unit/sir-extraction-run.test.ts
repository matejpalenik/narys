import { describe, expect, it } from 'vitest';
import {
  ExtractionPhase,
  ExtractionRun,
  ExtractionStateError,
} from '../../../worker/src/feature/semantic-model/domain/extraction-run';

const target = {
  runId: 'run-1',
  workspaceId: 'workspace-1',
  origin: { repository: 'example/repo', revision: 'git:aaaa' },
  publicationGeneration: 1,
};
const inventory = '1'.repeat(64);
const structure = '2'.repeat(64);
const semanticArtifact = '3'.repeat(64);

describe('repository extraction run', () => {
  it('only accepts results for an analysis phase that was started', () => {
    const run = ExtractionRun.start(target);
    expect(() => run.completeInventory(inventory)).toThrow(ExtractionStateError);
    run.beginInventory();
    run.completeInventory(inventory);
    expect(() => run.beginSemanticEnrichment()).toThrow(ExtractionStateError);
    run.beginStructuralAnalysis();
    run.completeStructuralAnalysis(structure);
    run.beginSemanticEnrichment();
    run.recordSemanticArtifact(semanticArtifact);
    run.completeSemanticEnrichment();
    run.beginReconciliation();
    expect(run.status().phase).toBe(ExtractionPhase.Reconciling);
    expect(run.status().artifacts).toEqual({ inventory, structure, semantic: [semanticArtifact] });
  });

  it('preserves established structure when semantic enrichment records a provider failure', () => {
    const run = ExtractionRun.start(target);
    run.beginInventory();
    run.completeInventory(inventory);
    run.beginStructuralAnalysis();
    run.completeStructuralAnalysis(structure);
    run.beginSemanticEnrichment();
    run.completeSemanticEnrichment({
      code: 'provider-unavailable',
      detail: 'Session did not finish',
    });
    run.beginReconciliation();
    expect(run.status().artifacts.structure).toBe(structure);
    expect(run.status().limitations).toEqual([
      { code: 'provider-unavailable', detail: 'Session did not finish' },
    ]);
    expect(() => run.beginSemanticEnrichment()).toThrow(ExtractionStateError);
  });

  it('cannot advance a cancelled or failed run', () => {
    const cancelled = ExtractionRun.start(target);
    cancelled.cancel();
    const failed = ExtractionRun.start(target);
    failed.fail({ code: 'source-unavailable', detail: 'The pinned Git revision was inaccessible' });
    expect(cancelled.status().phase).toBe(ExtractionPhase.Cancelled);
    expect(failed.status().phase).toBe(ExtractionPhase.Failed);
    expect(() => cancelled.beginInventory()).toThrow(ExtractionStateError);
    expect(() => failed.beginInventory()).toThrow(ExtractionStateError);
  });
});
