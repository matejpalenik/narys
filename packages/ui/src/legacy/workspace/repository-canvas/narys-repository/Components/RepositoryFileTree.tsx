import { RepositoryDirectory } from './RepositoryDirectory';
import { RepositoryFileLink } from './RepositoryFileLink';
import type { FolderContents, LocateFile } from './repository-file-types';

export function RepositoryFileTree({
  contents,
  sourceRoot,
  locateFile,
}: {
  readonly contents: FolderContents;
  readonly sourceRoot: string;
  readonly locateFile?: LocateFile | undefined;
}) {
  return (
    <ul className="repository-files">
      {[...contents.folders].map(([name, folder]) => (
        <RepositoryDirectory key={name} name={name}>
          <RepositoryFileTree contents={folder} sourceRoot={sourceRoot} locateFile={locateFile} />
        </RepositoryDirectory>
      ))}
      {contents.files.map((path) => (
        <RepositoryFileLink
          key={path}
          path={path}
          sourceRoot={sourceRoot}
          locateFile={locateFile}
        />
      ))}
    </ul>
  );
}
