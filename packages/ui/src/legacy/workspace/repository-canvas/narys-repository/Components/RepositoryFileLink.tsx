import { useRepositoryIntl } from '../repository-intl';
import { Link } from '../Primitives/Link';
import { ExternalLink, FileCode2 } from 'lucide-react';
import { Button } from '../Primitives/Button';
import type { LocateFile } from './repository-file-types';

export function RepositoryFileLink({
  path,
  sourceRoot,
  fullPath = false,
  locateFile,
}: {
  readonly path: string;
  readonly sourceRoot: string;
  readonly fullPath?: boolean | undefined;
  readonly locateFile?: LocateFile | undefined;
}) {
  const { t } = useRepositoryIntl();
  const href = sourceRoot + path.split('/').map(encodeURIComponent).join('/');
  const name = path.slice(path.lastIndexOf('/') + 1);
  if (locateFile?.canLocate(path))
    return (
      <li className="repository-file-location">
        <Button
          variant="ghost"
          type="button"
          className="repository-file-link"
          title={path}
          aria-label={
            locateFile.target === 'component'
              ? t('filesLocateComponent', { path })
              : t('filesLocatePath', { path })
          }
          onClick={() => locateFile.open(path)}
        >
          <FileCode2 size={14} aria-hidden="true" />
          <span dir="ltr" translate="no">
            {fullPath ? path : name}
          </span>
        </Button>
        <Link
          unstyled
          href={href}
          target="_blank"
          rel="noreferrer"
          aria-label={t('filesOpen', { path })}
        >
          <ExternalLink size={13} aria-hidden="true" />
        </Link>
      </li>
    );
  return (
    <li>
      <Link
        unstyled
        className="repository-file-link"
        href={href}
        target="_blank"
        rel="noreferrer"
        aria-label={t('filesOpen', { path })}
        title={path}
      >
        <FileCode2 size={14} aria-hidden="true" />
        <span dir="ltr" translate="no">
          {fullPath ? path : name}
        </span>
      </Link>
    </li>
  );
}
