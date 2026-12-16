import { Button } from '@narys/ui/components/button';
import type { layoutArchitectureMap } from '@narys/ui/lib/architecture-map-layout';
import { ArrowRight } from 'lucide-react';
import type { InvestigationScene } from '../../fixtures/projection/callers';
import { inlineChoices } from '../../fixtures/projection/inline-branches';
import {
  study,
  handlers,
  mayEdit,
  overview,
  accessView,
  dataOverview,
  initialTable,
  workflowAccess,
  branches,
} from '../../fixtures/taskboard/investigation';
import { service } from '../../fixtures/taskboard/map.generated';
import { fixtureLink } from '../../fixtures/taskboard/source-link';

import { InvestigationMap } from './investigation-map';
function layoutWorkflow(
  scene: InvestigationScene,
  layout: ReturnType<typeof layoutArchitectureMap>,
) {
  // Only one storage boundary is in view. Keep it close to the service,
  // retaining the original database endpoint even with its table expanded.
  const store = scene.data.columns[2][0];
  const boundary = store && layout.visible.get(store.node.id);
  if (boundary && boundary.x > 0) {
    const shrink = Math.max(0, boundary.width - 224);
    for (const node of layout.nodes) {
      const position = layout.visible.get(node.id);
      if (!position || position.column !== 2) continue;
      position.x -= 100;
      position.width -= shrink;
      node.width = position.width;
      node.measured = { ...node.measured, width: position.width };
      if (!position.parent) node.position.x = position.x;
    }
    for (const edge of layout.edges) {
      if (edge.target === store.node.id && edge.data?.lane) {
        edge.data.lane.startX -= 60;
        edge.data.lane.endX -= 100;
      }
    }
  }
}

const details = new Map<string, string>([[service.saveId, 'saveAll']]);
const branchOverview: InvestigationScene = {
  ...overview,
  title: 'Follow a branch',
  hint: 'Select a branch label to follow its path. Use the chevron to reveal hidden steps.',
  open: overview.data.columns[2].map((item) => item.node.id),
};
const firstSwitch = [...inlineChoices(overview.data, branches, study.inspectionFor).values()].find(
  (choice) => choice.item.node.kind === 'Selection',
);

export function Investigation({
  data = false,
  workflow = false,
  branch = false,
  isolated = false,
}: {
  data?: boolean;
  workflow?: boolean;
  branch?: boolean;
  isolated?: boolean;
}) {
  return (
    <InvestigationMap
      title="TaskBoard"
      initial={branch || isolated || workflow ? undefined : data ? initialTable : mayEdit}
      initialChoice={branch ? firstSwitch?.item.node.id : undefined}
      overview={
        isolated
          ? branches.initial
          : branch
            ? branchOverview
            : workflow
              ? workflowAccess.initial
              : data
                ? dataOverview
                : overview
      }
      branches={branches}
      workflowAccess={workflowAccess}
      views={study}
      workflows={handlers}
      layoutWorkflow={layoutWorkflow}
      resolveGitHubLink={fixtureLink}
      access={accessView}
      details={details}
      workflowDisclosure={(scene) =>
        scene.method === 'PATCH' ? 'Partial loop coverage · Iterator cleanup omitted' : undefined
      }
      workflowHeader={(scene, open, reset) =>
        scene.method === 'PATCH' && open.has(service.loopId) ? (
          <Button
            variant="link"
            className="h-5 px-0 text-sm"
            onClick={() => reset(service.afterId)}
          >
            Return to the save decision <ArrowRight aria-hidden="true" />
          </Button>
        ) : undefined
      }
    />
  );
}
