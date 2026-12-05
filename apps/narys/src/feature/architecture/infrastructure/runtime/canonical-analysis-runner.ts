import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { CanonicalIdentity } from '../../../semantic-model/domain/canonical-identity';
import { ExtractionRun } from '../../../semantic-model/domain/extraction-run';
import { sirPins } from '../../../semantic-model/domain/generated/sir-pins';
import { SirDraft } from '../../../semantic-model/domain/sir-draft';
import { SirRevisionDeclarations } from '../../../semantic-model/domain/sir-revision-declarations';
import { SirSemanticNaming } from '../../../semantic-model/domain/sir-semantic-naming';
import {
  SirSnapshot,
  type SirOntologyAdmission,
} from '../../../semantic-model/domain/sir-snapshot';
import { PinnedEvidence } from '../../../semantic-model/domain/source-evidence';
import { TypeScriptSirAnalysis } from '../../../semantic-model/infrastructure/analysis/typescript-sir-analysis';
import {
  type ManagedSirSession,
  type SirSessionReceipt,
  SirSessionSubmissionPending,
} from '../../../semantic-model/infrastructure/inference/managed-sir-session';
import type { PinnedOntologyRelease } from '../../../semantic-model/infrastructure/ontology/pinned-ontology-release';
import type {
  SirJob,
  SqliteSirJobs,
} from '../../../semantic-model/infrastructure/persistence/sqlite-sir-jobs';
import {
  FactProposalError,
  SirFactProposalSchema,
} from '../../../semantic-model/infrastructure/serialization/sir-fact-proposal-schema';
import { SirSemanticArtifacts } from '../../../semantic-model/infrastructure/serialization/sir-semantic-artifacts';
import { SirSnapshotSchema } from '../../../semantic-model/infrastructure/serialization/sir-snapshot-schema';
import type { AnalysisRunReference } from '../../application/repository-analysis-contract';
import { GitTreePath } from '../../domain/git-tree-path';
import type { PinnedSourceCodeRepositorySource } from '../../application/pinned-repository-source';
import type { LocalExtractionArtifacts } from '../analysis/local-extraction-artifacts';
import {
  RepositoryAnalysisPolicy,
  RepositoryAnalysisPolicyKind,
} from '../analysis/repository-analysis-policy';

const receiptSchema = z.strictObject({
  sessionId: z.string().min(1),
  fingerprint: z.string().regex(/^[0-9a-f]{64}$/),
  taskIds: z.array(z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,63}$/)),
  generation: z.number().int().positive().nullable().optional(),
});

interface CanonicalAnalysisDependencies {
  readonly root: string;
  readonly source: PinnedSourceCodeRepositorySource;
  readonly authorize: (run: AnalysisRunReference, signal: AbortSignal) => Promise<void>;
  readonly sessions: Pick<ManagedSirSession, 'start' | 'observe' | 'verifyInputs'>;
  readonly ontology: SirOntologyAdmission;
  readonly release: Pick<PinnedOntologyRelease, 'investigation' | 'inputs'>;
  readonly artifacts: Pick<LocalExtractionArtifacts, 'write'>;
  readonly jobs: Pick<SqliteSirJobs, 'submitting' | 'defer' | 'fail' | 'publish'>;
  readonly model: string;
}

/** Performs repository-wide extraction and mandatory admission under a durable revision lease. */
export class CanonicalAnalysisRunner {
  constructor(private readonly deps: CanonicalAnalysisDependencies) {}

  async advance(job: SirJob, run: AnalysisRunReference, signal: AbortSignal): Promise<void> {
    const authorize = (requestSignal: AbortSignal) => this.deps.authorize(run, requestSignal);
    let receipt:
      (SirSessionReceipt & { readonly generation?: number | null | undefined }) | undefined;
    if (job.receipt !== null) {
      receipt = receiptSchema.parse(JSON.parse(job.receipt));
      if (receipt.fingerprint !== job.submission)
        throw new Error('Stored submission identity changed');
    }
    const observed =
      receipt === undefined
        ? undefined
        : await this.deps.sessions.observe(receipt, authorize, signal);
    if (observed?.kind === 'waiting') {
      this.deps.jobs.defer(job, null, Date.now());
      return;
    }
    await authorize(signal);
    if (job.workspaceId !== run.workspaceId || job.revision !== run.source.commit)
      throw new Error('Analysis job does not match the accepted revision');
    const extraction = ExtractionRun.start({
      runId: run.runId,
      workspaceId: run.workspaceId,
      origin: { repository: run.source.sourceCodeRepository.id, revision: run.source.commit },
      publicationGeneration: receipt === undefined ? job.generation : (receipt.generation ?? null),
    });
    const prepared = await this.prepare(job, run, extraction, signal);
    extraction.beginSemanticEnrichment();
    const naming = new SirSemanticNaming(prepared.candidate.candidate());
    const task = naming.task();
    const tasks = task === undefined ? [] : [task];
    const input = {
      files: await this.inputs(run, prepared, naming, tasks),
      runId: run.runId,
      taskIds: tasks.map(({ taskId }) => taskId),
      authorize,
    };
    if (receipt === undefined) {
      try {
        const accepted = await this.deps.sessions.start(
          {
            ...input,
            rememberSubmission: (fingerprint) =>
              this.deps.jobs.submitting(job, fingerprint, Date.now()),
            ...(job.submission === null ? {} : { recoverSubmission: job.submission }),
          },
          signal,
        );
        this.deps.jobs.defer(
          job,
          JSON.stringify({
            ...accepted,
            generation: extraction.status().target.publicationGeneration,
          }),
          Date.now(),
        );
      } catch (error) {
        if (!(error instanceof SirSessionSubmissionPending)) throw error;
        const now = Date.now();
        if (job.submittedAt === null || now - job.submittedAt >= 30_000)
          this.deps.jobs.fail(job, 'managed-submission-unconfirmed', now);
        else this.deps.jobs.defer(job, null, now);
      }
      return;
    }
    if (observed === undefined) throw new Error('Managed semantic observation is missing');
    this.deps.sessions.verifyInputs(input, receipt);
    const manifest =
      observed.kind === 'completed'
        ? await this.retainSemanticOutput(observed.artifacts)
        : undefined;
    if (manifest !== undefined) extraction.recordSemanticArtifact(manifest);
    const semantic =
      observed.kind === 'completed'
        ? this.decodeSemanticOutput(observed.artifacts, tasks)
        : { kind: 'rejected' as const };
    const limitation =
      observed.kind === 'unavailable'
        ? {
            code: observed.reason,
            detail: 'The managed semantic analysis ended before producing an admissible result.',
          }
        : semantic.kind === 'rejected'
          ? {
              code: 'semantic-artifact-invalid',
              detail: 'Semantic artifact validation rejected the provider output.',
            }
          : undefined;
    extraction.completeSemanticEnrichment(limitation);
    extraction.beginReconciliation();
    const producer = {
      id: `codex-${Buffer.from(receipt.fingerprint, 'hex').toString('base64url')}`,
      producer: 'codex',
      producerVersion: this.deps.model,
      startedAt: new Date(job.createdAt).toISOString(),
      inputSha256: CanonicalIdentity.sha256(receipt.fingerprint),
    };
    const selection = prepared.candidate.candidate().ontology;
    const assemble = () =>
      semantic.kind === 'accepted'
        ? naming.assemble(producer, semantic.output.batches[0], {
            ...selection,
            modules: semantic.output.ontology.validationModules,
          })
        : naming.assemble(
            producer,
            undefined,
            selection,
            limitation === undefined
              ? undefined
              : { ...limitation, identityDigest: manifest ?? receipt.fingerprint },
          );
    const candidate = assemble();
    const schema = new SirSnapshotSchema();
    const checked = SirDraft.reconstruct(schema.payload(candidate.candidate()));
    extraction.registerCandidate(checked);
    const admitted = await SirSnapshot.admit(
      checked,
      {
        primary: prepared.origin,
        dependencies: [],
        source: { read: (_origin, path) => prepared.bytes.get(path) },
      },
      this.deps.ontology,
      {
        verify: (candidate) => {
          if (candidate.snapshotId !== assemble().candidate().snapshotId)
            return Promise.reject(new Error('Candidate differs from the authorized derivation'));
          return Promise.resolve();
        },
      },
    );
    extraction.recordAdmission(admitted);
    await authorize(signal);
    signal.throwIfAborted();
    this.deps.jobs.publish(
      job,
      admitted,
      SirRevisionDeclarations.collect(admitted.serialize(), prepared.bytes),
      Date.now(),
      extraction,
    );
  }

  private decodeSemanticOutput(
    files: ReadonlyMap<string, Uint8Array>,
    tasks: Parameters<SirSemanticArtifacts['decode']>[1],
  ) {
    try {
      return {
        kind: 'accepted' as const,
        output: new SirSemanticArtifacts().decode(files, tasks, this.deps.release.investigation),
      };
    } catch (error) {
      if (!(
        error instanceof FactProposalError ||
        error instanceof TypeError ||
        error instanceof SyntaxError
      ))
        throw error;
      return { kind: 'rejected' as const };
    }
  }

  private async retainSemanticOutput(files: ReadonlyMap<string, Uint8Array>): Promise<string> {
    const entries = [];
    for (const [path, bytes] of [...files].sort(([a], [b]) => a.localeCompare(b)))
      entries.push({ path, sha256: await this.deps.artifacts.write(bytes) });
    return this.deps.artifacts.write(CanonicalIdentity.jsonBytes(entries));
  }

  private async prepare(
    job: SirJob,
    run: AnalysisRunReference,
    extraction: ExtractionRun,
    signal: AbortSignal,
  ) {
    extraction.beginInventory();
    const inventory = await this.deps.source.inventory(run, signal);
    const entries = await this.deps.source.readInventory(run, inventory, signal);
    extraction.completeInventory(inventory);
    extraction.beginStructuralAnalysis();
    const policy = await RepositoryAnalysisPolicy.read({
      run,
      inventory,
      entries,
      readFile: this.deps.source.readFile.bind(this.deps.source),
      signal,
    });
    if (policy.kind === RepositoryAnalysisPolicyKind.Failed)
      throw new Error('Pinned repository analysis policy is invalid or unreadable');
    const bytes = new Map<string, Uint8Array>();
    for (const entry of entries) {
      if (entry.mode !== '100644' && entry.mode !== '100755') continue;
      const path = GitTreePath.toText(entry.path);
      if (path === undefined || policy.ignores(path)) continue;
      PinnedEvidence.assertPath(path);
      if (
        policy.kind === RepositoryAnalysisPolicyKind.Configured &&
        path.includes('/') &&
        !policy.directories.some((directory) => path.startsWith(`${directory}/`))
      )
        continue;
      const content = await this.deps.source.readFile({
        run,
        inventory,
        path: { kind: 'inventory', value: entry.path },
        signal,
      });
      if (content === undefined) throw new Error('Authorized pinned source blob is unavailable');
      bytes.set(path, content);
    }
    const origin = { repository: run.source.sourceCodeRepository.id, revision: run.source.commit };
    const candidate = new TypeScriptSirAnalysis().extract({
      origin,
      files: [...bytes].map(([path, bytes]) => ({ path, bytes })),
      startedAt: new Date(job.createdAt).toISOString(),
    });
    extraction.completeStructuralAnalysis(
      candidate.candidate().snapshotId.slice('urn:narys:sir:snapshot:'.length),
    );
    return { bytes, entries, origin, candidate };
  }

  private async inputs(
    run: AnalysisRunReference,
    prepared: Awaited<ReturnType<CanonicalAnalysisRunner['prepare']>>,
    naming: SirSemanticNaming,
    tasks: ReturnType<SirSemanticNaming['task']> extends infer T ? NonNullable<T>[] : never,
  ): Promise<ReadonlyMap<string, Uint8Array>> {
    const files = new Map<string, Uint8Array>();
    const json = (path: string, value: unknown) =>
      files.set(path, Buffer.from(JSON.stringify(value)));
    for (const [path, content] of prepared.bytes) files.set(`source/${path}`, content);
    const skill = 'extract-semantic-model';
    for (const path of [
      'SKILL.md',
      'references/runtime.md',
      'references/semantics.md',
      'assets/schemas/ontology-selection.schema.json',
      'assets/schemas/coverage-report.schema.json',
    ]) {
      files.set(
        `capabilities/skills/${skill}/${path}`,
        await readFile(join(this.deps.root, '.agents/skills', skill, path)),
      );
    }
    for (const [filename, source, digest] of [
      ['federation.json', 'docs/ontology/federation.json', sirPins.federationSha256],
      ['ontology-mapping.json', 'docs/sir/ontology-mapping.json', sirPins.coreMappingSha256],
      [
        'extension-registry.json',
        'docs/sir/extension-registry.json',
        sirPins.extensionRegistrySha256,
      ],
    ] as const) {
      const file = await readFile(join(this.deps.root, source));
      if (CanonicalIdentity.sha256(file) !== digest)
        throw new Error('Pinned SIR release input changed');
      files.set(`inputs/ontology/${filename}`, file);
    }
    for (const [path, content] of await this.deps.release.inputs())
      files.set(`inputs/ontology/${path}`, content);
    for (const path of ['constraints.md', 'glossary.md', 'relationships.md']) {
      files.set(
        `inputs/ontology/software/${path}`,
        await readFile(join(this.deps.root, 'docs/ontology/software', path)),
      );
    }
    json('inputs/run.json', {
      runId: run.runId,
      origin: prepared.origin,
      branch: run.source.branch,
      pins: sirPins,
      sourceDirectory: '/workspace/source',
      inventory: '/workspace/inputs/inventory.json',
      structuralSIR: '/workspace/inputs/structural-sir/snapshot.json',
      outputDirectory: '/workspace/outputs',
      authorizedModules: this.deps.release.investigation,
      tasks: tasks.map(({ taskId }) => ({
        taskId,
        grant: `/workspace/inputs/tasks/${taskId}.json`,
        schema: `/workspace/inputs/tasks/${taskId}.schema.json`,
      })),
    });
    json(
      'inputs/inventory.json',
      prepared.entries.filter((entry) => prepared.bytes.has(GitTreePath.toText(entry.path) ?? '')),
    );
    files.set(
      'inputs/structural-sir/snapshot.json',
      CanonicalIdentity.jsonBytes(prepared.candidate.candidate()),
    );
    const schemas = new SirFactProposalSchema();
    for (const task of tasks) {
      json(`inputs/tasks/${task.taskId}.json`, { ...task, handles: naming.handles() });
      json(`inputs/tasks/${task.taskId}.schema.json`, schemas.schema(task));
    }
    return files;
  }
}
