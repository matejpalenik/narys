import type { RevisionSide } from './RevisionSwitch';

export interface MergeReference {
  readonly repository: string;
  readonly branch: string;
  readonly id: number;
  readonly url: string;
  readonly commits: Readonly<Record<RevisionSide, string>>;
}
