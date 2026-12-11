import 'server-only';

import { createWorkspaceRequestServices } from '@/feature/architecture/infrastructure/runtime/workspace-runtime';
import { SirReadEndpoint } from '@/feature/semantic-model/api/sir-read-endpoint';

export const workspaceReadEndpoint = new SirReadEndpoint({
  forRequest: createWorkspaceRequestServices,
});
