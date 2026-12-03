import { extractionOutputPath } from '../../application/extraction-ports';
import { z } from 'zod';
import type {
  CheckExtractionCandidate,
  ExtractionArtifacts,
} from '../../application/extraction-ports';
import type { ArtifactDigest } from '../../application/repository-analysis';
import type {
  ArchitectureElement,
  ArchitectureRelationship,
  Observation,
  StartingMap,
} from '../../domain/observations';
import {
  extractionDigest,
  extractionEvidenceSpanLimits,
  canonicalExtractionJson,
  type ExtractionBundle,
  type ExtractionRequest,
} from './extraction-bundle';
import { OntologyEvidenceChecker, type CheckedSpan } from './ontology-evidence-checker';

const source = z.object({
  repositoryId: z.string(),
  revision: z.string(),
  snapshotDigest: z.string(),
});
const envelope = z.object({
  runId: z.string(),
  taskId: z.string(),
  attemptId: z.string(),
  source,
  registryDigest: z.string(),
  requestDigest: z.string(),
});
const span = z.object({
  id: z.string(),
  path: z.string(),
  fileSha256: z.string(),
  startByte: z.number().int().nonnegative(),
  endByte: z.number().int().positive(),
});
const link = z.object({ evidenceId: z.string(), role: z.string() });
const selection = envelope.extend({
  scopes: z.array(z.object({ id: z.string(), root: z.string() })),
  decisions: z.array(
    z.object({
      scopeId: z.string(),
      module: z.object({ id: z.string(), version: z.string(), digest: z.string() }),
      status: z.string(),
      basis: z.string(),
      evidenceIds: z.array(z.string()),
    }),
  ),
  evidence: z.array(span),
});
const fragment = envelope.extend({
  scopeId: z.string(),
  selectionDigest: z.string(),
  status: z.string(),
  evidence: z.array(span),
  nodes: z.array(
    z.object({
      id: z.string(),
      moduleId: z.string(),
      ruleId: z.string(),
      typeIris: z.array(z.string()),
      attributes: z.record(z.string(), z.unknown()),
      evidenceLinks: z.array(link),
    }),
  ),
  claims: z.array(
    z.object({
      id: z.string(),
      moduleId: z.string(),
      ruleId: z.string(),
      predicateIri: z.string(),
      basis: z.string(),
      sourceId: z.string(),
      targetId: z.string(),
      qualifiers: z.record(z.string(), z.unknown()),
      evidenceLinks: z.array(link),
    }),
  ),
  unresolved: z.array(
    z.object({
      moduleId: z.string(),
      predicateIri: z.string(),
      sourceId: z.string(),
      evidenceLinks: z.array(link),
    }),
  ),
  coverage: z.array(z.object({ scopeId: z.string(), moduleId: z.string(), status: z.string() })),
  limitations: z.array(z.unknown()),
});
const callable = 'urn:uuid:ccbcb801-8a62-46da-9ad1-02435b70ac16';
const targetBinding = 'urn:uuid:e1f3d99c-5980-45b4-9dd3-2b210b5d0f3c';
const bindingHasCallable = 'urn:uuid:8381b6fe-d7c4-4021-967d-5c5536201000';
const bindingHasReference = 'urn:uuid:bd588432-ebdb-4aa7-9093-0991b9f7e080';
const bindingLevel = 'urn:uuid:09949274-86bf-42c5-bff3-33259bf7a1d4';
const writtenCall = 'urn:uuid:7a751fd7-59e8-423c-9689-ccea9c664d53';
const writtenText = 'urn:uuid:7d4680cb-9138-4e29-bd37-2a2870846e7a';
const sourceEvidence = 'urn:uuid:c4512662-4bdc-4721-971a-bb0540e210a4';
const callTargetReference = 'urn:uuid:b832e734-4e17-478a-ade1-940b3b0fa226';
const callSite = 'urn:uuid:bbe5eaaf-513f-4f04-acac-224d898608cd';

/** Checks transport identity, evidence bytes and supported ontology rules. */
export class ExtractionVerifier {
  constructor(
    private readonly bundle: ExtractionBundle,
    private readonly artifacts: ExtractionArtifacts,
  ) {}

  /** Checks the selected closure and evidence at this exact source and request. */
  async verifySelection(input: CheckExtractionCandidate, signal: AbortSignal): Promise<boolean> {
    const request = await this.bundle.request(input.attempt);
    if (!(await this.bundle.assigned(input.attempt, request, signal, input.indexed))) return false;
    const raw = await this.decode(input.artifact);
    if (!this.bundle.valid('selection', raw)) return false;
    const result = selection.parse(raw);
    if (
      !this.matches(result, request, input) ||
      result.scopes.length !== 1 ||
      result.scopes[0]?.id !== request.scope.id ||
      result.scopes[0]?.root !== request.scope.root
    )
      return false;
    const evidence = await this.spans(input, request, result.evidence, signal);
    if (
      !evidence ||
      result.decisions.some(
        (item) =>
          item.scopeId !== request.scope.id || item.evidenceIds.some((id) => !evidence.has(id)),
      )
    )
      return false;
    const allModules = new Set<string>();
    const selected = new Map(
      result.decisions
        .filter((item) => item.status === 'selected')
        .map((item) => [item.module.id, item.module]),
    );
    return result.decisions.every((item) => {
      const entry = this.bundle.modules.get(item.module.id);
      if (
        !entry ||
        allModules.has(entry.id) ||
        entry.version !== item.module.version ||
        entry.digest !== item.module.digest
      )
        return false;
      allModules.add(entry.id);
      return (
        item.status !== 'selected' ||
        Object.entries(entry.dependencies).every(
          ([id, version]) => selected.get(id)?.version === version,
        )
      );
    });
  }

  /** Verifies semantic correspondence before projecting a claim with canonical source identities. */
  async verifyFragment(
    input: CheckExtractionCandidate,
    signal: AbortSignal,
  ): Promise<
    | {
        readonly map: StartingMap;
        readonly complete: boolean;
        readonly unexamined: boolean;
      }
    | undefined
  > {
    const request = await this.bundle.request(input.attempt);
    if (!(await this.bundle.assigned(input.attempt, request, signal, input.indexed)))
      return undefined;
    const raw = await this.decode(input.artifact);
    if (!this.bundle.valid('semantic-fragment', raw) || !input.attempt.selection) return undefined;
    const result = fragment.parse(raw);
    if (
      !this.matches(result, request, input) ||
      result.scopeId !== request.scope.id ||
      result.selectionDigest !== input.attempt.selection ||
      request.selection?.digest !== input.attempt.selection
    )
      return undefined;
    const accepted = selection.parse(await this.decode(input.attempt.selection));
    const selected = new Set(
      accepted.decisions.filter((item) => item.status === 'selected').map((item) => item.module.id),
    );
    const contents = new Map<string, string>();
    const spans = await this.spans(input, request, result.evidence, signal, contents);
    if (!spans) return undefined;
    const nodes = new Map(result.nodes.map((node) => [node.id, node]));
    const claims = new Set(result.claims.map((item) => item.id));
    if (
      nodes.size !== result.nodes.length ||
      claims.size !== result.claims.length ||
      result.nodes.some(
        (node) =>
          !selected.has(node.moduleId) ||
          node.evidenceLinks.some((item) => !spans.has(item.evidenceId)),
      ) ||
      result.claims.some(
        (item) =>
          !nodes.has(item.sourceId) ||
          !nodes.has(item.targetId) ||
          !selected.has(item.moduleId) ||
          item.evidenceLinks.some((ref) => !spans.has(ref.evidenceId)),
      )
    )
      return undefined;
    if (
      result.coverage.some(
        (item) =>
          item.scopeId !== request.scope.id ||
          !this.bundle.modules.has(item.moduleId) ||
          (!selected.has(item.moduleId) &&
            !['blocked', 'unexamined', 'not-applicable'].includes(item.status)),
      )
    )
      return undefined;
    const projectSource = new Map(contents);
    for (const path of request.scope.allowedPaths) {
      if (
        !projectSource.has(path) &&
        (/\.[cm]?tsx?$/.test(path) || path.endsWith('package.json'))
      ) {
        const bytes = await this.bundle.source(request, input.attempt, path, signal);
        if (bytes)
          projectSource.set(
            path,
            new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes),
          );
      }
    }
    const imports =
      input.attempt.compilerAssignmentVersion === 2
        ? await this.bundle.compilerImports(request)
        : undefined;
    const proof = new OntologyEvidenceChecker(projectSource, imports);
    const elements = new Map<string, ArchitectureElement>();
    const relationships = new Map<string, ArchitectureRelationship>();
    const observations = new Map<string, Observation>();
    const scopeId = request.scope.id;
    const add = (
      name: string,
      where: CheckedSpan,
      canonicalStart: number,
      kind: ArchitectureElement['kind'],
    ) => {
      const id = `element-${extractionDigest(`${kind}:${where.path}:${canonicalStart}:${name}`).slice(0, 24)}`;
      const claimId = `claim-${id}`;
      elements.set(id, { id, scopeId, name, kind, responsibility: name, evidenceClaimId: claimId });
      observations.set(claimId, {
        id: claimId,
        scopeId,
        title: name.slice(0, 120),
        description: name,
        status: 'supported',
        evidence: { ...where, claimId, scopeId },
      });
      return id;
    };
    const supported = new Set<string>();
    const represented = new Set<string>();
    const backendApplies =
      selected.has('backend') && proof.hasHttpEntry(request.scope.root, projectSource);
    const evidenceOf = (links: readonly z.infer<typeof link>[], roles: readonly string[] = []) => [
      ...new Set(
        links
          .filter((item) => item.role === sourceEvidence || roles.includes(item.role))
          .map((item) => spans.get(item.evidenceId))
          .filter((item) => item !== undefined),
      ),
    ];

    for (const edge of result.claims) {
      const from = nodes.get(edge.sourceId);
      const to = nodes.get(edge.targetId);
      if (
        !backendApplies ||
        edge.moduleId !== 'backend' ||
        edge.predicateIri !== bindingHasCallable ||
        edge.ruleId !== bindingHasCallable ||
        edge.basis !== 'possible-behavior' ||
        result.unresolved.some(
          (item) =>
            item.moduleId === edge.moduleId &&
            item.sourceId === edge.sourceId &&
            (item.predicateIri === edge.predicateIri || item.predicateIri === bindingHasReference),
        ) ||
        Object.entries(edge.qualifiers).some(
          ([key, value]) => key !== 'resolutionLevel' || value !== 'implementation',
        ) ||
        !from ||
        !to ||
        from.moduleId !== 'backend' ||
        to.moduleId !== 'backend' ||
        from.ruleId !== targetBinding ||
        to.ruleId !== callable ||
        !from.typeIris.includes(targetBinding) ||
        !to.typeIris.includes(callable) ||
        from.attributes[bindingLevel] !== 'implementation'
      )
        continue;
      const outgoing = result.claims.filter(
        (item) => item.moduleId === 'backend' && item.sourceId === from.id,
      );
      if (outgoing.filter((item) => item.predicateIri === bindingHasCallable).length !== 1)
        continue;
      const refs = outgoing.filter((item) => item.predicateIri === bindingHasReference);
      const referenceClaim = refs[0];
      if (
        refs.length !== 1 ||
        !referenceClaim ||
        referenceClaim.ruleId !== bindingHasReference ||
        referenceClaim.basis !== 'possible-behavior' ||
        Object.keys(referenceClaim.qualifiers).length !== 0
      )
        continue;
      const reference = nodes.get(referenceClaim.targetId);
      const written = reference?.attributes[writtenText];
      if (
        !reference ||
        reference.moduleId !== 'backend' ||
        reference.ruleId !== writtenCall ||
        !reference.typeIris.includes(writtenCall) ||
        typeof written !== 'string'
      )
        continue;
      const referenceRoles = ['written-reference', 'written-call-target'];
      const referenceEvidence = evidenceOf(reference.evidenceLinks, referenceRoles).filter((item) =>
        evidenceOf(referenceClaim.evidenceLinks, referenceRoles).includes(item),
      );
      const bindingEvidence = evidenceOf(from.evidenceLinks);
      const directCalls = evidenceOf(edge.evidenceLinks).filter((call) =>
        bindingEvidence.includes(call),
      );
      const callSites = result.claims
        .filter(
          (item) =>
            item.moduleId === 'backend' &&
            item.ruleId === callTargetReference &&
            item.predicateIri === callTargetReference &&
            item.targetId === reference.id &&
            item.basis === 'possible-behavior' &&
            Object.keys(item.qualifiers).length === 0 &&
            evidenceOf(item.evidenceLinks, referenceRoles).some((where) =>
              referenceEvidence.includes(where),
            ),
        )
        .flatMap((item) => {
          const site = nodes.get(item.sourceId);
          return site?.moduleId === 'backend' &&
            site.ruleId === callSite &&
            site.typeIris.includes(callSite)
            ? evidenceOf(site.evidenceLinks, ['invocation'])
            : [];
        });
      const declarationRoles = ['implementation-declaration', 'target-declaration'];
      const declarations = evidenceOf(to.evidenceLinks, [
        'declaration',
        'function-declaration',
        'method-declaration',
        'implementation-declaration',
      ]);
      const bindingDeclarations = new Set(
        evidenceOf([...edge.evidenceLinks, ...from.evidenceLinks], declarationRoles),
      );
      const verified = [...new Set([...directCalls, ...callSites])].flatMap((call) =>
        declarations
          .filter((target) => directCalls.includes(call) || bindingDeclarations.has(target))
          .flatMap((target) =>
            referenceEvidence.flatMap((where) => {
              const binding = proof.binding(call, target, where, written);
              return binding ? [{ call, target, binding }] : [];
            }),
          ),
      );
      const evidence = verified[0];
      if (verified.length !== 1 || !evidence) continue;
      const { call, target, binding } = evidence;
      if (
        result.unresolved.some((item) => {
          if (
            item.moduleId !== edge.moduleId ||
            (item.predicateIri !== edge.predicateIri && item.predicateIri !== bindingHasReference)
          )
            return false;
          const source = nodes.get(item.sourceId);
          return [
            ...evidenceOf(item.evidenceLinks),
            ...evidenceOf(source?.evidenceLinks ?? []),
          ].some(
            (span) =>
              span.path === call.path &&
              span.startByte <= binding.invocationStart &&
              binding.invocationStart < span.endByte,
          );
        })
      )
        continue;
      const caller = add(binding.caller, call, binding.invocationStart, 'call');
      const callee = add(
        binding.callee,
        target,
        binding.declarationStart,
        binding.callee.includes('.') ? 'method' : 'function',
      );
      const id = `call-${extractionDigest(`${scopeId}:${caller}:${callee}`).slice(0, 24)}`;
      const title = `${binding.caller} calls ${binding.callee}`.slice(0, 120);
      relationships.set(id, {
        id,
        scopeId,
        sourceElementId: caller,
        targetElementId: callee,
        evidenceClaimId: id,
        kind: 'Calls',
      });
      observations.set(id, {
        id,
        scopeId,
        title,
        description: 'The cited invocation resolves to the checked declaration.',
        status: 'supported',
        evidence: { ...call, claimId: id, scopeId },
        targetEvidence: { ...target, claimId: id, scopeId },
      });
      supported.add(edge.id);
      supported.add(referenceClaim.id);
      represented.add(from.id);
      represented.add(to.id);
      represented.add(reference.id);
    }
    return {
      map: {
        workspaceId: input.indexed.run.workspaceId,
        repositoryId: request.source.repositoryId,
        commit: request.source.revision,
        path: '.',
        scopes: [{ id: scopeId, label: request.scope.root, parentId: 'root' }],
        elements: [...elements.values()],
        relationships: [...relationships.values()],
        observations: [...observations.values()],
      },
      unexamined:
        observations.size === 0 &&
        (result.status === 'blocked' ||
          result.coverage.some(
            (item) => item.status === 'unexamined' || item.status === 'blocked',
          )) &&
        !result.coverage.some((item) => item.status === 'examined'),
      complete:
        result.status === 'complete-for-scope' &&
        result.unresolved.length === 0 &&
        result.limitations.length === 0 &&
        result.coverage.length > 0 &&
        result.coverage.every((item) => item.status === 'examined') &&
        supported.size === result.claims.length &&
        represented.size === result.nodes.length &&
        selected.size === new Set(result.coverage.map((item) => item.moduleId)).size,
    };
  }

  private async decode(digest: ArtifactDigest): Promise<unknown> {
    const bytes = await this.artifacts.read(digest);
    try {
      return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as unknown;
    } catch {
      return undefined;
    }
  }

  private matches(
    result: z.infer<typeof envelope>,
    request: ExtractionRequest,
    input: CheckExtractionCandidate,
  ): boolean {
    return (
      input.turn.artifactPath === extractionOutputPath(input.attempt) &&
      result.runId === input.indexed.run.runId &&
      request.runId === result.runId &&
      result.taskId === input.attempt.taskId &&
      request.taskId === result.taskId &&
      result.attemptId === input.attempt.attemptId &&
      request.attemptId === result.attemptId &&
      result.registryDigest === input.indexed.registry &&
      request.registryDigest === result.registryDigest &&
      result.requestDigest === request.requestDigest &&
      request.source.snapshotDigest === input.indexed.inventory &&
      request.source.revision === input.indexed.run.source.commit &&
      request.source.repositoryId === input.indexed.run.source.sourceCodeRepository.id &&
      canonicalExtractionJson(result.source) === canonicalExtractionJson(request.source)
    );
  }

  private async spans(
    input: CheckExtractionCandidate,
    request: ExtractionRequest,
    records: readonly z.infer<typeof span>[],
    signal: AbortSignal,
    contents = new Map<string, string>(),
  ): Promise<Map<string, CheckedSpan> | undefined> {
    const checked = new Map<string, CheckedSpan>();
    for (const item of records) {
      if (checked.has(item.id) || item.path.length > 240) return undefined;
      let text = contents.get(item.path);
      if (text === undefined) {
        const file = await this.bundle.source(request, input.attempt, item.path, signal);
        if (!file) return undefined;
        text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(file);
        contents.set(item.path, text);
      }
      const bytes = Buffer.from(text);
      if (
        item.fileSha256 !== extractionDigest(bytes) ||
        item.startByte >= item.endByte ||
        item.endByte > bytes.length
      )
        return undefined;
      const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
      let excerpt: string;
      let startLine: number;
      try {
        startLine = decoder.decode(bytes.subarray(0, item.startByte)).split('\n').length;
        excerpt = decoder.decode(bytes.subarray(item.startByte, item.endByte));
      } catch {
        return undefined;
      }
      const endLine = startLine + excerpt.replace(/\r?\n$/, '').split('\n').length - 1;
      if (
        endLine > 100_000 ||
        endLine - startLine + 1 > extractionEvidenceSpanLimits.lines ||
        excerpt.length > extractionEvidenceSpanLimits.characters
      )
        return undefined;
      checked.set(item.id, {
        workspaceId: input.indexed.run.workspaceId,
        revision: request.source.revision,
        path: item.path,
        startByte: item.startByte,
        endByte: item.endByte,
        startLine,
        endLine,
        excerpt,
        url: `${input.indexed.run.source.sourceCodeRepository.url}/blob/${request.source.revision}/${item.path.split('/').map(encodeURIComponent).join('/')}#L${startLine}-L${endLine}`,
      });
    }
    return checked;
  }
}
