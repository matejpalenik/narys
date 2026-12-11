'use client';

import {
  CanonicalWorkspace,
  type CanonicalWorkspaceProps,
} from '@narys/ui/legacy/workspace/projection-canvas/CanonicalWorkspace';
import { RepositoryPickerWorkspace } from '@narys/ui/legacy/workspace/repository-picker-workspace';
import { useRouter } from 'next/navigation';
import { createElement } from 'react';
import { WorkspaceSetupClient } from '@/feature/architecture/browser/workspace-setup-client';

export function CanonicalWorkspaceScreen(props: CanonicalWorkspaceProps) {
  const router = useRouter();
  return createElement(CanonicalWorkspace, {
    ...props,
    setupClient: WorkspaceSetupClient,
    onConfigured: () => router.refresh(),
  });
}

export function RepositoryPickerScreen({ workspaceId }: { readonly workspaceId: string }) {
  const router = useRouter();
  return createElement(RepositoryPickerWorkspace, {
    workspaceId,
    setupClient: WorkspaceSetupClient,
    onConfigured: () => router.refresh(),
  });
}
