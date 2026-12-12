import type { RecordId } from '@narys/semantic-model';
import type { SourceOrigin } from '@narys/semantic-model/domain/canonical-identity';
import type { SirDraft } from '@narys/semantic-model/domain/sir-draft';
import type { PinnedSourceReader } from '@narys/semantic-model/domain/source-evidence';

/** A verified fixture and the source it can replay. */
export interface PinnedSourceFixture {
  readonly draft: SirDraft;
  readonly primary: SourceOrigin;
  readonly source: PinnedSourceReader;
}

/** A pinned ontology fixture that also resolves its original record names. */
export interface NamedSourceFixture extends PinnedSourceFixture {
  readonly id: (name: string) => RecordId;
}
