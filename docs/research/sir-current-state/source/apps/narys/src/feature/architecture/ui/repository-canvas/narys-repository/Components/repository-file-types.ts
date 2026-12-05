export interface RepositoryIndex {
  readonly paths: readonly string[];
  readonly sourceRoot: string;
  readonly areas: Readonly<
    Record<string, { readonly title: string; readonly paths: readonly string[] }>
  >;
}

export interface LocateFile {
  readonly target: 'component' | 'file';
  canLocate(path: string): boolean;
  open(path: string): void;
}

export interface FolderContents {
  readonly folders: Map<string, FolderContents>;
  readonly files: string[];
}
