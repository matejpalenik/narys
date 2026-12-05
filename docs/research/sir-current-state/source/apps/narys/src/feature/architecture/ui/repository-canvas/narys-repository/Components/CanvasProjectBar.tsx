import { useRepositoryIntl } from '../repository-intl';
import type { ReactNode } from 'react';
import { WorkspaceProjectBar } from '../../../workspace-project-bar';
import { Link } from '../Primitives/Link';

export interface CanvasSnapshot {
  readonly repository: string;
  readonly revision: string;
  readonly url: string;
}

export function CanvasProjectBar({
  snapshot,
  merge,
  actions,
}: {
  readonly snapshot?: CanvasSnapshot | undefined;
  readonly merge?:
    | { readonly repository: string; readonly branch?: string | undefined; readonly url: string }
    | undefined;
  readonly actions?: ReactNode | undefined;
}) {
  const { t } = useRepositoryIntl();
  return (
    <WorkspaceProjectBar
      repository={merge?.repository ?? snapshot?.repository ?? t('projectIllustrative')}
      branch={merge?.branch}
      actions={
        merge ? (
          <Link variant="outline" size="sm" href={merge.url} target="_blank" rel="noreferrer">
            {t('projectOpenPullRequest')}
          </Link>
        ) : (
          (snapshot || actions) && (
            <>
              {actions}
              {snapshot && (
                <Link
                  variant="outline"
                  size="sm"
                  href={snapshot.url}
                  target="_blank"
                  rel="noreferrer"
                >
                  {t('projectSourceAt', { revision: snapshot.revision.slice(0, 7) })}
                </Link>
              )}
            </>
          )
        )
      }
    />
  );
}
