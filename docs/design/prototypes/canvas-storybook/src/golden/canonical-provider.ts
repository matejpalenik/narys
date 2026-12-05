import saveAwait from '../../../../projection/contract/fixtures/save-await.scene.json';
import serviceCapabilities from '../../../../projection/contract/fixtures/service-capabilities.scene.json';
import skipCollapsed from '../../../../projection/contract/fixtures/skip-collapsed.scene.json';
import skipExpanded from '../../../../projection/contract/fixtures/skip-expanded.scene.json';
import saveBranch from '../../../../projection/golden/fixtures/save-branch.scene.json';
import inspections from '../../../../projection/inspector/fixtures/inspector-cases.json';
import {
  readScene,
  sameBinding,
  type SceneLocation,
} from '../../../../../../apps/narys/src/feature/architecture/ui/projection-canvas/contracts';
import { WorkspaceProjectionProvider } from '../../../../../../apps/narys/src/feature/architecture/ui/projection-canvas/workspace-provider';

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

export function canonicalLocation(key: keyof typeof fixtures, label: string): SceneLocation {
  const scene = readScene(fixtures[key]);
  return { label, sceneId: scene.sceneId, request: scene.request };
}

export function canonicalFixture() {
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
