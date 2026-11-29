import {
  IntegrationSourceAssertionKind,
  type IntegrationRecord,
  type IntegrationSourceAssertion,
  type IntegrationSourceComparison,
} from '../domain/integration';
import { ObservationStatus, type Observation, type StartingMap } from '../domain/observations';
import type { MergeComparisonView } from '../view-contract';
import { analysisAttemptTimeoutMs, WorkerRunKind, type WorkerRunResult } from './analysis-worker';
import {
  IntegrationAssertionKind,
  IntegrationCandidatesSchema,
  type IntegrationCandidateModel,
  type IntegrationCandidates,
} from './integration-candidate-contract';
import type {
  IntegrationAnalysisLease,
  IntegrationRepository,
  IntegrationSourceChecks,
  MergeOperations,
  MergePublicationWriter,
} from './merge-ports';
import type { RepositoryReadFile } from './repository-reader';
import type { WorkspaceRepository } from './workspace-ports';

interface MergeAnalysisDependencies {
  readonly workspaces: WorkspaceRepository;
  readonly operations: MergeOperations;
  readonly publicationWriter: MergePublicationWriter;
  readonly repository: IntegrationRepository;
  readonly model: IntegrationCandidateModel;
  readonly sourceChecks: IntegrationSourceChecks;
  readonly now?: () => number;
}

interface RunMergeAnalysis {
  readonly now: number;
  readonly signal: AbortSignal;
  readonly workspaceId: string;
}

interface CheckedRecords {
  readonly rationale: MergeComparisonView['rationale'];
  readonly assertions: readonly IntegrationSourceAssertion[];
  readonly unresolved: readonly Observation[];
}

/** Discovers missed integrations and checks one eligible interval independently of user sessions. */
export class MergeAnalysisWorker {
  constructor(private readonly deps: MergeAnalysisDependencies) {}

  /** Runs one due scan or one independent source check against the branch history frontier. */
  async runDueWork(input: RunMergeAnalysis): Promise<WorkerRunResult> {
    const signal = AbortSignal.any([input.signal, AbortSignal.timeout(analysisAttemptTimeoutMs)]);
    const scan = this.deps.operations.claimScan(input.workspaceId, input.now);
    const now = () => Math.max(input.now, (this.deps.now ?? Date.now)());
    if (scan !== undefined) {
      try {
        const discovery = await this.deps.repository.discover(scan, signal);
        signal.throwIfAborted();
        this.deps.operations.finishScan(scan, discovery, now());
      } catch {
        this.deps.operations.failScan(scan, now());
      }
      return { kind: WorkerRunKind.processed };
    }
    const lease = this.deps.operations.claimAnalysis(input.workspaceId, input.now);
    if (lease === undefined) return { kind: WorkerRunKind.idle };
    try {
      await this.analyze(lease, signal, now);
    } catch {
      this.deps.operations.failAnalysis(
        lease,
        'Analysis could not read or check all required evidence. Narys will retry.',
        now(),
      );
    }
    return { kind: WorkerRunKind.processed };
  }

  private async analyze(
    lease: IntegrationAnalysisLease,
    signal: AbortSignal,
    now: () => number,
  ): Promise<void> {
    const { integration, repository, path, workspaceId } = lease;
    const { revisions } = integration;
    const loaded = this.deps.workspaces.load(workspaceId);
    if (loaded === undefined) throw new Error('The Architecture Workspace is unavailable.');
    const prior = lease.enrichment?.before ?? loaded.aggregate.currentMap;
    const [before, after] = await Promise.all([
      this.deps.repository.readIntegrationAt({
        repositoryId: repository.id,
        path,
        revision: revisions.before,
        signal,
      }),
      this.deps.repository.readIntegrationAt({
        repositoryId: repository.id,
        path,
        revision: revisions.after,
        signal,
      }),
    ]);
    const proposed: CheckedRecords =
      lease.recheck === undefined
        ? this.checkedRecords(
            this.sourceChanged(before, after)
              ? IntegrationCandidatesSchema.parse(
                  await this.deps.model.proposeIntegration({
                    path,
                    revisions,
                    before,
                    after,
                    records: integration.records,
                    signal,
                  }),
                )
              : { rationale: null, assertions: [] },
            integration.records,
          )
        : { rationale: { kind: 'missing' }, ...lease.recheck };
    const records: CheckedRecords =
      lease.enrichment === undefined
        ? proposed
        : {
            ...proposed,
            assertions: [
              ...new Map(
                [...lease.enrichment.assertions, ...proposed.assertions].map((assertion) => [
                  JSON.stringify(assertion),
                  assertion,
                ]),
              ).values(),
            ],
          };
    const analysis = await this.deps.sourceChecks.compare({
      repository,
      workspaceId,
      selectedPath: path,
      before: { revision: revisions.before, files: before },
      after: { revision: revisions.after, files: after },
      recordedClaims: records.assertions,
      ...(prior?.commit === revisions.before ? { priorMap: prior } : {}),
      ...(lease.enrichment === undefined ? {} : { publishedAfter: lease.enrichment.after }),
    });
    signal.throwIfAborted();
    const completeAnalysis = this.withUnconfirmedClaims(analysis, records.unresolved);
    const transition = loaded.aggregate.acceptIntegration(revisions, completeAnalysis);
    if (transition === undefined)
      throw new Error('Integration claims did not match the checked revisions.');
    const presentation =
      lease.recheck === undefined ? this.presentation(lease, completeAnalysis, records) : undefined;
    const result = this.deps.publicationWriter.commitPublication({
      lease,
      transition,
      recordedChecks: { assertions: records.assertions, unresolved: records.unresolved },
      expectedVersion: loaded.version,
      ...(presentation === undefined ? {} : { presentation }),
      now: now(),
    });
    if (result === 'conflict') throw new Error('The workspace changed during publication.');
  }

  private sourceChanged(
    before: readonly RepositoryReadFile[],
    after: readonly RepositoryReadFile[],
  ): boolean {
    if (before.length !== after.length) return true;
    const base = new Map(before.map(({ path, content }) => [path, content]));
    return after.some(({ path, content }) => base.get(path) !== content);
  }

  private checkedRecords(
    candidate: IntegrationCandidates,
    inputs: readonly IntegrationRecord[],
  ): CheckedRecords {
    const rationale =
      candidate.rationale === null
        ? undefined
        : this.originalQuotation(candidate.rationale, inputs);
    const assertions: IntegrationSourceAssertion[] = [];
    const unresolved: Observation[] = [];
    const seen = new Set<string>();
    for (const assertion of candidate.assertions) {
      const record = this.originalQuotation(assertion.quotation, inputs);
      if (record === undefined || seen.has(record.summary)) continue;
      seen.add(record.summary);
      const { kind, side, path, owner, callee, expected, serializer } = assertion;
      const completeStatement = this.isCompleteStatement(
        record.summary,
        inputs[assertion.quotation.record]?.text,
      );
      if (
        kind === IntegrationAssertionKind.defaultSerializer &&
        serializer !== null &&
        side === 'after' &&
        completeStatement &&
        this.statesDefaultSerializer(record.summary, serializer)
      ) {
        assertions.push({
          kind: IntegrationSourceAssertionKind.defaultSerializer,
          serializer,
          quotation: record.summary,
        });
      } else if (
        kind === IntegrationAssertionKind.call &&
        path !== null &&
        owner !== null &&
        callee !== null &&
        expected !== null &&
        completeStatement &&
        this.statesCall(record.summary, owner, callee, side, expected)
      ) {
        assertions.push({
          kind: IntegrationSourceAssertionKind.call,
          side,
          path,
          owner,
          callee,
          expected,
          quotation: record.summary,
        });
      } else if (path !== null && owner !== null) {
        assertions.push({
          kind: IntegrationSourceAssertionKind.unconfirmed,
          side,
          path,
          owner,
          quotation: record.summary,
        });
      } else {
        unresolved.push({
          id: `recorded-claim-${unresolved.length + 1}`,
          scopeId: 'root',
          title: 'Unconfirmed recorded claim',
          description: record.summary,
          status: ObservationStatus.unconfirmed,
          uncertainty: 'The pinned source checks did not establish this recorded claim.',
        });
      }
    }
    return {
      rationale: rationale === undefined ? { kind: 'missing' } : { kind: 'recorded', ...rationale },
      assertions,
      unresolved,
    };
  }

  private statesDefaultSerializer(quotation: string, serializer: string): boolean {
    const record = quotation.toLowerCase().replaceAll('`', '');
    const library = serializer.toLowerCase().trim();
    if (!/^[a-z_][a-z0-9_.-]*$/.test(library)) return false;
    const tokens = library.replaceAll('.', '\\.').replaceAll('-', '\\-');
    const role = '(?:the |our )?default (?:json )?serializ(?:er|ation)';
    const libraryFirst = `${tokens} (?:is|became|becomes|is used as|is now) ${role}`;
    const roleFirst = `${role} (?:is|became|becomes|is now|uses) ${tokens}`;
    return new RegExp(`^(?:${libraryFirst}|${roleFirst})[.!]?$`).test(record);
  }

  private isCompleteStatement(quotation: string, record: string | undefined): boolean {
    if (record === undefined) return false;
    const normalized = quotation.replace(/[.!]$/, '');
    return record.split(/(?<=[.!?])\s+|\r?\n/).some(
      (sentence) =>
        sentence
          .trim()
          .replace(/^[-*]\s+/, '')
          .replace(/\s+/g, ' ')
          .replace(/[.!]$/, '') === normalized,
    );
  }

  /** Checks a narrow declarative grammar; conditional and multi-revision calls remain unconfirmed. */
  private statesCall(
    quotation: string,
    owner: string,
    callee: string,
    side: 'before' | 'after',
    expected: 'present' | 'absent',
  ): boolean {
    const statement = quotation.replaceAll('`', '').trim();
    const symbol = '[A-Za-z_$][\\w$]*(?:\\.[A-Za-z_$][\\w$]*)*';
    const call = new RegExp(
      `^(?:(before|previously|formerly|after|currently)[:,]?\\s+)?(${symbol})(?:\\(\\))?\\s+(calls|called|does not call|did not call|never calls|never called)\\s+(${symbol})(?:\\(\\))?[.!]?$`,
      'i',
    );
    const match = call.exec(statement);
    if (!match) return false;
    const [, marker, subject, verb, target] = match;
    if (!verb || subject !== owner || target !== callee) return false;
    const prior =
      marker !== undefined && ['before', 'previously', 'formerly'].includes(marker.toLowerCase());
    const action = verb.toLowerCase();
    const past = action.includes('called') || action === 'did not call';
    if ((side === 'before') !== prior || past !== prior) return false;
    const negative = action.includes(' not ') || action.startsWith('never ');
    return (expected === 'absent') === negative;
  }

  private originalQuotation(
    selected: NonNullable<IntegrationCandidates['rationale']>,
    records: readonly IntegrationRecord[],
  ): { readonly summary: string; readonly source: string; readonly url: string } | undefined {
    const record = records[selected.record];
    const quotation = selected.quote.trim().replace(/\s+/g, ' ');
    return record !== undefined &&
      quotation.length > 0 &&
      record.text.replace(/\s+/g, ' ').includes(quotation)
      ? { summary: quotation, source: record.source, url: record.url }
      : undefined;
  }

  private withUnconfirmedClaims(
    analysis: IntegrationSourceComparison,
    unresolved: readonly Observation[],
  ): IntegrationSourceComparison {
    if (unresolved.length === 0) return analysis;
    const addToMap = (map: StartingMap): StartingMap => ({
      ...map,
      observations: [...map.observations, ...unresolved],
    });
    return {
      ...analysis,
      after: addToMap(analysis.after),
      areaAfter: addToMap(analysis.areaAfter ?? analysis.after),
      affectedBehavior: [
        ...analysis.affectedBehavior,
        ...unresolved.map(({ id, scopeId }) => ({
          claimId: id,
          scopeId,
          label: 'A recorded claim remains unconfirmed',
        })),
      ],
    };
  }

  private presentation(
    lease: IntegrationAnalysisLease,
    analysis: IntegrationSourceComparison,
    records: CheckedRecords,
  ): MergeComparisonView | undefined {
    if (analysis.changes.length === 0 && analysis.responsibilityChanges.length === 0)
      return undefined;
    return {
      entry: {
        id: lease.id,
        revisions: lease.integration.revisions,
        attribution: lease.integration.attribution,
        roots: { before: 'root', after: 'root' },
      },
      changes: analysis.changes,
      responsibilityChanges: analysis.responsibilityChanges,
      affectedBehavior: analysis.affectedBehavior,
      rationale: records.rationale,
      deployment: { kind: 'unconfirmed' },
    };
  }
}
