'use client';

import type { ReactNode } from 'react';
import { Button } from '../../components/button';
import type { SceneLocation } from './contracts';
import { ProjectionCanvas, type ProjectionThemeControl } from './ProjectionCanvas';
import { WorkspaceInspection } from './WorkspaceInspection';
import { projectionIcons } from './workspace-icons';
import type { WorkspaceProjectionProvider } from './workspace-provider';

/** Selection state and commands for an available immutable revision comparison. */
export interface WorkspaceComparisonControls {
  readonly baseline: string;
  readonly target: string;
  readonly selected: string | undefined;
  readonly open: boolean;
  readonly onToggle: (open: boolean) => void;
  readonly onSelect: (snapshotId: string | undefined) => void;
}

interface WorkspaceCanvasProps {
  readonly initial: SceneLocation;
  readonly projectLabel: string;
  readonly provider: WorkspaceProjectionProvider;
  readonly comparison?: WorkspaceComparisonControls | undefined;
  readonly sessionAction?: ReactNode;
  readonly themeControl?: ProjectionThemeControl;
}

/** Composes the same authorized projection, inspector and controls in the app and Storybook. */
export function WorkspaceCanvas({
  initial,
  projectLabel,
  provider,
  comparison,
  sessionAction,
  themeControl,
}: WorkspaceCanvasProps) {
  return (
    <ProjectionCanvas
      initial={initial}
      themeControl={themeControl}
      projectLabel={projectLabel}
      provider={provider}
      icons={projectionIcons}
      inspection={(context) => <WorkspaceInspection {...context} provider={provider} />}
      extraControls={
        <>
          {comparison && (
            <details
              open={comparison.open}
              onToggle={(event) => comparison.onToggle(event.currentTarget.open)}
            >
              <summary>Latest comparison</summary>
              <Button
                variant="outline"
                size="sm"
                onClick={() => comparison.onSelect(comparison.baseline)}
              >
                Before
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => comparison.onSelect(comparison.target)}
              >
                After
              </Button>
              {comparison.selected !== undefined && (
                <Button variant="outline" size="sm" onClick={() => comparison.onSelect(undefined)}>
                  Active map
                </Button>
              )}
            </details>
          )}
          {sessionAction}
        </>
      }
    />
  );
}
