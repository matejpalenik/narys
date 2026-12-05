import { ArchitectureDisplayKind, SourceElementKind } from '../../domain/observations';
import { z } from 'zod';
import {
  ArchitectureWorkspace,
  type ConfigureWorkspaceState,
} from '../../domain/architecture-workspace';
import { ObservationViewSchema, SourceEvidenceSchema } from '../../view-contract';
import type { Observation, StartingMap } from '../../domain/observations';

const workspaceRowSchema = z.object({
  id: z.string(),
  repositoryId: z.string(),
  repositoryOwner: z.string(),
  repositoryName: z.string(),
  repositoryUrl: z.url(),
  selectedPath: z.string(),
  trackedBranch: z.string().nullable().optional(),
  initialRevision: z.string(),
  currentRevision: z.string().nullable(),
  configuredBy: z.string(),
  version: z.number().int().positive(),
  createdAt: z.number().int(),
});

const startingMapSchema = z.object({
  workspaceId: z.string(),
  repositoryId: z.string(),
  path: z.string(),
  commit: z.string().regex(/^[a-f0-9]{40}$/i),
  projectionRoot: z.string().optional(),
  findingCount: z.number().int().positive().optional(),
  scopes: z.array(z.object({ id: z.string(), parentId: z.string().nullable(), label: z.string() })),
  elements: z.array(
    z.object({
      id: z.string(),
      scopeId: z.string(),
      name: z.string(),
      kind: z.enum(SourceElementKind).optional(),
      presentation: z
        .object({
          kind: z.enum(ArchitectureDisplayKind),
          technology: z.string().min(1).max(120).optional(),
        })
        .optional(),
      responsibility: z.string(),
      evidenceClaimId: z.string(),
      expandableScopeId: z.string().optional(),
    }),
  ),
  relationships: z.array(
    z.object({
      id: z.string(),
      scopeId: z.string(),
      sourceElementId: z.string(),
      targetElementId: z.string(),
      kind: z.string(),
      evidenceClaimId: z.string(),
      evidenceScopeId: z.string().optional(),
      sourceGroupElementId: z.string().optional(),
      targetGroupElementId: z.string().optional(),
    }),
  ),
  observations: z.array(z.unknown()),
});

function decodeObservation(input: unknown): Observation {
  const parsed = ObservationViewSchema.parse(input);
  return {
    id: parsed.id,
    scopeId: parsed.scopeId,
    title: parsed.title,
    description: parsed.description,
    status: parsed.status,
    ...(parsed.evidence === undefined ? {} : { evidence: parsed.evidence }),
    ...(parsed.targetEvidence === undefined ? {} : { targetEvidence: parsed.targetEvidence }),
    ...(parsed.additionalEvidence === undefined
      ? {}
      : { additionalEvidence: parsed.additionalEvidence }),
    ...(parsed.uncertainty === undefined ? {} : { uncertainty: parsed.uncertainty }),
    ...(parsed.subjectId === undefined ? {} : { subjectId: parsed.subjectId }),
  };
}

function decodeMap(input: unknown): StartingMap {
  const parsed = startingMapSchema.parse(input);
  return { ...parsed, observations: parsed.observations.map(decodeObservation) };
}

export interface LoadedArchitectureRecord {
  readonly aggregate: ArchitectureWorkspace;
  readonly version: number;
}

/** Reconstitutes a workspace and its immutable map without exposing SQLite shapes to the domain. */
export class WorkspacePersistenceMapperSqlite {
  private constructor() {}

  /** Validates the selected workspace row and its optional complete publication. */
  static decodeStartingMap(input: unknown): StartingMap {
    return decodeMap(input);
  }

  static toLoadedArchitecture(row: unknown, publication: unknown): LoadedArchitectureRecord {
    const persisted = workspaceRowSchema.parse(row);
    let map: StartingMap | undefined;
    if (persisted.currentRevision !== null) {
      const decoded = decodeMap(publication);
      if (decoded.workspaceId !== persisted.id || decoded.commit !== persisted.currentRevision) {
        throw new Error('Persisted map revision does not match its workspace pointer.');
      }
      for (const observation of decoded.observations) {
        if (observation.status === 'supported' && observation.evidence !== undefined) {
          SourceEvidenceSchema.parse(observation.evidence);
        }
      }
      map = decoded;
    }
    const state: ConfigureWorkspaceState = {
      id: persisted.id,
      repositoryId: persisted.repositoryId,
      repositoryOwner: persisted.repositoryOwner,
      repositoryName: persisted.repositoryName,
      repositoryUrl: persisted.repositoryUrl,
      path: persisted.selectedPath,
      ...(persisted.trackedBranch ? { trackedBranch: persisted.trackedBranch } : {}),
      initialRevision: persisted.initialRevision,
      configuredBy: persisted.configuredBy,
    };
    const aggregate = ArchitectureWorkspace.restore(state, map);
    if (aggregate === undefined) throw new Error('Persisted Architecture Workspace is invalid.');
    return { aggregate, version: persisted.version };
  }
}
