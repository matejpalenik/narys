import type { Association, SirRecord } from '@narys/semantic-model';
import type { ReadableSirSnapshot } from '@narys/semantic-model/domain/sir-snapshot';

/** Groups the canonical material used by an exact scene or inspector selection. */
export interface StructureFactSet {
  readonly records: readonly SirRecord[];
  readonly associations: readonly Association[];
  readonly coverage: ReadableSirSnapshot['coverage'];
  readonly provenance: ReadableSirSnapshot['provenance'];
}
