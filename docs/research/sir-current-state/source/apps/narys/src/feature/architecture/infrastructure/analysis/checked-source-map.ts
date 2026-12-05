import { createHash } from 'node:crypto';
import type { SourceCodeRepositoryDescriptor } from '../../application/repository-reader';
import { RepositoryPath } from '../../domain/identity';
import {
  ObservationStatus,
  SourceElementKind,
  type ArchitectureElement,
  type ArchitectureRelationship,
  type Observation,
  type StartingMap,
} from '../../domain/observations';
import { SourceEvidenceSchema } from '../../view-contract';
import type {
  CallOwner,
  DirectCall,
  OwnerDeclaration,
  SourceRevision,
  SyntaxLocation,
} from './source-revision';

/** Identifies the workspace and repository used to publish checked source facts. */
export interface SourceMapIdentity {
  readonly repository: SourceCodeRepositoryDescriptor;
  readonly workspaceId: string;
  readonly selectedPath: string;
}

/** Names a bounded source claim independently of how it is drawn or inspected. */
interface SourceClaim {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly location?: SyntaxLocation;
  readonly uncertainty?: string;
  readonly status?: ObservationStatus;
  readonly subjectId?: string;
}

/** Projects checked syntax into one revision's evidence claims and graph. */
export class CheckedSourceMap {
  private readonly elements = new Map<string, ArchitectureElement>();
  private readonly relationships = new Map<string, ArchitectureRelationship>();
  private readonly observations = new Map<string, Observation>();

  constructor(
    private readonly identity: SourceMapIdentity,
    private readonly source: SourceRevision,
    private readonly ownerIds: ReadonlyMap<string, string>,
  ) {}

  /** Derives a bounded, stable identity without tying it to changing source offsets. */
  static id(prefix: string, ...parts: readonly string[]): string {
    const hash = createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 24);
    return `${prefix}-${hash}`;
  }

  /** Returns a graph element identity for the qualified declaring symbol. */
  static initialOwnerId(owner: CallOwner): string {
    return this.id('owner', owner.key);
  }

  /** Reads the continuity identity for the owner at this map's revision. */
  ownerId(owner: CallOwner): string {
    return this.ownerIds.get(owner.key) ?? CheckedSourceMap.initialOwnerId(owner);
  }

  /** Returns a stable identity for a call relation even when its owner has been renamed. */
  relationId(call: DirectCall): string {
    return CheckedSourceMap.id('calls', this.ownerId(call.owner), call.target);
  }

  /** Registers the declaration and its own evidence without requiring calls in its body. */
  addDeclaration(owner: OwnerDeclaration, claim: SourceClaim): Observation {
    const observation = this.addClaim(claim);
    if (observation.status === ObservationStatus.supported) {
      this.addOwner(owner, observation.id, 'Declares the named function in the pinned source.');
    }
    return observation;
  }

  /** Keeps a checked owner visible even when its behavior could not be resolved. */
  ensureDeclaration(owner: OwnerDeclaration): string | undefined {
    const id = this.ownerId(owner);
    if (this.elements.has(id)) return id;
    const claim = this.addDeclaration(owner, {
      id: CheckedSourceMap.id('declaration', id),
      title: 'Source declaration',
      description: `${owner.name}() is declared in the pinned source.`,
      location: owner.location,
    });
    return claim.status === ObservationStatus.supported ? id : undefined;
  }

  /** Registers a literal call and its own exact source alongside its declaring owner. */
  addCall(call: DirectCall): Observation | undefined {
    const relationId = this.relationId(call);
    const claimId = CheckedSourceMap.id('claim', relationId);
    const prior = this.observations.get(claimId);
    if (prior !== undefined) return prior;
    const claim = this.addClaim({
      id: claimId,
      title: 'Source call',
      description: `${call.owner.name}() calls ${call.target} in the pinned source.`,
      location: call.location,
    });
    if (claim.status === ObservationStatus.unconfirmed) return undefined;
    const sourceElementId = this.ownerId(call.owner);
    if (!this.elements.has(sourceElementId)) {
      this.addOwner(call.owner, claim.id, 'Owns the checked call in its function body.');
    }
    const targetElementId = this.callSymbolId(call);
    this.elements.set(targetElementId, {
      id: targetElementId,
      scopeId: 'root',
      name: call.target,
      kind: SourceElementKind.call,
      responsibility: 'Is the symbol called in the pinned source.',
      evidenceClaimId: claim.id,
    });
    this.addRelationship({
      id: relationId,
      scopeId: 'root',
      sourceElementId,
      targetElementId,
      kind: 'calls',
      evidenceClaimId: claim.id,
    });
    return claim;
  }

  /** Adds a checked edge only when both participants already have visible source elements. */
  connectDefault(call: DirectCall, implementation: CallOwner, claimId: string): void {
    this.addRelationship({
      id: CheckedSourceMap.id(
        'default',
        this.ownerId(call.owner),
        call.target,
        this.ownerId(implementation),
      ),
      scopeId: 'root',
      sourceElementId: this.callSymbolId(call),
      targetElementId: this.ownerId(implementation),
      kind: 'binds to default',
      evidenceClaimId: claimId,
    });
  }

  /** Connects a literal call to a checked implementation in the same class. */
  connectMethod(call: DirectCall, implementation: CallOwner, claimId: string): void {
    this.addRelationship({
      id: CheckedSourceMap.id(
        'method',
        this.ownerId(call.owner),
        call.target,
        this.ownerId(implementation),
      ),
      scopeId: 'root',
      sourceElementId: this.callSymbolId(call),
      targetElementId: this.ownerId(implementation),
      kind: 'declared method',
      evidenceClaimId: claimId,
    });
  }

  /** Stores the claim and exact excerpt, or retains an explicit unavailable-evidence state. */
  addClaim(input: SourceClaim): Observation {
    const point = input.location;
    const sourcePath = RepositoryPath.decode(point?.path);
    const content = point === undefined ? undefined : this.source.files.get(point.path)?.content;
    const evidence =
      point && sourcePath && content !== undefined
        ? SourceEvidenceSchema.safeParse({
            workspaceId: this.identity.workspaceId,
            scopeId: 'root',
            claimId: input.id,
            revision: this.source.revision,
            path: point.path,
            startLine: point.startLine,
            endLine: point.endLine,
            excerpt: content
              .split('\n')
              .slice(point.startLine - 1, point.endLine)
              .join('\n'),
            url: sourcePath.linkToGitHub({
              repositoryUrl: this.identity.repository.url,
              revision: this.source.revision,
              startLine: point.startLine,
              endLine: point.endLine,
            }),
          })
        : undefined;
    const status =
      evidence?.success === true
        ? (input.status ?? ObservationStatus.supported)
        : ObservationStatus.unconfirmed;
    const uncertainty =
      status === ObservationStatus.unconfirmed
        ? (input.uncertainty ??
          'Decisive source could not be established within the bounded check.')
        : input.uncertainty;
    const observation = {
      id: input.id,
      scopeId: 'root',
      title: input.title,
      description: input.description,
      status,
      ...(evidence?.success === true ? { evidence: evidence.data } : {}),
      ...(uncertainty === undefined ? {} : { uncertainty }),
      ...(status === ObservationStatus.unconfirmed &&
      input.subjectId !== undefined &&
      this.elements.has(input.subjectId)
        ? { subjectId: input.subjectId }
        : {}),
    };
    this.observations.set(observation.id, observation);
    return observation;
  }

  /** Reads a checked observation in this revision context. */
  claim(claimId: string): Observation | undefined {
    return this.observations.get(claimId);
  }

  /** Reads the exact claim generated for a checked call, when present. */
  callClaim(call: DirectCall): Observation | undefined {
    return this.observations.get(CheckedSourceMap.id('claim', this.relationId(call)));
  }

  /** Builds the immutable map for persistence and the authorized view. */
  snapshot(): StartingMap {
    return {
      workspaceId: this.identity.workspaceId,
      repositoryId: this.identity.repository.id,
      path: this.identity.selectedPath,
      commit: this.source.revision,
      scopes: [{ id: 'root', parentId: null, label: this.identity.selectedPath }],
      elements: [...this.elements.values()],
      relationships: [...this.relationships.values()],
      observations: [...this.observations.values()],
    };
  }

  private callSymbolId(call: DirectCall): string {
    return CheckedSourceMap.id('symbol', this.ownerId(call.owner), call.target);
  }

  private addOwner(owner: CallOwner, evidenceClaimId: string, responsibility: string): void {
    const id = this.ownerId(owner);
    this.elements.set(id, {
      id,
      scopeId: 'root',
      name: `${owner.name}()`,
      kind: owner.kind,
      responsibility,
      evidenceClaimId,
    });
  }

  private addRelationship(relationship: ArchitectureRelationship): void {
    if (
      this.elements.has(relationship.sourceElementId) &&
      this.elements.has(relationship.targetElementId)
    ) {
      this.relationships.set(relationship.id, relationship);
    }
  }
}
