import saveAwait from '@narys/projection/fixtures/contract/save-await.scene.json';
import serviceCapabilities from '@narys/projection/fixtures/contract/service-capabilities.scene.json';
import skipCollapsed from '@narys/projection/fixtures/contract/skip-collapsed.scene.json';
import skipExpanded from '@narys/projection/fixtures/contract/skip-expanded.scene.json';
import saveBranch from '@narys/projection/fixtures/golden/save-branch.scene.json';
import inspections from '@narys/projection/fixtures/inspector-cases.json';
import type { ProjectionRequest } from '@narys/projection/model';
import {
  readLegacyScene,
  sameBinding,
  type SceneLocation,
} from '@narys/ui/legacy/workspace/projection-canvas/contracts';
import { WorkspaceProjectionProvider } from '@narys/ui/legacy/workspace/projection-canvas/workspace-provider';

const fixtures = {
  'save-await': saveAwait,
  'save-branch': saveBranch,
  'service-capabilities': serviceCapabilities,
  'skip-collapsed': skipCollapsed,
  'skip-expanded': skipExpanded,
};

const recordEvidence = inspections['record-evidence'];
const claimSource = inspections['claim-source'];
const citation = recordEvidence.request.citation;
const page = { ...recordEvidence.request.page, limit: 20 };

// The record and support citations in this fixture name the same pinned source span.
if (
  recordEvidence.response.page.totalKnown !== recordEvidence.response.page.entries.length ||
  !recordEvidence.response.page.entries.some((entry) =>
    sameBinding(entry, claimSource.response.data.location),
  )
)
  throw new Error('The saved invocation record citation must list the pinned source span.');

const inspectionCases = [
  ...Object.values(inspections),
  {
    request: { ...recordEvidence.request, page },
    response: { ...recordEvidence.response, page: { ...recordEvidence.response.page, ...page } },
  },
  {
    request: { ...claimSource.request, citation },
    response: { ...claimSource.response, citation },
  },
];

class RecordedProjection {
  private constructor() {}

  public static canonicalLocation(
    this: void,
    key: keyof typeof fixtures,
    label: string,
  ): SceneLocation<ProjectionRequest> {
    const scene = readLegacyScene(fixtures[key]);
    return { label, sceneId: scene.sceneId, request: scene.request };
  }

  public static canonicalFixture(this: void): WorkspaceProjectionProvider {
    return new WorkspaceProjectionProvider('storybook-fixture', async (input, init) => {
      init?.signal?.throwIfAborted();
      if (init?.method !== 'POST' || typeof init.body !== 'string') {
        return new Response(null, { status: 405 });
      }
      const request: unknown = JSON.parse(init.body);
      if (input === '/api/workspaces/storybook-fixture/projection') {
        const scene = Object.values(fixtures).find((fixture) =>
          sameBinding(request, fixture.request),
        );
        if (scene) return Response.json(scene);
      }
      if (input === '/api/workspaces/storybook-fixture/inspector') {
        const inspection = inspectionCases.find((fixture) => sameBinding(request, fixture.request));
        if (inspection) return Response.json(inspection.response);
      }
      return new Response(null, { status: 404 });
    });
  }
}

export const canonicalLocation = RecordedProjection.canonicalLocation;
export const canonicalFixture = RecordedProjection.canonicalFixture;
