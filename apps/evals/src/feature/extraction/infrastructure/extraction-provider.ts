import { z } from 'zod';
import {
  CanonicalExtractionComponents,
  IsolatedExtraction,
  ManagedSemanticSession,
  type IsolatedManagedSemanticDiscovery,
  type IsolatedExtractionResult,
  type ManagedReasoningEffort,
  ExtractionMode,
} from '@narys/worker/extraction';
import { SemanticFindingBatch } from '@narys/worker/findings';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import type { SirOntologyAdmission } from '@narys/semantic-model/domain/sir-snapshot';
import type { ProviderResult } from '../../evaluation/application/contracts';
import { Failure, type ExecutionIdentity, type Resources } from '../../evaluation/domain/model';
import type { Secrets } from '../../../infrastructure/secrets';
import { ReferenceEvidence } from '../domain/extraction-evidence';
import { extractionOutput, type ExtractionOutput } from '../domain/extraction-output';
import type { SourceFixture } from './source-fixture';

export interface ExtractionSettings {
  readonly model: string;
  readonly spendLimitCents: number;
  readonly reasoningEffort?: ManagedReasoningEffort;
  readonly skill: ReadonlyMap<string, Uint8Array>;
}

/** Runs the worker's actual hosted transport or an explicitly injected offline transport. */
export class ExtractionProvider {
  readonly #root: string;
  readonly #environment: {
    readonly jena?: string;
    readonly apiKey?: string;
    readonly githubToken?: string;
  };
  readonly #secrets: Secrets;
  readonly #transport:
    ((settings: ExtractionSettings) => IsolatedManagedSemanticDiscovery) | undefined;
  readonly #ontologyOverride: SirOntologyAdmission | undefined;

  public constructor(
    root: string,
    environment: {
      readonly jena?: string;
      readonly apiKey?: string;
      readonly githubToken?: string;
    },
    secrets: Secrets,
    transport?: (settings: ExtractionSettings) => IsolatedManagedSemanticDiscovery,
    ontologyOverride?: SirOntologyAdmission,
  ) {
    this.#root = root;
    this.#environment = environment;
    this.#secrets = secrets;
    this.#transport = transport;
    this.#ontologyOverride = ontologyOverride;
  }

  public async execute(
    fixture: SourceFixture,
    settings: ExtractionSettings,
    identity: ExecutionIdentity,
    runId: string,
    signal: AbortSignal,
  ): Promise<ProviderResult<ExtractionOutput>> {
    const started = performance.now();
    const materialized = await fixture.materialize(
      runId,
      `narys-eval/${runId}/${identity.id}`,
      this.#environment.githubToken,
      signal,
    );
    const components = await CanonicalExtractionComponents.load(this.#root);
    const sessions =
      this.#transport === undefined ? this.#connect(settings) : this.#transport(settings);
    const mode = z.enum(ExtractionMode).parse(identity.mode);
    const result = await new IsolatedExtraction(
      components,
      sessions,
      this.#transport === undefined ? 2_000 : 1,
      this.#ontologyOverride,
    ).execute({
      run: materialized.run,
      source: materialized.source,
      mode,
      model: settings.model,
      skill: settings.skill,
      ...(this.#environment.jena === undefined ? {} : { jena: this.#environment.jena }),
      authorize: (requestSignal) => {
        requestSignal.throwIfAborted();
        return Promise.resolve();
      },
      signal,
    });
    const output = this.#present(
      result,
      materialized.run.source.sourceCodeRepository.id,
      materialized.run.source.commit,
      materialized.sourceDigest,
    );
    const completed = result.discovery.kind === 'completed' ? result.discovery : undefined;
    const resources: Resources = {
      durationMs: performance.now() - started,
      sessionCreationAttempts: result.submission === undefined ? 0 : 1,
      providerRequests: null,
      usage: completed?.usage ?? null,
      consumedModelCents: completed?.consumedCents ?? null,
    };
    return result.discovery.kind === 'unavailable'
      ? {
          kind: 'error',
          diagnostic: {
            category: Failure.Provider,
            reason: `${result.discovery.diagnostic.operation} failed (${result.discovery.diagnostic.code}).`,
          },
          output,
          resources,
        }
      : {
          kind: 'output',
          output,
          resources,
          ...(output.input.packagedSourceDigest === undefined
            ? {}
            : { scopeDigest: output.input.packagedSourceDigest }),
        };
  }

  #connect(settings: ExtractionSettings): ManagedSemanticSession {
    if (this.#environment.apiKey === undefined)
      throw new Error('Missing OPENAI_API_KEY for managed extraction.');
    const { model, spendLimitCents, reasoningEffort } = settings;
    return ManagedSemanticSession.connect(
      this.#environment.apiKey,
      {
        model,
        spendLimitCents,
        ...(reasoningEffort === undefined ? {} : { reasoningEffort }),
      },
      { baseURL: 'https://api.openai.com/v1' },
    );
  }

  #present(
    result: IsolatedExtractionResult,
    repository: string,
    revision: string,
    sourceDigest: string,
  ): ExtractionOutput {
    const discovery = result.discovery;
    const prepared = result.prepared;
    const raw = discovery.kind === 'completed' ? discovery.findings : undefined;
    let text: string | null = null;
    if (raw !== undefined) {
      try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(raw);
      } catch {
        // Binary or malformed UTF-8 is identified by its digest without saving opaque bytes.
      }
    }
    const clean = text === null ? null : this.#secrets.document(text);
    const parsed = result.findings;
    let contractIssue: string | undefined;
    if (parsed === undefined && raw !== undefined)
      contractIssue = 'Production findings decoder rejected the artifact.';
    if (parsed !== undefined) {
      try {
        new SemanticFindingBatch(parsed);
      } catch {
        contractIssue = 'Provider reused a finding identifier.';
      }
    }
    const origin = { repository, revision };
    const references =
      prepared !== undefined && parsed !== undefined
        ? new ReferenceEvidence(origin, prepared.source, result.structure).inspect(parsed)
        : [];
    const scope = result.scope;
    const receipt = result.receipt;
    return extractionOutput.parse(
      this.#secrets.json({
        version: 1,
        input: {
          sourceDigest,
          repository,
          revision,
          scope,
          ...(scope === undefined
            ? {}
            : {
                packagedSourceDigest: CanonicalIdentity.sha256(
                  CanonicalIdentity.serialize(scope.included, 'preserve'),
                ),
              }),
        },
        cleanup: result.cleanup,
        submission: result.submission,
        ...(receipt === undefined
          ? {}
          : {
              remote: {
                sessionId: receipt.sessionId,
                environmentId: receipt.environmentId,
                ...(discovery.kind === 'completed' ? { turnId: discovery.turnId } : {}),
              },
            }),
        ...(discovery.kind === 'unavailable' ? { providerDiagnostic: discovery.diagnostic } : {}),
        discovery:
          raw === undefined || prepared === undefined
            ? { kind: 'unavailable' }
            : {
                kind: 'retrieved',
                identity: prepared.identity,
                sha256: CanonicalIdentity.sha256(raw),
                text: clean,
                redacted:
                  clean !== text ||
                  (parsed !== undefined &&
                    JSON.stringify(parsed) !== JSON.stringify(this.#secrets.json(parsed))),
                parsed,
                contractIssue,
              },
        references,
        admission: result.admission ?? { kind: 'not-run' },
      }),
    );
  }
}
