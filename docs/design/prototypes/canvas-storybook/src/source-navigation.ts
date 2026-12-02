import type { ExpandableState } from "./expandable-flow";

export interface SourceSearchItem {
  readonly id: string;
  readonly title: string;
  readonly detail: string;
}

export interface InlineSourceNavigation {
  readonly fileIds: ReadonlyMap<string, string>;
  readonly fileTarget?: "component";
  readonly searchLabel?: string;
  readonly links: ReadonlyMap<string, readonly { readonly target: string; readonly label: string }[]>;
  readonly search: readonly SourceSearchItem[];
  pathTo(id: string): readonly ExpandableState[];
}
