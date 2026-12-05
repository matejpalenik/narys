import type { ArchitectureWorkspace } from '../domain/architecture-workspace';
import type { StartingMap } from '../domain/observations';
import type { SourceCodeRepositoryDescriptor } from './repository-reader';
import type { AccessGrant } from './workspace-access';
import type { WorkspaceQuery, WorkspaceReadResult } from '../view-contract';

export interface LoadedArchitecture {
  readonly aggregate: ArchitectureWorkspace;
  readonly version: number;
}

/** Loads the workspace aggregate and its persistence version by identity. */
export interface WorkspaceRepository {
  load(workspaceId: string): LoadedArchitecture | undefined;
}

export interface SaveWorkspaceConfiguration {
  readonly aggregate: ArchitectureWorkspace;
  readonly expectedVersion: number;
  readonly actor: AccessGrant;
}

export interface AnalysisLease {
  readonly id: string;
  readonly workspaceId: string;
  readonly repositoryId: string;
  readonly path: string;
  readonly revision: string;
  readonly token: string;
  readonly attempt: number;
}

export interface JobFailure {
  readonly message: 'analysis-unavailable';
  readonly retryAt: number;
}

export interface AnalysisJobs {
  leaseDue(now: number, workspaceId?: string): AnalysisLease | undefined;
  recordFailure(input: {
    readonly lease: AnalysisLease;
    readonly outcome: JobFailure;
  }): 'recorded' | 'lease-lost';
}

/** Binds the proposed starting map to the current durable version and worker lease. */
export interface CommitWorkspacePublication {
  readonly transition: StartingMap;
  readonly expectedVersion: number;
  readonly lease: AnalysisLease;
}

/** Atomically saves setup with its first job or a complete publication with job outcome. */
export interface WorkspacePublicationWriter {
  saveConfiguration(input: SaveWorkspaceConfiguration): 'saved' | 'conflict' | 'denied';
  commitPublication(input: CommitWorkspacePublication): 'saved' | 'conflict' | 'lease-lost';
}

export interface AnalysisContext {
  readonly repository: SourceCodeRepositoryDescriptor;
  readonly aggregate: ArchitectureWorkspace;
  readonly version: number;
}

/** Reads the workspace and setup state for a leased analysis decision. */
export interface AnalysisReadPort {
  loadWorkspace(lease: AnalysisLease): AnalysisContext | undefined;
}

/** Carries the authorized scope and the exact requested view into the SQLite read snapshot. */
export interface ReadAuthorizedWorkspaceView {
  readonly access: AccessGrant;
  readonly query: WorkspaceQuery;
}

/** Resolves private projections only while the local session and role remain valid. */
export interface WorkspaceReadPort {
  repositoryForAccess(workspaceId: string): string | undefined;
  read(input: ReadAuthorizedWorkspaceView): WorkspaceReadResult | undefined;
}
