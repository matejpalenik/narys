import type { ProjectionWire } from '@narys/projection/wire';
import type { StructureReadControl } from '@narys/projection/structural-projection-read';
import type {
  AccessGrant,
  GuestWorkspaceGrant,
  ReadRepositoryAt,
  WorkspaceAccessPort,
  WorkspacePublication,
} from '@narys/shared/architecture';

import type { PinnedFilesPage, PinnedFilesRequest } from '../../../architecture';
import type { SirWorkspaceReads } from './sir-workspace-reads';

/** Runs read authorization and retrieves exact source bytes under one request's credential. */
export interface ScopedWorkspaceBackend {
  authorize(repositoryId: string, control: StructureReadControl): Promise<number | undefined>;
  readEvidenceAt(input: ReadRepositoryAt, maxBytes: number): Promise<Uint8Array | undefined>;
}

interface WorkspaceEvidenceReader {
  readEvidenceAt(input: ReadRepositoryAt, maxBytes?: number): Promise<Uint8Array | undefined>;
}

/** Request-local authorization and the operations used by the SIR HTTP interface. */
export interface WorkspaceReadServices {
  readonly workspaceId: string | undefined;
  readonly repositoryId: string | undefined;
  readonly targetSaved: boolean;
  readonly session: { readonly sessionId: string } | undefined;
  readonly access: WorkspaceAccessPort;
  readonly repository: WorkspaceEvidenceReader;
  readonly publication: Pick<WorkspacePublication, 'authorize'>;
  readonly canonicalWire: Pick<ProjectionWire, 'projectionRequest' | 'inspectorRequest'>;
  readonly canonicalReads: Pick<
    SirWorkspaceReads,
    | 'architectureComparison'
    | 'architectureComparisonSide'
    | 'authorizeExactSnapshot'
    | 'comparisons'
    | 'initial'
    | 'initialStatus'
    | 'overview'
    | 'inspect'
    | 'inspectScoped'
    | 'project'
    | 'projectComparisonSide'
    | 'projectScoped'
    | 'scopedStructureEnabled'
  >;
  readonly prepareScopedWorkspace: (
    grant: AccessGrant | GuestWorkspaceGrant,
    control: StructureReadControl,
  ) => Promise<ScopedWorkspaceBackend>;
  readonly files: (
    grant: AccessGrant,
    input: PinnedFilesRequest,
  ) => Promise<PinnedFilesPage | undefined>;
}

export interface WorkspaceReadServicesSource {
  forRequest(headers: Headers): Promise<WorkspaceReadServices>;
}
