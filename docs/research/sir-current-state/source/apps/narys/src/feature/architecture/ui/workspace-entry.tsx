import { useId, type ReactNode } from 'react';
import { Button } from '../../../ui/primitives/button';
import { Card, CardContent, CardHeader } from '../../../ui/primitives/card';
import { WorkspaceProjectBar } from './workspace-project-bar';
import './workspace.css';

/** Supplies a short message, heading, and any action for a workspace state. */
export interface WorkspaceNoticeProps {
  readonly title: string;
  readonly children: ReactNode;
  readonly status?: boolean;
}

/** Presents setup, progress, and access states on the existing workspace surface. */
export function WorkspaceNotice({ title, children, status }: WorkspaceNoticeProps) {
  const heading = useId();
  return (
    <section className="narys-empty" role={status ? 'status' : undefined} aria-labelledby={heading}>
      <Card className="narys-notice">
        <CardHeader>
          <h2 id={heading}>{title}</h2>
        </CardHeader>
        <CardContent>{children}</CardContent>
      </Card>
    </section>
  );
}

/** Supplies the area-specific entry message and authentication action. */
export interface WorkspaceEntryProps {
  readonly message: string;
  readonly action: ReactNode;
}

/** Shares the workspace chrome and notice presentation before sign-in. */
export function WorkspaceEntry({ message, action }: WorkspaceEntryProps) {
  return (
    <main
      className="narys narys-workspace"
      data-direction="light"
      data-look="carbon"
      data-schematic="true"
    >
      <WorkspaceProjectBar />
      <div className="narys-canvas-shell">
        <h1 className="sr-only">Narys</h1>
        <WorkspaceNotice title="Architecture Workspace">
          <p>{message}</p>
          {action}
        </WorkspaceNotice>
      </div>
    </main>
  );
}

/** Supplies the session action, state, and outcome to the GitHub button. */
export interface GitHubSessionControlProps {
  readonly signedIn?: boolean;
  readonly disabled?: boolean;
  readonly error?: string | undefined;
  readonly onAction: () => void;
}

/** Renders the session action in the app and its Storybook states. */
export function GitHubSessionControl({
  signedIn,
  disabled,
  error,
  onAction,
}: GitHubSessionControlProps) {
  return (
    <>
      <Button
        type="button"
        variant={signedIn ? 'outline' : 'default'}
        size={signedIn ? 'sm' : 'default'}
        className={signedIn ? 'narys-outline' : 'narys-primary'}
        disabled={disabled}
        onClick={onAction}
      >
        {signedIn ? 'Sign out' : 'Sign in with GitHub'}
      </Button>
      {error && <p role="alert">{error}</p>}
    </>
  );
}
