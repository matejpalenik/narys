import type { ArchitectureMap, MapInspection } from '@narys/ui/components/architecture-map';
import type { ScopedInspectorResponse } from '@narys/projection/scoped-model';
import type { ComponentProps } from 'react';
import { inspections, mapResponses, service } from './map.generated';
import { historicalInspections, historicalResponses } from './missing-flow.generated';
import { sources } from './source.generated';

export type ReadSource = ComponentProps<typeof ArchitectureMap>['readSource'];
const responses: readonly Extract<ScopedInspectorResponse, { section: 'source' }>[] = [
  ...mapResponses,
  ...historicalResponses,
];
export const replay: ReadSource = async (request, signal) => {
  signal.throwIfAborted();
  const response = responses.find(
    (r) =>
      r.snapshotId === request.snapshotId &&
      r.schemaVersion === request.schemaVersion &&
      r.sceneId === request.sceneId &&
      r.selection.kind === request.selection.kind &&
      r.citation.kind === 'record' &&
      request.citation.kind === 'record' &&
      r.citation.recordId === request.citation.recordId &&
      r.contributionId === request.contributionId &&
      r.selection.id === request.selection.id &&
      r.data.location.id === request.evidenceId,
  );
  if (!response) throw Error('Unrecorded TaskBoard source request');
  return response.data.location.id === sources.invocation.location.id
    ? { ...response, data: sources.invocation }
    : response;
};

const byNode: Readonly<Partial<Record<string, MapInspection>>> = {
  ...inspections,
  ...historicalInspections,
};
export function inspectionFor(id: string, open: ReadonlySet<string>) {
  if (id !== service.transferId && id !== service.saveId) return byNode[id];
  const depth = !open.has(service.loopId)
    ? 'collapsed'
    : open.has(service.guardId)
      ? 'decision'
      : 'expanded';
  // The single-step branch always displays its invocation. Use the exact
  // inspected scene containing that step at the current loop depth.
  const scope = service[depth].open;
  return (id === service.transferId ? scope.transfer : scope.save) ?? undefined;
}
