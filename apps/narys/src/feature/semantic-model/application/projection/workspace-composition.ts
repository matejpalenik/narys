import type { ScopedExactScene } from '@narys/projection/scoped-model';
import type { ArchitectureComparisonResult } from '@narys/semantic-model/domain/architecture-comparison';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import type { StructureReadControl } from '@narys/projection/structural-projection-read';

type CompositionTarget =
  | { readonly kind: 'canonical'; readonly recordId: string }
  | { readonly kind: 'prospective'; readonly proposalId: string; readonly componentId: string };

interface WorkspaceInput {
  readonly id: string;
  readonly version: number;
  readonly snapshotId: string;
  readonly provenance: readonly string[];
  readonly target: CompositionTarget;
}

/** Separate application inputs whose authority is independent of observed SIR. */
export type WorkspaceOverlay =
  | (WorkspaceInput & {
      readonly kind: 'intended';
      readonly authority: { readonly proposalId: string };
    })
  | (WorkspaceInput & {
      readonly kind: 'reported';
      readonly authority: { readonly reporterId: string };
    })
  | (WorkspaceInput & {
      readonly kind: 'assurance';
      readonly authority: { readonly verifierId: string };
    });

type Resolution =
  | { readonly kind: 'placed'; readonly recordId: string; readonly placementId: string }
  | { readonly kind: 'prospective'; readonly proposalId: string; readonly componentId: string }
  | {
      readonly kind: 'unresolved';
      readonly reason: 'outside-scope' | 'stale-target' | 'ambiguous-placement';
    };

/** Attaches independent, authorized overlays without changing observed semantic output. */
export class WorkspaceComposition {
  public static async compose(
    observed: ScopedExactScene,
    overlays: readonly WorkspaceOverlay[],
    comparisons: readonly ArchitectureComparisonResult[],
    authorize: (overlay: WorkspaceOverlay) => Promise<boolean>,
    control: StructureReadControl,
  ): Promise<{
    observed: ScopedExactScene;
    overlays: { overlay: WorkspaceOverlay; resolution: Resolution }[];
  }> {
    control.charge('items', overlays.length + comparisons.length);
    const snapshotId = observed.request.scope.snapshotId;
    const placements = new Map<string, string[]>();
    const place = (recordId: string, placementId: string) => {
      control.charge('items', 1);
      const current = placements.get(recordId) ?? [];
      current.push(placementId);
      placements.set(recordId, current);
    };
    if (observed.kind === 'graph') {
      for (const node of observed.nodes)
        if (node.identity === 'primary') place(node.primaryId, node.id);
    } else for (const entry of observed.page.entries) place(entry.recordId, entry.recordId);

    const correspondence = new Map<string, Set<string>>();
    for (const pair of comparisons) {
      if (pair.outcome !== 'compared' || pair.target !== snapshotId) continue;
      control.charge('items', pair.subjectChanges.length);
      for (const change of pair.subjectChanges) {
        if (!('correspondence' in change)) continue;
        const key = CanonicalIdentity.tuple([pair.baseline, change.before.id]);
        const targets = correspondence.get(key) ?? new Set<string>();
        targets.add(change.after.id);
        correspondence.set(key, targets);
      }
    }

    const byVersion = new Map<string, WorkspaceOverlay>();
    for (const overlay of overlays) {
      if (!(await authorize(overlay))) continue;
      const key = CanonicalIdentity.serialize(
        [overlay.kind, overlay.authority, overlay.id, overlay.version],
        'preserve',
      );
      const known = byVersion.get(key);
      if (
        known !== undefined &&
        CanonicalIdentity.serialize(known) !== CanonicalIdentity.serialize(overlay)
      )
        throw new TypeError('An overlay version has conflicting content');
      byVersion.set(key, { ...overlay, provenance: [...new Set(overlay.provenance)].sort() });
    }
    const resolved = [];
    for (const key of [...byVersion.keys()].sort()) {
      const overlay = byVersion.get(key);
      if (overlay === undefined || !(await authorize(overlay))) continue;
      control.charge('items', 1);
      resolved.push({
        overlay,
        resolution: WorkspaceComposition.#resolve(overlay, snapshotId, placements, correspondence),
      });
    }
    return { observed, overlays: resolved };
  }

  static #resolve(
    overlay: WorkspaceOverlay,
    snapshotId: string,
    placements: ReadonlyMap<string, readonly string[]>,
    correspondence: ReadonlyMap<string, ReadonlySet<string>>,
  ): Resolution {
    const { target } = overlay;
    if (target.kind === 'prospective') {
      if (overlay.kind !== 'intended' || target.proposalId !== overlay.authority.proposalId)
        return { kind: 'unresolved', reason: 'outside-scope' };
      return target;
    }
    let recordId = target.recordId;
    if (overlay.snapshotId !== snapshotId) {
      const mapped = correspondence.get(
        CanonicalIdentity.tuple([overlay.snapshotId, target.recordId]),
      );
      const [id] = mapped ?? [];
      if (mapped?.size !== 1 || id === undefined)
        return { kind: 'unresolved', reason: 'stale-target' };
      recordId = id;
    }
    const available = placements.get(recordId) ?? [];
    const [placementId] = available;
    if (placementId === undefined) return { kind: 'unresolved', reason: 'outside-scope' };
    if (available.length !== 1) return { kind: 'unresolved', reason: 'ambiguous-placement' };
    return { kind: 'placed', recordId, placementId };
  }
}
