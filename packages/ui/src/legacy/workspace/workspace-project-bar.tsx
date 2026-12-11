import { GitBranch, Layers3 } from 'lucide-react';
import type { ReactNode } from 'react';

/** Identifies a repository and supplies actions available in its workspace. */
export interface WorkspaceProjectBarProps {
  readonly repository?: string | undefined;
  readonly branch?: string | undefined;
  readonly actions?: ReactNode;
}

/** Renders the approved Carbon project bar above the canvas. */
export function WorkspaceProjectBar({ repository, branch, actions }: WorkspaceProjectBarProps) {
  return (
    <header className="project-bar">
      <div className="project-identity">
        <span className="brand">
          <span className="brand-mark">
            <Layers3 size={17} aria-hidden="true" />
          </span>
          <strong>Narys</strong>
        </span>
        {repository && (
          <>
            <span className="project-separator" aria-hidden="true">
              /
            </span>
            <span className="project-name" title={repository}>
              {repository}
            </span>
          </>
        )}
        {branch && (
          <span className="branch">
            <GitBranch size={14} aria-hidden="true" /> {branch}
          </span>
        )}
      </div>
      {actions && <div className="project-actions">{actions}</div>}
    </header>
  );
}
