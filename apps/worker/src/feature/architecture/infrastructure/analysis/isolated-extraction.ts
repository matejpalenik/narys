import { setTimeout } from 'node:timers/promises';
import type { Snapshot } from '@narys/semantic-model';
import {
  type AnalysisRunReference,
  ArtifactIdentity,
  type PinnedSourceCodeRepositorySource,
} from '@narys/shared/architecture';

import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import type { SirOntologyAdmission } from '@narys/semantic-model/domain/sir-snapshot';
import {
  type CanonicalJobEvidence,
  ExtractionRun,
  type FindingDisposition,
  type IsolatedManagedSemanticDiscovery,
  type ManagedSemanticDiagnostic,
  ManagedSemanticFailure,
  type ManagedSemanticInputs,
  type ManagedSemanticOutcome,
  type ManagedSemanticReceipt,
  type SemanticFindingsArtifact,
  SemanticFindingsContract,
} from '../../../semantic-model/index';

import { CanonicalSemanticAdmission } from '../../application/canonical-semantic-admission';
import type {
  InvestigationScope,
  PreparedSemanticInvestigation,
} from '../../application/repository-investigation';
import type { CanonicalExtractionComponents } from './canonical-extraction-components';

export const ExtractionMode = { Discovery: 'discovery', Production: 'production' } as const;

export type LocalAdmission =
  | {
      readonly kind: 'admitted';
      readonly snapshot: Snapshot;
      readonly dispositions: readonly FindingDisposition[];
      readonly coverage: CanonicalJobEvidence['scopes'];
    }
  | {
      readonly kind: 'rejected';
      readonly reason: string;
      readonly dispositions: readonly FindingDisposition[];
    };

type DiscoveryOutcome = Exclude<ManagedSemanticOutcome, { kind: 'waiting' }>;

export interface IsolatedExtractionResult {
  readonly discovery: DiscoveryOutcome;
  readonly receipt?: ManagedSemanticReceipt;
  readonly prepared?: Pick<PreparedSemanticInvestigation, 'identity' | 'source' | 'scope'>;
  readonly scope?: InvestigationScope;
  readonly structure?: Snapshot;
  readonly findings?: SemanticFindingsArtifact;
  readonly admission?: LocalAdmission;
  readonly cleanup: 'not-needed' | 'deleted' | 'unconfirmed';
  readonly submission?: string;
}

interface IsolatedExtractionInput {
  readonly run: AnalysisRunReference;
  readonly source: PinnedSourceCodeRepositorySource;
  readonly mode: (typeof ExtractionMode)[keyof typeof ExtractionMode];
  readonly model: string;
  readonly skill?: ReadonlyMap<string, Uint8Array>;
  readonly jena?: string;
  readonly authorize: ManagedSemanticInputs['authorize'];
  readonly signal: AbortSignal;
}

/** Runs production extraction for one isolated revision without a job store or publication. */
export class IsolatedExtraction {
  readonly #components: CanonicalExtractionComponents;
  readonly #sessions: IsolatedManagedSemanticDiscovery;
  readonly #pollMs: number;
  readonly #ontologyOverride: SirOntologyAdmission | undefined;

  public constructor(
    components: CanonicalExtractionComponents,
    sessions: IsolatedManagedSemanticDiscovery,
    pollMs = 2_000,
    ontologyOverride?: SirOntologyAdmission,
  ) {
    this.#components = components;
    this.#sessions = sessions;
    this.#pollMs = pollMs;
    this.#ontologyOverride = ontologyOverride;
  }

  public async execute(input: IsolatedExtractionInput): Promise<IsolatedExtractionResult> {
    const { run, signal, source, mode } = input;
    await input.authorize(signal);
    const origin = { repository: run.source.sourceCodeRepository.id, revision: run.source.commit };
    const extraction = ExtractionRun.start({
      runId: run.runId,
      workspaceId: run.workspaceId,
      origin,
      publicationGeneration: null,
    });
    extraction.beginInventory();
    const inventory = await source.inventory(run, signal);
    const entries = await source.readInventory(run, inventory, signal);
    extraction.completeInventory(inventory);
    const prepared = await this.#components
      .investigation(source, input.skill)
      .prepare({ run, inventory, entries, signal });
    if (prepared.kind === 'unavailable') {
      return {
        discovery: {
          kind: 'unavailable',
          diagnostic: { operation: 'archive', certainty: 'rejected', code: prepared.reason },
        },
        cleanup: 'not-needed',
        ...(prepared.scope === undefined ? {} : { scope: prepared.scope }),
      };
    }

    const startedAt = new Date().toISOString();
    const jena = input.jena ?? '';
    if (mode === ExtractionMode.Production && jena === '' && this.#ontologyOverride === undefined)
      throw new Error('Production extraction requires the pinned Jena binaries.');
    const deps =
      mode === ExtractionMode.Production ? this.#components.admission({ jena, signal }) : undefined;
    const structure = deps?.structure(
      origin,
      prepared.source,
      startedAt,
      entries.map(({ path }) => path),
      prepared.scope.planned,
    );
    if (structure !== undefined) {
      extraction.beginStructuralAnalysis();
      extraction.completeStructuralAnalysis(
        structure.candidate().snapshotId.slice('urn:narys:sir:snapshot:'.length),
      );
      extraction.beginSemanticEnrichment();
    }

    const hosted = await this.#discover(prepared, input.authorize, signal);
    const { identity, source: files, scope } = prepared;
    const common = { ...hosted, prepared: { identity, source: files, scope }, scope };
    const discovery = hosted.discovery;
    let findings: SemanticFindingsArtifact | undefined;
    if (discovery.kind === 'completed') {
      try {
        findings = SemanticFindingsContract.decode(discovery.findings, identity);
      } catch {
        // Preserve the exact retrieved bytes for contract diagnostics.
      }
    }
    const result = { ...common, ...(findings === undefined ? {} : { findings }) };
    if (deps === undefined || structure === undefined || signal.aborted) return result;

    const admission = new CanonicalSemanticAdmission({
      ...deps,
      ontology: this.#ontologyOverride ?? deps.ontology,
      model: input.model,
      artifacts: {
        // This dry admission needs the same content address without a production artifact sink.
        write: (bytes) => Promise.resolve(ArtifactIdentity.digest(bytes)),
      },
    });
    let dispositions: readonly FindingDisposition[] = [];
    let outcome: LocalAdmission;
    try {
      const reconciliation = await admission.reconcile(discovery, prepared, structure, extraction, {
        origin,
        startedAt,
        fingerprint: hosted.submission ?? CanonicalIdentity.sha256(run.runId),
      });
      dispositions = reconciliation.dispositions ?? [];
      signal.throwIfAborted();
      const sealed = await admission.admit(
        reconciliation.draft,
        reconciliation.reproduce,
        prepared,
        extraction,
        origin,
      );
      outcome = {
        kind: 'admitted',
        snapshot: sealed.serialize(),
        dispositions,
        coverage: reconciliation.evidence.scopes ?? [],
      };
    } catch {
      outcome = {
        kind: 'rejected',
        reason: signal.aborted ? 'admission-interrupted' : 'canonical-admission-rejected',
        dispositions,
      };
    }
    return { ...result, structure: structure.candidate(), admission: outcome };
  }

  async #discover(
    prepared: PreparedSemanticInvestigation,
    authorize: ManagedSemanticInputs['authorize'],
    signal: AbortSignal,
  ): Promise<{
    submission?: string;
    receipt?: ManagedSemanticReceipt;
    discovery: DiscoveryOutcome;
    cleanup: 'not-needed' | 'deleted' | 'unconfirmed';
  }> {
    let submission: string | undefined;
    let receipt: ManagedSemanticReceipt | undefined;
    let discovery: DiscoveryOutcome;
    let cleanup: IsolatedExtractionResult['cleanup'] = 'not-needed';
    const input = {
      identity: prepared.identity,
      files: prepared.files,
      authorize,
      rememberSubmission: (fingerprint: string) => {
        submission = fingerprint;
      },
    };
    let retrieved = false;
    try {
      receipt = await this.#sessions.start(input, signal);
      submission = receipt.fingerprint;
      if (receipt.stageBeforeTurn) {
        while ((await this.#sessions.stage(receipt, input, signal)) === 'waiting')
          await setTimeout(this.#pollMs, undefined, { signal });
      }
      let observed = await this.#sessions.observe(receipt, authorize, signal);
      while (observed.kind === 'waiting') {
        await setTimeout(this.#pollMs, undefined, { signal });
        observed = await this.#sessions.observe(receipt, authorize, signal);
      }
      if (observed.kind === 'completed') {
        retrieved = true;
        await this.#sessions.verifyInputs(receipt, input, signal);
      }
      discovery = observed;
    } catch (error) {
      const diagnostic: ManagedSemanticDiagnostic =
        error instanceof ManagedSemanticFailure
          ? error.diagnostic
          : {
              operation: 'execution',
              certainty: 'uncertain',
              code: signal.aborted ? 'interrupted' : 'unexpected-execution-failure',
            };
      discovery = { kind: 'unavailable', diagnostic };
    } finally {
      if (submission !== undefined) {
        try {
          cleanup = await this.#sessions.cleanup({
            fingerprint: submission,
            ...(receipt === undefined ? {} : { receipt }),
            cancel: !retrieved,
            signal: AbortSignal.timeout(8_000),
          });
        } catch {
          cleanup = 'unconfirmed';
        }
      }
    }
    return {
      discovery,
      cleanup,
      ...(receipt === undefined ? {} : { receipt }),
      ...(submission === undefined ? {} : { submission }),
    };
  }
}
