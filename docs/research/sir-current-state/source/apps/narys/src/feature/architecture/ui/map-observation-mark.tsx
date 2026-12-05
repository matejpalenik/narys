import { CircleHelp, TriangleAlert } from 'lucide-react';
import { Button } from '../../../ui/primitives/button';
import { WorkspaceObservationStatus, type WorkspaceMapView } from '../view-contract';
import type { InspectClaim } from './canvas-inspection';

/** A projected status and claim ID from the visible revision. */
export type WorkspaceMapObservation = NonNullable<WorkspaceMapView['observations']>[number];

/** Supplies an observation's keyboard action independently of the subject's own evidence. */
interface MapObservationMarkProps {
  readonly observation: WorkspaceMapObservation;
  readonly scopeId: string;
  readonly selectedId: string | null;
  readonly subjectLabel?: string;
  readonly onInspect: InspectClaim;
}

/** Opens the claim behind an unconfirmed observation or possible divergence. */
export function MapObservationMark({
  observation,
  scopeId,
  selectedId,
  subjectLabel,
  onInspect,
}: MapObservationMarkProps) {
  const divergence = observation.status === WorkspaceObservationStatus.possibleDivergence;
  const label = divergence ? 'Possible divergence' : 'Unconfirmed observation';
  const Icon = divergence ? TriangleAlert : CircleHelp;
  const id = 'observation:' + observation.id;
  return (
    <Button
      type="button"
      className="narys-outline nodrag nopan"
      variant="outline"
      size="sm"
      aria-label={subjectLabel ? label + ': ' + subjectLabel : label}
      aria-pressed={selectedId === id}
      data-kind={divergence ? 'divergence' : 'unconfirmed'}
      data-map-control={id}
      onClick={(event) =>
        onInspect(
          { id, claimId: observation.id, scopeId: observation.scopeId ?? scopeId, label },
          event.currentTarget,
        )
      }
    >
      <Icon size={14} aria-hidden="true" />
      {subjectLabel && !divergence ? 'Unconfirmed' : label}
    </Button>
  );
}
