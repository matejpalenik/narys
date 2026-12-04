import { createHash, randomUUID } from 'node:crypto';
import { and, eq, gt, or, sql } from 'drizzle-orm';
import type {
  ExtractionLease,
  ExtractionProtocol,
  ResolvedBinding,
} from '../../application/extraction-ports';
import type {
  MappingCompositionCheckpoint,
  MappingJoinMatch,
} from '../../application/mapping-composition';
import type { ArtifactDigest } from '../../application/repository-analysis';
import { checkedObservationPreview } from '../../application/extraction-admission';
import { AnalysisScopeStatus, OnboardingMode } from '../../domain/repository-analysis';
import type {
  ArchitectureElement,
  ArchitectureRelationship,
  ArchitectureScope,
  ComponentPathStep,
  Observation,
  StartingMap,
} from '../../domain/observations';
import type { NarysDatabase, NarysTransaction } from '../adapters/sqlite/database-sqlite';
import {
  architectureWorkspace,
  repositoryExtraction,
  repositoryExtractionInvestigation,
  repositoryMappingComposition,
  repositoryMappingEndpoint,
  repositoryMappingFact,
  repositoryMappingProject,
  repositoryMappingRegion,
  repositoryMappingWork,
  repositoryMappingGap,
  repositoryCoverageEntry,
  repositoryMapClaim,
  repositoryMapPage,
  repositoryMapPublication,
} from '../adapters/sqlite/schema-sqlite';

const facts = repositoryMappingFact;
const endpoints = repositoryMappingEndpoint;
const progress = repositoryMappingComposition;
const investigations = repositoryExtractionInvestigation;
const pageSize = 48;
type Fact = typeof facts.$inferSelect;
type FactKind = Fact['kind'];

function digest(data: unknown): ArtifactDigest {
  return createHash('sha256').update(JSON.stringify(data)).digest('hex') as ArtifactDigest;
}

function isScope(value: Fact['payload']): value is ArchitectureScope {
  return 'parentId' in value;
}
function isElement(value: Fact['payload']): value is ArchitectureElement {
  return 'responsibility' in value;
}
function isEdge(value: Fact['payload']): value is ArchitectureRelationship {
  return 'sourceElementId' in value;
}
function isClaim(value: Fact['payload']): value is Observation {
  return 'status' in value;
}

/** Builds one invisible generation by advancing persisted canonical fact and projection cursors. */
export class SqliteMappingComposition {
  constructor(
    private readonly db: NarysDatabase,
    private readonly current: (tx: NarysTransaction, lease: ExtractionLease) => boolean,
  ) {}

  /** Reads at most one checked fragment or binding pair before the fenced transaction. */
  async advance(
    lease: ExtractionLease,
    protocol: ExtractionProtocol,
    now: number,
    signal: AbortSignal,
  ): Promise<void> {
    const { run } = lease.indexed;
    const runId = run.runId;
    const checkpoint =
      this.db
        .select({ value: progress.checkpoint })
        .from(progress)
        .where(eq(progress.runId, runId))
        .get()?.value ??
      ({
        phase: 'receipts',
        project: '',
        ordinal: -1,
        coverage: digest([runId, run.source.commit, lease.indexed.inventory, lease.indexed.index]),
      } satisfies MappingCompositionCheckpoint);

    if (checkpoint.phase === 'receipts') {
      const row = this.db
        .select()
        .from(investigations)
        .where(
          and(
            eq(investigations.runId, runId),
            or(
              gt(investigations.projectScopeId, checkpoint.project),
              and(
                eq(investigations.projectScopeId, checkpoint.project),
                gt(investigations.ordinal, checkpoint.ordinal),
              ),
            ),
          ),
        )
        .orderBy(investigations.projectScopeId, investigations.ordinal)
        .limit(1)
        .get();
      const map = row?.outcome.records
        ? await protocol.readFragment?.(lease.indexed, row.outcome.records)
        : undefined;
      signal.throwIfAborted();
      this.write(lease, now, (tx) => {
        if (!row) {
          this.fact(tx, runId, 'scope', '', { id: 'root', label: 'Repository', parentId: null });
          return {
            phase: 'joins',
            after: '',
            targetPath: 0,
            targetAfter: '',
            coverage: checkpoint.coverage,
          };
        }
        if (map) {
          this.importMap(tx, runId, map);
          const attempt = row.outcome.attempt;
          if (attempt)
            for (const evidence of map.crossProjectEvidence ?? []) {
              const span = evidence.kind === 'invocation' ? evidence.call : evidence.declaration;
              tx.insert(endpoints)
                .values({
                  runId,
                  kind: evidence.kind,
                  path: span.path,
                  id: digest([attempt.attemptId, evidence]),
                  record: { attempt, evidence: [evidence] },
                })
                .onConflictDoNothing()
                .run();
            }
        }
        return {
          phase: 'receipts',
          project: row.projectScopeId,
          ordinal: row.ordinal,
          coverage: digest([checkpoint.coverage, row.id, row.outcome]),
        };
      });
      return;
    }
    if (checkpoint.phase === 'joins') {
      await this.advanceJoin(lease, protocol, checkpoint, now, signal);
      return;
    }
    this.write(lease, now, (tx) => this.project(tx, lease, checkpoint, now));
  }

  private write(
    lease: ExtractionLease,
    now: number,
    apply: (tx: NarysTransaction) => MappingCompositionCheckpoint | null,
  ): void {
    this.db.transaction(
      (tx) => {
        if (!this.current(tx, lease)) return;
        const next = apply(tx);
        if (next)
          tx.insert(progress)
            .values({ runId: lease.indexed.run.runId, checkpoint: next })
            .onConflictDoUpdate({ target: progress.runId, set: { checkpoint: next } })
            .run();
        tx.update(repositoryExtraction)
          .set({
            nextAttemptAt: now,
            leaseToken: null,
            leaseExpiresAt: null,
          })
          .where(eq(repositoryExtraction.runId, lease.indexed.run.runId))
          .run();
      },
      { behavior: 'immediate' },
    );
  }

  private async advanceJoin(
    lease: ExtractionLease,
    protocol: ExtractionProtocol,
    checkpoint: Extract<MappingCompositionCheckpoint, { phase: 'joins' }>,
    now: number,
    signal: AbortSignal,
  ): Promise<void> {
    const runId = lease.indexed.run.runId;
    const caller = this.db
      .select()
      .from(endpoints)
      .where(
        and(
          eq(endpoints.runId, runId),
          eq(endpoints.kind, 'invocation'),
          gt(endpoints.id, checkpoint.after),
        ),
      )
      .orderBy(endpoints.id)
      .limit(1)
      .get();
    if (!caller) {
      this.write(lease, now, () => ({ phase: 'groups', after: '', coverage: checkpoint.coverage }));
      return;
    }
    const paths = (await protocol.joinTargets?.(lease.indexed, caller.record)) ?? [];
    const path = paths[checkpoint.targetPath];
    const target =
      path === undefined
        ? undefined
        : this.db
            .select()
            .from(endpoints)
            .where(
              and(
                eq(endpoints.runId, runId),
                eq(endpoints.kind, 'declaration'),
                eq(endpoints.path, path),
                gt(endpoints.id, checkpoint.targetAfter),
              ),
            )
            .orderBy(endpoints.id)
            .limit(1)
            .get();
    if (path === undefined) {
      this.write(lease, now, (tx) => {
        const match = checkpoint.match;
        if (match) {
          this.importMap(tx, runId, match.map);
          tx.update(facts)
            .set({ binding: match.binding })
            .where(
              and(
                eq(facts.runId, runId),
                eq(facts.kind, 'edge'),
                eq(facts.id, match.binding.relationshipId),
              ),
            )
            .run();
        }
        return {
          phase: 'joins',
          after: caller.id,
          targetPath: 0,
          targetAfter: '',
          coverage: checkpoint.coverage,
        };
      });
      return;
    }
    let match = checkpoint.match;
    if (target && match !== null) {
      const joined = await protocol.joinFragments?.(
        lease.indexed,
        [caller.record, target.record],
        signal,
      );
      const binding = joined?.resolvedBindings[0];
      if (binding && joined?.map) {
        const candidate = { binding, map: joined.map } satisfies MappingJoinMatch;
        match = match && match.binding.relationshipId !== binding.relationshipId ? null : candidate;
      }
    }
    signal.throwIfAborted();
    this.write(lease, now, () => ({
      ...checkpoint,
      targetPath: target ? checkpoint.targetPath : checkpoint.targetPath + 1,
      targetAfter: target?.id ?? '',
      ...(match !== undefined && { match }),
    }));
  }

  private project(
    tx: NarysTransaction,
    lease: ExtractionLease,
    checkpoint: Exclude<MappingCompositionCheckpoint, { phase: 'receipts' | 'joins' }>,
    now: number,
  ): MappingCompositionCheckpoint | null {
    const { run } = lease.indexed;
    const runId = run.runId;
    const { coverage } = checkpoint;
    switch (checkpoint.phase) {
      case 'groups': {
        const scopes = this.rows(tx, runId, 'scope', checkpoint.after);
        for (const { payload: scope } of scopes) {
          if (!isScope(scope) || scope.parentId !== 'root' || this.group(tx, runId, scope.id))
            continue;
          const [finding] = this.rows(tx, runId, 'claim', '', scope.id);
          if (!finding || !isClaim(finding.payload)) continue;
          this.fact(tx, runId, 'element', 'root', {
            id: `group-${scope.id}`,
            scopeId: 'root',
            name: scope.label,
            expandableScopeId: scope.id,
            responsibility: 'Verified findings in this project.',
            evidenceClaimId: finding.id,
          });
        }
        const last = scopes.at(-1);
        return last
          ? { phase: 'groups', after: last.id, coverage }
          : { phase: 'edges', after: '', coverage };
      }
      case 'edges': {
        const edges = this.rows(tx, runId, 'edge', checkpoint.after);
        let reconciled = coverage;
        for (const { payload: edge, binding } of edges) {
          if (!isEdge(edge)) throw new Error('Checked graph edge changed shape.');
          const left = this.entry(tx, runId, 'element', edge.sourceElementId);
          const right = this.entry(tx, runId, 'element', edge.targetElementId);
          const claim = this.entry(tx, runId, 'claim', edge.evidenceClaimId);
          const scope = this.entry(tx, runId, 'scope', edge.scopeId);
          const sourcePath =
            left && isElement(left) ? this.endpointPath(tx, runId, left) : undefined;
          const targetPath =
            right && isElement(right) ? this.endpointPath(tx, runId, right) : undefined;
          const from = sourcePath?.[0]?.elementId;
          const to = targetPath?.[0]?.elementId;
          const single = run.onboardingMode === OnboardingMode.SingleSession;
          if (
            !left ||
            !right ||
            !claim ||
            !isClaim(claim) ||
            claim.scopeId !== (edge.evidenceScopeId ?? edge.scopeId) ||
            !scope ||
            ((single || edge.scopeId === 'root') && (!from || !to))
          ) {
            tx.delete(facts)
              .where(and(eq(facts.runId, runId), eq(facts.kind, 'edge'), eq(facts.id, edge.id)))
              .run();
            continue;
          }
          if (single && sourcePath && targetPath && isElement(right)) {
            let owner = 'root';
            for (const [index, step] of sourcePath.entries()) {
              if (step.scopeId !== targetPath[index]?.scopeId) break;
              owner = step.scopeId;
            }
            this.fact(tx, runId, 'edge', owner, {
              ...edge,
              scopeId: owner,
              evidenceScopeId: edge.evidenceScopeId ?? edge.scopeId,
              endpointPaths: { sourcePath, targetPath, targetName: right.name },
            });
          } else if (edge.scopeId === 'root' && from && to) {
            this.fact(tx, runId, 'edge', edge.scopeId, {
              ...edge,
              sourceGroupElementId: from,
              targetGroupElementId: to,
            });
          }
          if (binding) {
            this.clearBinding(tx, runId, binding);
            reconciled = digest([reconciled, binding]);
          }
        }
        const last = edges.at(-1);
        return last
          ? { phase: 'edges', after: last.id, coverage: reconciled }
          : {
              phase: 'digest',
              kind: '',
              after: '',
              coverage: reconciled,
              graph: digest([runId, run.source.commit]),
              findings: 0,
            };
      }
      case 'digest': {
        const rows = tx
          .select()
          .from(facts)
          .where(
            and(
              eq(facts.runId, runId),
              or(
                sql`${facts.kind} > ${checkpoint.kind}`,
                and(sql`${facts.kind} = ${checkpoint.kind}`, gt(facts.id, checkpoint.after)),
              ),
            ),
          )
          .orderBy(facts.kind, facts.id)
          .limit(pageSize)
          .all();
        const last = rows.at(-1);
        if (!last)
          return {
            phase: 'pages',
            graph: checkpoint.graph,
            coverage,
            findings: checkpoint.findings,
            scope: '',
            cursor: '',
            element: '',
            edge: '',
          };
        return {
          ...checkpoint,
          kind: last.kind,
          after: last.id,
          graph: rows.reduce(
            (hash, row) => digest([hash, row.kind, row.payload]),
            checkpoint.graph,
          ),
          findings:
            checkpoint.findings +
            rows.filter(({ payload }) => isClaim(payload) && payload.status === 'supported').length,
        };
      }
      case 'pages': {
        const scope = checkpoint.cursor
          ? this.entry(tx, runId, 'scope', checkpoint.scope)
          : this.rows(tx, runId, 'scope', checkpoint.scope)[0]?.payload;
        if (!scope)
          return {
            phase: 'claims',
            graph: checkpoint.graph,
            coverage,
            findings: checkpoint.findings,
            after: '',
          };
        if (!isScope(scope)) throw new Error('Checked graph scope changed shape.');
        const elements = this.rows(tx, runId, 'element', checkpoint.element, scope.id);
        const edges = this.rows(tx, runId, 'edge', checkpoint.edge, scope.id);
        const element = elements.at(-1)?.id ?? checkpoint.element;
        const edge = edges.at(-1)?.id ?? checkpoint.edge;
        const cursor =
          elements.length === pageSize || edges.length === pageSize
            ? digest([checkpoint.graph, scope.id, element, edge])
            : '';
        const nodes = elements.map(({ payload }) => payload).filter(isElement);
        const children = nodes.flatMap(({ expandableScopeId }) => {
          const child = expandableScopeId && this.entry(tx, runId, 'scope', expandableScopeId);
          return child && isScope(child) ? [child] : [];
        });
        tx.insert(repositoryMapPage)
          .values({
            runId,
            graph: checkpoint.graph,
            scopeId: scope.id,
            cursor: checkpoint.cursor,
            nextCursor: cursor || null,
            payload: {
              ...this.descriptor(lease, checkpoint.findings),
              scopes: [scope, ...children],
              elements: nodes,
              relationships: edges.map(({ payload }) => payload).filter(isEdge),
            },
          })
          .run();
        return {
          ...checkpoint,
          scope: scope.id,
          cursor,
          element: cursor ? element : '',
          edge: cursor ? edge : '',
        };
      }
      case 'claims': {
        const rows = this.rows(tx, runId, 'claim', checkpoint.after);
        for (const row of rows) {
          if (!isClaim(row.payload)) throw new Error('Checked graph claim changed shape.');
          tx.insert(repositoryMapClaim)
            .values({
              runId,
              graph: checkpoint.graph,
              scopeId: row.scopeId,
              claimId: row.id,
              observation: row.payload,
            })
            .run();
        }
        const last = rows.at(-1);
        return last
          ? { ...checkpoint, after: last.id }
          : {
              phase: 'sealed',
              graph: checkpoint.graph,
              coverage,
              findings: checkpoint.findings,
            };
      }
      case 'sealed': {
        const regions = repositoryMappingRegion;
        const work = repositoryMappingWork;
        const pending = tx
          .select({ path: regions.path })
          .from(regions)
          .where(and(eq(regions.runId, runId), eq(regions.disposition, 'pending')))
          .limit(1)
          .get();
        const supporting = tx
          .select({ key: work.key })
          .from(work)
          .where(and(eq(work.runId, runId), eq(work.pending, true)))
          .limit(1)
          .get();
        if (lease.mapping?.cursor !== null || pending || supporting)
          throw new Error('Pending region or binding work cannot be published.');
        const publicationId = checkpoint.findings === 0 ? null : randomUUID();
        if (publicationId) {
          tx.insert(repositoryMapPublication)
            .values({
              id: publicationId,
              runId,
              commit: run.source.commit,
              graphDigest: checkpoint.graph,
              coverageDigest: coverage,
              payload: this.descriptor(lease, checkpoint.findings),
              createdAt: now,
            })
            .run();
          tx.update(architectureWorkspace)
            .set({
              currentRevision: run.source.commit,
              version: lease.workspaceVersion + 1,
            })
            .where(eq(architectureWorkspace.id, run.workspaceId))
            .run();
        }
        tx.update(repositoryExtraction)
          .set({ publicationId, completedAt: now })
          .where(eq(repositoryExtraction.runId, runId))
          .run();
        return null;
      }
    }
  }

  private clearBinding(tx: NarysTransaction, runId: string, binding: ResolvedBinding): void {
    tx.delete(repositoryCoverageEntry)
      .where(
        and(
          eq(repositoryCoverageEntry.runId, runId),
          eq(repositoryCoverageEntry.groupId, `binding-${binding.key}`),
          eq(repositoryCoverageEntry.path, binding.path),
        ),
      )
      .run();
    const projects = repositoryMappingProject;
    const key = and(eq(projects.runId, runId), eq(projects.id, binding.projectScopeId));
    const project = tx.select().from(projects).where(key).get();
    const gap = repositoryMappingGap;
    const coverage = repositoryCoverageEntry;
    const remaining = tx
      .select({ reason: gap.reason })
      .from(gap)
      .where(
        and(
          eq(gap.runId, runId),
          eq(gap.projectId, binding.projectScopeId),
          sql`exists (select 1 from ${coverage} where ${coverage.runId} = ${gap.runId} and ${coverage.groupId} = ${gap.groupId})`,
        ),
      )
      .orderBy(gap.ordinal, gap.groupId)
      .limit(1)
      .get();
    if (
      project?.checkpoint.investigationProgress &&
      !project.checkpoint.investigationProgress.initialGap
    ) {
      const reason = remaining?.reason ?? null;
      const status = reason ? project.status : AnalysisScopeStatus.Checked;
      tx.update(projects)
        .set({
          status,
          checkpoint: {
            ...project.checkpoint,
            status,
            reason,
            investigationProgress: {
              ...project.checkpoint.investigationProgress,
              firstGap: reason,
            },
          },
        })
        .where(key)
        .run();
    }
  }

  private descriptor(lease: ExtractionLease, findingCount: number): StartingMap {
    const { run } = lease.indexed;
    return {
      workspaceId: run.workspaceId,
      commit: run.source.commit,
      repositoryId: run.source.sourceCodeRepository.id,
      path: '.',
      projectionRoot: 'root',
      findingCount,
      scopes: [{ id: 'root', parentId: null, label: 'Repository' }],
      elements: [],
      relationships: [],
      observations: [],
    };
  }

  private importMap(tx: NarysTransaction, runId: string, map: StartingMap) {
    for (const scope of map.scopes) {
      const title = tx
        .select({ label: repositoryMappingProject.checkpoint })
        .from(repositoryMappingProject)
        .where(
          and(eq(repositoryMappingProject.runId, runId), eq(repositoryMappingProject.id, scope.id)),
        )
        .get()?.label.label;
      this.fact(
        tx,
        runId,
        'scope',
        scope.parentId ?? '',
        title ? { ...scope, label: title } : scope,
      );
    }
    const claimScopes = new Map<string, string>();
    for (const element of map.elements) {
      const previous = this.entry(tx, runId, 'element', element.id);
      const prior = previous && isElement(previous) ? previous : undefined;
      const opens = element.expandableScopeId ?? prior?.expandableScopeId;
      const scopeId = prior
        ? this.mergeOwner(tx, runId, prior.scopeId, element.scopeId)
        : element.scopeId;
      this.fact(tx, runId, 'element', scopeId, {
        ...prior,
        ...element,
        scopeId,
        ...(opens && { expandableScopeId: opens }),
      });
      claimScopes.set(element.evidenceClaimId, opens ?? scopeId);
      const child = opens && this.entry(tx, runId, 'scope', opens);
      if (child && isScope(child) && child.parentId !== scopeId)
        this.fact(tx, runId, 'scope', scopeId, { ...child, parentId: scopeId });
    }
    for (const edge of map.relationships) this.fact(tx, runId, 'edge', edge.scopeId, edge);
    for (const claim of map.observations) {
      const scopeId = claimScopes.get(claim.id) ?? claim.scopeId;
      const located =
        scopeId === claim.scopeId
          ? claim
          : {
              ...claim,
              scopeId,
              ...(claim.evidence && { evidence: { ...claim.evidence, scopeId } }),
              ...(claim.targetEvidence && { targetEvidence: { ...claim.targetEvidence, scopeId } }),
              ...(claim.additionalEvidence && {
                additionalEvidence: claim.additionalEvidence.map((item) => ({ ...item, scopeId })),
              }),
            };
      this.fact(tx, runId, 'claim', scopeId, checkedObservationPreview(located));
    }
  }

  /** Retains supported drill-down when another receipt repeats the same component. */
  private mergeOwner(tx: NarysTransaction, runId: string, previous: string, current: string) {
    if (previous === current) return current;
    const parents = (id: string) => {
      const path = new Set([id]);
      let scope = this.entry(tx, runId, 'scope', id);
      while (scope && isScope(scope) && scope.parentId && !path.has(scope.parentId)) {
        path.add(scope.parentId);
        scope = this.entry(tx, runId, 'scope', scope.parentId);
      }
      return path;
    };
    const previousPath = parents(previous);
    const currentPath = parents(current);
    if (previousPath.has(current)) return previous;
    if (currentPath.has(previous)) return current;
    return [...previousPath].find((scope) => currentPath.has(scope)) ?? 'root';
  }

  private fact(
    tx: NarysTransaction,
    runId: string,
    kind: FactKind,
    scopeId: string,
    payload: Fact['payload'],
  ) {
    const opens = isElement(payload) ? payload.expandableScopeId : undefined;
    tx.insert(facts)
      .values({ runId, kind, id: payload.id, scopeId, opens: opens ?? null, payload })
      .onConflictDoUpdate({
        target: [facts.runId, facts.kind, facts.id],
        set: { scopeId, opens: opens ?? null, payload },
      })
      .run();
  }

  private rows(tx: NarysTransaction, runId: string, kind: FactKind, after: string, scope?: string) {
    return tx
      .select()
      .from(facts)
      .where(
        and(
          eq(facts.runId, runId),
          eq(facts.kind, kind),
          gt(facts.id, after),
          scope === undefined ? undefined : eq(facts.scopeId, scope),
        ),
      )
      .orderBy(facts.id)
      .limit(pageSize)
      .all();
  }

  private entry(tx: NarysTransaction, runId: string, kind: FactKind, id: string) {
    return tx
      .select({ payload: facts.payload })
      .from(facts)
      .where(and(eq(facts.runId, runId), eq(facts.kind, kind), eq(facts.id, id)))
      .get()?.payload;
  }

  private group(tx: NarysTransaction, runId: string, scope: string, parent = 'root') {
    const [owner, duplicate] = tx
      .select({ id: facts.id })
      .from(facts)
      .where(
        and(
          eq(facts.runId, runId),
          eq(facts.kind, 'element'),
          eq(facts.opens, scope),
          eq(facts.scopeId, parent),
        ),
      )
      .orderBy(facts.id)
      .limit(2)
      .all();
    return duplicate ? undefined : owner?.id;
  }

  /** Traces the unique owning cards from the publication root to the exact endpoint. */
  private endpointPath(
    tx: NarysTransaction,
    runId: string,
    element: ArchitectureElement,
  ): readonly ComponentPathStep[] | undefined {
    const path = [{ elementId: element.id, scopeId: element.scopeId }];
    let id = element.scopeId;
    const visited = new Set<string>();
    while (id !== 'root' && !visited.has(id)) {
      visited.add(id);
      const scope = this.entry(tx, runId, 'scope', id);
      if (!scope || !isScope(scope) || !scope.parentId) return undefined;
      const owner = this.group(tx, runId, id, scope.parentId);
      if (!owner) return undefined;
      path.push({ elementId: owner, scopeId: scope.parentId });
      id = scope.parentId;
    }
    return id === 'root' ? path.reverse() : undefined;
  }
}
