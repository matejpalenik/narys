import {
  extractionOutputPath,
  incompleteCoverageReasons,
} from '../../application/extraction-ports';
import { z } from 'zod';
import type {
  AcceptedClaimReference,
  CheckedSeedProgress,
  CheckExtractionCandidate,
  CrossProjectEvidence,
  DeclinedClaim,
  ExtractionArtifacts,
  ExtractionPathCoverage,
  InvestigationDisposition,
  InvestigationSeed,
  RequiredClaimEvidence,
  SingleSessionDecisions,
} from '../../application/extraction-ports';
import { AnalysisPhase, AnalysisScopeStatus } from '../../domain/repository-analysis';
import type { ArtifactDigest, PinnedSourceWindow } from '../../application/repository-analysis';
import type {
  ArchitectureElement,
  ArchitectureRelationship,
  ArchitectureScope,
  Observation,
  StartingMap,
} from '../../domain/observations';
import { ArchitectureDisplayKind } from '../../domain/observations';
import {
  extractionDigest,
  canonicalExtractionJson,
  type ExtractionBundle,
  type ExtractionRequest,
} from './extraction-bundle';
import { OntologyEvidenceChecker, type CheckedSpan } from './ontology-evidence-checker';
import { OnboardingEvidenceRules } from './onboarding-evidence-rules';
import {
  isNextRoutingFile,
  type OnboardingEndpoint,
  type OnboardingHandoff,
  type OnboardingLocator,
} from './onboarding-evidence';
import { onboardingClaimRules } from './onboarding-claim-rules';
import { checkedBindingKey } from './cross-project-calls';
import type { ResolvedBinding } from '../../application/extraction-ports';
import { registeredSqliteMigrations, sqliteSchemaChanges } from './sqlite-ddl-evidence';

function covers(span: CheckedSpan, locator: OnboardingLocator): boolean {
  return (
    span.path === locator.path &&
    span.startByte <= locator.startByte &&
    span.endByte >= locator.endByte
  );
}

const checkedComponentKinds: Readonly<Record<string, ArchitectureDisplayKind>> = {
  Browser: ArchitectureDisplayKind.ClientApp,
  'Web server': ArchitectureDisplayKind.HttpServer,
  Worker: ArchitectureDisplayKind.Worker,
  SQLite: ArchitectureDisplayKind.Database,
  GitHub: ArchitectureDisplayKind.ExternalSystem,
  'Model providers': ArchitectureDisplayKind.ExternalSystem,
};

const sqliteTableType = 'urn:uuid:461ce55d-dfc0-49f0-9121-78807f25f264';
const migrationDefinition = 'urn:uuid:d660a36b-a021-4e6b-a76f-f890feca6837';
const schemaChange = 'urn:uuid:8eaa85a3-3faf-47b1-9cd9-53c753b0f771';
const specifiesSchemaChange = 'urn:uuid:96672eb9-873f-4870-b6cc-adf22a74f5d3';
const sqliteDetails = {
  column: {
    type: 'urn:uuid:9c28dbba-fc7c-4d2f-8a6f-590af825aa77',
    relation: 'urn:uuid:44021f5b-4b2b-4b31-bba8-aefb897ddbf1',
    label: 'Has column',
  },
  constraint: {
    type: 'urn:uuid:772efc5c-a15c-46fb-a210-b0bf272d6211',
    relation: 'urn:uuid:ea1ca59b-d1cf-4905-b764-65362bfcf898',
    label: 'Has constraint',
  },
  index: {
    type: 'urn:uuid:688e6075-5128-4b85-adc7-c30ad148c9a8',
    relation: 'urn:uuid:8509c0f7-cddd-4beb-9e04-22eb7ad4b370',
    label: 'Indexes',
  },
} as const;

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
  gaps: z.array(z.object({ scopeId: z.string(), detail: z.string() })),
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
      reason: z.string().optional(),
      detail: z.string().optional(),
    }),
  ),
  coverage: z.array(
    z.object({
      scopeId: z.string(),
      seedId: z.string(),
      moduleId: z.string(),
      status: z.string(),
      reason: z.string(),
      reasonCode: z.enum(incompleteCoverageReasons).optional(),
    }),
  ),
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
      result.scopes[0]?.root !== request.scope.root ||
      result.gaps.some(({ scopeId }) => scopeId !== request.scope.id)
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
        readonly pathCoverage?: readonly ExtractionPathCoverage[];
        readonly crossProjectEvidence?: readonly CrossProjectEvidence[];
        readonly resolvedBindings?: readonly ResolvedBinding[];
        readonly continuationPaths?: readonly string[];
        readonly dispositions?: readonly InvestigationDisposition[];
        readonly decisions?: SingleSessionDecisions;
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
    const offsets = new Map<string, number>();
    const spans = await this.spans(input, request, result.evidence, signal, contents, offsets);
    if (!spans) return undefined;
    const proposedNodes = new Map(result.nodes.map((node) => [node.id, node]));
    const claims = new Set(result.claims.map((item) => item.id));
    if (
      proposedNodes.size !== result.nodes.length ||
      claims.size !== result.claims.length ||
      result.nodes.some((node) => !selected.has(node.moduleId)) ||
      result.claims.some(
        (item) =>
          !proposedNodes.has(item.sourceId) ||
          !proposedNodes.has(item.targetId) ||
          !selected.has(item.moduleId),
      )
    )
      return undefined;
    const checkedLinks = (links: readonly z.infer<typeof link>[]): boolean =>
      links.every(({ evidenceId }) => spans.has(evidenceId));
    const nodes = new Map(
      result.nodes.flatMap((node) =>
        checkedLinks(node.evidenceLinks) ? [[node.id, node] as const] : [],
      ),
    );
    const admittedCandidates = result.claims.filter(
      (item) =>
        nodes.has(item.sourceId) && nodes.has(item.targetId) && checkedLinks(item.evidenceLinks),
    );
    const checkedCandidates = new Set(admittedCandidates.map(({ id }) => id));
    const handoffDecisions = new Map<string, DeclinedClaim>();
    const acceptedClaims = new Map<string, AcceptedClaimReference>();
    const acceptedSpans = new Map<string, readonly CheckedSpan[]>();
    const resolvedCandidateKeys = new Set<string>();
    const resolvedBindings = new Map<string, ResolvedBinding>();
    if (
      result.coverage.some(
        (item) =>
          item.scopeId !== request.scope.id ||
          (item.reasonCode !== undefined &&
            !['partial', 'unexamined', 'blocked'].includes(item.status)) ||
          (request.scope.seedIds !== undefined && !request.scope.seedIds.includes(item.seedId)) ||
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
        !input.attempt.investigation?.ranges?.some((range) => range.path === path) &&
        (/\.[cm]?tsx?$/.test(path) ||
          path.endsWith('package.json') ||
          isNextRoutingFile(request.scope.root, path))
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
      input.attempt.assignment?.version === 3 || input.attempt.compilerAssignmentVersion === 2
        ? await this.bundle.compilerImports(request)
        : undefined;
    const proof = new OntologyEvidenceChecker(projectSource, imports, offsets);
    const elements = new Map<string, ArchitectureElement>();
    const relationships = new Map<string, ArchitectureRelationship>();
    const observations = new Map<string, Observation>();
    const scopeId = input.attempt.investigation?.projectScopeId ?? request.scope.id;
    const graphScopes = new Map<string, ArchitectureScope>([
      [scopeId, { id: scopeId, label: request.scope.root, parentId: 'root' }],
    ]);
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
    const richGraph = Boolean(
      input.attempt.workContext &&
      input.attempt.proofProfile === this.bundle.singleSessionProofProfile,
    );
    const backendApplies =
      selected.has('backend') &&
      (proof.hasHttpEntry(request.scope.root, projectSource) ||
        OnboardingEvidenceRules.hasFastifyRoute(request.scope.root, projectSource));
    const evidenceOf = (links: readonly z.infer<typeof link>[], roles: readonly string[] = []) => [
      ...new Set(
        links
          .filter((item) => item.role === sourceEvidence || roles.includes(item.role))
          .map((item) => spans.get(item.evidenceId))
          .filter((item) => item !== undefined),
      ),
    ];
    const sqlNode = (node: (typeof result.nodes)[number] | undefined, type: string) =>
      node?.moduleId === 'sql_database' &&
      node.ruleId === type &&
      node.typeIris.includes(type) &&
      !result.unresolved.some(
        (issue) => issue.sourceId === node.id && issue.reason === 'conflicting-evidence',
      );

    const proposedHandoffs = admittedCandidates.filter((edge) =>
      Object.values(onboardingClaimRules).some(
        ({ module, predicate }) => edge.moduleId === module && edge.predicateIri === predicate,
      ),
    );
    const sqlProposals = richGraph
      ? admittedCandidates.filter(
          ({ moduleId, predicateIri }) =>
            moduleId === 'sql_database' &&
            (predicateIri === specifiesSchemaChange ||
              Object.values(sqliteDetails).some(({ relation }) => relation === predicateIri)),
        )
      : [];
    if (proposedHandoffs.length > 0 || sqlProposals.length > 0) {
      const prior = sqlProposals.length
        ? await this.bundle.acceptedClaims(input.attempt, request)
        : undefined;
      const elementId = (endpoint: OnboardingEndpoint, suffix: readonly unknown[] = []) =>
        `element-${extractionDigest(JSON.stringify([scopeId, endpoint.role, endpoint.anchor.path, endpoint.anchor.startByte, ...suffix])).slice(0, 24)}`;
      const handoffId = (handoff: OnboardingHandoff, from: string, to: string) =>
        `handoff-${extractionDigest(JSON.stringify([handoff.kind, from, to, handoff.evidence])).slice(0, 24)}`;

      const openScope = (ownerId: string) => {
        const owner = elements.get(ownerId);
        if (!owner) throw new Error('Checked scope owner is unavailable.');
        const childScope = `details-${ownerId}`;
        graphScopes.set(childScope, { id: childScope, label: owner.name, parentId: owner.scopeId });
        elements.set(ownerId, { ...owner, expandableScopeId: childScope });
        const fact = observations.get(owner.evidenceClaimId);
        if (fact?.evidence)
          observations.set(fact.id, {
            ...fact,
            scopeId: childScope,
            evidence: { ...fact.evidence, scopeId: childScope },
          });
        return childScope;
      };
      const mount = (
        endpoint: OnboardingEndpoint,
        evidence: CheckedSpan,
        kind?: ArchitectureDisplayKind,
        parent?: string,
        newOccurrence = false,
      ) => {
        const group = `component-${extractionDigest(scopeId + ':' + endpoint.role).slice(0, 24)}`;
        const groupElementId = `group-${group}`;
        const checkedKind = input.attempt.workContext && checkedComponentKinds[endpoint.role];
        const id = elementId(endpoint, newOccurrence ? [kind, endpoint.anchor.endByte] : []);
        const evidenceClaimId = `claim-${id}`;
        graphScopes.set(group, { id: group, label: endpoint.role, parentId: 'root' });
        if (!elements.has(groupElementId)) {
          const groupClaimId = richGraph ? `claim-${groupElementId}` : evidenceClaimId;
          elements.set(groupElementId, {
            id: groupElementId,
            scopeId: 'root',
            name: endpoint.role,
            expandableScopeId: group,
            responsibility: endpoint.role,
            evidenceClaimId: groupClaimId,
            ...(checkedKind && { presentation: { kind: checkedKind } }),
          });
          if (richGraph)
            observations.set(groupClaimId, {
              id: groupClaimId,
              scopeId: group,
              title: endpoint.role,
              description: `Source-backed responsibilities of ${endpoint.role}.`,
              status: 'supported',
              evidence: { ...evidence, claimId: groupClaimId, scopeId: group },
            });
        }
        const previous = elements.get(id);
        const ownerScope = parent ?? previous?.scopeId ?? group;
        const evidenceScope = previous?.expandableScopeId ?? ownerScope;
        elements.set(id, {
          ...previous,
          id,
          scopeId: ownerScope,
          name: endpoint.label,
          responsibility: endpoint.label,
          evidenceClaimId,
          ...(richGraph && kind && { presentation: { kind } }),
        });
        observations.set(evidenceClaimId, {
          id: evidenceClaimId,
          scopeId: evidenceScope,
          title: endpoint.label.slice(0, 120),
          description: endpoint.label,
          status: 'supported',
          evidence: { ...evidence, claimId: evidenceClaimId, scopeId: evidenceScope },
        });
        return { id, groupElementId };
      };
      const publishSqliteDetail = (
        handoff: OnboardingHandoff,
        table: { id: string },
        tableEvidence: CheckedSpan,
      ) => {
        const tableEndpoint = handoff.kind === 'api-sqlite' ? handoff.target : handoff.source;
        const stamped = (item: CheckedSpan, role: string, claimId: string) => ({
          ...item,
          role,
          claimId,
          scopeId: 'root',
        });
        for (const detail of proof.sqliteTableDetails(tableEndpoint.anchor)) {
          const rule = sqliteDetails[detail.kind];
          const reverse = detail.kind === 'index';
          for (const proposal of sqlProposals) {
            if (
              supported.has(proposal.id) ||
              proposal.moduleId !== 'sql_database' ||
              proposal.ruleId !== rule.relation ||
              proposal.predicateIri !== rule.relation ||
              proposal.basis !== 'declaration' ||
              Object.keys(proposal.qualifiers).length
            )
              continue;
            const declaration = nodes.get(reverse ? proposal.targetId : proposal.sourceId);
            const child = nodes.get(reverse ? proposal.sourceId : proposal.targetId);
            if (
              !declaration ||
              !child ||
              !sqlNode(declaration, sqliteTableType) ||
              !sqlNode(child, rule.type) ||
              !evidenceOf(declaration.evidenceLinks).some((span) =>
                covers(span, tableEndpoint.anchor),
              )
            )
              continue;
            const evidence = evidenceOf(child.evidenceLinks).find((span) =>
              covers(span, detail.anchor),
            );
            const proofSpans = evidenceOf(proposal.evidenceLinks);
            if (
              !evidence ||
              !proofSpans.some((span) => covers(span, detail.anchor)) ||
              !proofSpans.some((span) => covers(span, tableEndpoint.anchor))
            )
              continue;
            const member = mount(
              { role: 'SQLite', label: detail.name, anchor: detail.anchor },
              evidence,
              detail.kind,
              openScope(table.id),
              true,
            );
            const relationId = `structure-${member.id}`;
            const sourceId = reverse ? member.id : table.id;
            const targetId = reverse ? table.id : member.id;
            relationships.set(relationId, {
              id: relationId,
              scopeId: 'root',
              kind: rule.label,
              predicateIri: rule.relation,
              sourceElementId: sourceId,
              targetElementId: targetId,
              evidenceClaimId: relationId,
            });
            observations.set(relationId, {
              id: relationId,
              scopeId: 'root',
              title: rule.label,
              description: `${tableEndpoint.label}: ${detail.name}`,
              status: 'supported',
              evidence: stamped(reverse ? evidence : tableEvidence, 'Source', relationId),
              targetEvidence: stamped(reverse ? tableEvidence : evidence, 'Target', relationId),
            });
            supported.add(proposal.id);
            represented.add(declaration.id);
            represented.add(child.id);
            acceptedClaims.set(relationId, {
              id: relationId,
              ruleId: rule.relation,
              sourceId,
              targetId,
            });
            acceptedSpans.set(relationId, [tableEvidence, evidence]);
          }
        }
        const migration = handoff.sqliteMigration;
        if (migration && selected.has('sql_database')) {
          const journal = `${migration.directory}/meta/_journal.json`;
          const definitions = registeredSqliteMigrations(contents.get(journal) ?? '');
          for (const proposal of sqlProposals) {
            if (
              supported.has(proposal.id) ||
              proposal.moduleId !== 'sql_database' ||
              proposal.ruleId !== specifiesSchemaChange ||
              proposal.predicateIri !== specifiesSchemaChange ||
              proposal.basis !== 'declaration' ||
              Object.keys(proposal.qualifiers).length
            )
              continue;
            const definition = nodes.get(proposal.sourceId);
            const change = nodes.get(proposal.targetId);
            if (
              !definition ||
              !change ||
              !sqlNode(definition, migrationDefinition) ||
              !sqlNode(change, schemaChange)
            )
              continue;
            const definitionProof = evidenceOf(definition.evidenceLinks);
            const relationProof = evidenceOf(proposal.evidenceLinks);
            const changeProof = evidenceOf(change.evidenceLinks);
            const runnerEvidence = relationProof.find((span) => covers(span, migration.invocation));
            const commandEvidence = relationProof.find((span) => covers(span, migration.command));
            if (!runnerEvidence || !commandEvidence) continue;
            for (const file of definitions) {
              const path = `${migration.directory}/${file}`;
              const migrationSource = contents.get(path);
              if (!migrationSource || offsets.has(path)) continue;
              const registration = definitionProof.find(
                (span) =>
                  span.path === journal && span.excerpt.includes(JSON.stringify(file.slice(0, -4))),
              );
              if (!registration || !relationProof.includes(registration)) continue;
              for (const effect of sqliteSchemaChanges(migrationSource)) {
                // A bound table is required even if another database has a table of the same name.
                if (effect.table !== tableEndpoint.label) continue;
                const anchor = { path, startByte: effect.startByte, endByte: effect.endByte };
                const statement = changeProof.find(
                  (span) =>
                    covers(span, anchor) &&
                    span.startByte === anchor.startByte &&
                    span.endByte === anchor.endByte,
                );
                if (!statement || !relationProof.some((span) => covers(span, anchor))) continue;
                const runner = mount(
                  {
                    role: 'SQLite',
                    label: 'Apply schema migrations',
                    anchor: migration.invocation,
                  },
                  runnerEvidence,
                  ArchitectureDisplayKind.MigrationRunner,
                  undefined,
                  true,
                );
                const script = mount(
                  { role: 'SQLite', label: file, anchor: { path, startByte: 0, endByte: 0 } },
                  statement,
                  ArchitectureDisplayKind.Migration,
                  openScope(runner.id),
                  true,
                );
                const label = effect.kind === 'alters-table' ? 'Alters' : 'Creates';
                const member = mount(
                  { role: 'SQLite', label: `${label} ${effect.name}`, anchor },
                  statement,
                  ArchitectureDisplayKind.WorkflowStep,
                  openScope(table.id),
                  true,
                );
                const relationId = `ddl-${extractionDigest(JSON.stringify([script.id, member.id])).slice(0, 24)}`;
                relationships.set(relationId, {
                  id: relationId,
                  scopeId: 'root',
                  kind: label,
                  predicateIri: specifiesSchemaChange,
                  sourceElementId: script.id,
                  targetElementId: member.id,
                  evidenceClaimId: relationId,
                });
                observations.set(relationId, {
                  id: relationId,
                  scopeId: 'root',
                  title: `${label} ${effect.name}`,
                  description: `The configured SQLite migration specifies this change to ${effect.table}.`,
                  status: 'supported',
                  evidence: stamped(registration, 'Registered migration', relationId),
                  targetEvidence: stamped(statement, 'Schema change', relationId),
                  additionalEvidence: [
                    stamped(runnerEvidence, 'Migration runner', relationId),
                    stamped(commandEvidence, 'Migration entry', relationId),
                  ],
                });
                supported.add(proposal.id);
                represented.add(definition.id);
                represented.add(change.id);
                acceptedClaims.set(relationId, {
                  id: relationId,
                  ruleId: specifiesSchemaChange,
                  sourceId: script.id,
                  targetId: member.id,
                });
                acceptedSpans.set(relationId, [
                  registration,
                  statement,
                  runnerEvidence,
                  commandEvidence,
                ]);
              }
            }
          }
        }
      };
      let routingComplete: boolean | undefined;
      for (const handoff of proof.onboardingHandoffs(
        request.scope.root,
        projectSource,
        Boolean(input.attempt.workContext),
      )) {
        if (handoff.kind === 'browser-api' || handoff.kind === 'sign-in-provider') {
          routingComplete ??= await this.bundle.hasCompleteRoutingContext(
            input.attempt,
            request,
            projectSource,
            signal,
          );
          if (!routingComplete) continue;
        }
        const rule = onboardingClaimRules[handoff.kind];
        for (const claim of proposedHandoffs) {
          if (
            claim.moduleId !== rule.module ||
            claim.ruleId !== rule.predicate ||
            claim.predicateIri !== rule.predicate ||
            claim.basis !== 'possible-behavior' ||
            Object.keys(claim.qualifiers).length !== 0 ||
            result.unresolved.some(
              (item) =>
                item.sourceId === claim.sourceId &&
                item.moduleId === rule.module &&
                item.predicateIri === rule.predicate,
            )
          )
            continue;
          const from = nodes.get(claim.sourceId);
          const to = nodes.get(claim.targetId);
          if (
            !from ||
            !to ||
            from.moduleId !== rule.from[0] ||
            to.moduleId !== rule.to[0] ||
            from.ruleId !== rule.from[1] ||
            to.ruleId !== rule.to[1] ||
            from.typeIris.length !== 1 ||
            from.typeIris[0] !== rule.from[1] ||
            to.typeIris.length !== 1 ||
            to.typeIris[0] !== rule.to[1]
          )
            continue;
          const supportsRole = (
            refs: readonly z.infer<typeof link>[],
            role: string,
            range: OnboardingLocator,
          ) =>
            refs.flatMap((ref) => {
              const checked = spans.get(ref.evidenceId);
              return ref.role === role && checked && covers(checked, range) ? [checked] : [];
            })[0];
          const decisive = handoff.evidence.map((range) => ({
            range,
            span: supportsRole(claim.evidenceLinks, range.role, range),
          }));
          const sourceRole = handoff.evidence.find(({ role }) => role === rule.from[2]);
          const targetRole = handoff.evidence.find(({ role }) => role === rule.to[2]);
          const sourceProof =
            sourceRole && supportsRole(from.evidenceLinks, rule.from[2], sourceRole);
          const targetProof = targetRole && supportsRole(to.evidenceLinks, rule.to[2], targetRole);
          const candidateKey = input.attempt.workContext
            ? extractionDigest(
                canonicalExtractionJson([
                  input.attempt.run.runId,
                  scopeId,
                  handoff.kind,
                  handoff.source.anchor,
                  handoff.target.anchor,
                  handoff.evidence,
                ]),
              )
            : undefined;
          if (candidateKey && decisive.some(({ span }) => span)) {
            const missingEvidence: RequiredClaimEvidence[] = [];
            const report = (
              owner: RequiredClaimEvidence['owner'],
              locator: OnboardingLocator & { role: string },
            ) => {
              const text = projectSource.get(locator.path);
              if (!text || !request.scope.allowedPaths.includes(locator.path)) return;
              missingEvidence.push({
                candidateKey,
                ruleId: rule.predicate,
                owner,
                role: locator.role,
                region: {
                  path: locator.path,
                  startByte: locator.startByte,
                  endByte: locator.endByte,
                  fileSha256: extractionDigest(Buffer.from(text)),
                },
              });
            };
            const anchored =
              decisive.some(({ span }) => span && covers(span, handoff.source.anchor)) &&
              decisive.some(({ span }) => span && covers(span, handoff.target.anchor));
            if (anchored) {
              for (const { span, range } of decisive) if (!span) report('relationship', range);
              if (sourceRole && !sourceProof) report('source', sourceRole);
              if (targetRole && !targetProof) report('target', targetRole);
              if (missingEvidence.length)
                handoffDecisions.set(claim.id, {
                  localId: claim.id,
                  ruleId: rule.predicate,
                  reason: 'missing-evidence-role',
                  missingEvidence,
                });
            }
          }
          if (decisive.some(({ span }) => !span)) continue;
          if (!sourceProof || !targetProof) continue;
          const origin = decisive.find(
            ({ span }) => span && covers(span, handoff.source.anchor),
          )?.span;
          const destination = decisive.find(
            ({ span }) => span && covers(span, handoff.target.anchor),
          )?.span;
          if (!origin || !destination) continue;

          const route = (endpoint: OnboardingEndpoint) =>
            /^(?:GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS) \//.test(endpoint.label);
          const display = (endpoint: OnboardingEndpoint, role: string): ArchitectureDisplayKind => {
            if (route(endpoint)) return ArchitectureDisplayKind.HttpOperation;
            if (role === 'configure-gate' || role === 'permission-gate')
              return ArchitectureDisplayKind.AuthorizationGate;
            if (role === 'queued-write' || role === 'write-effect')
              return ArchitectureDisplayKind.Table;
            if (endpoint.role === 'Worker') return ArchitectureDisplayKind.WorkerInvocation;
            if (endpoint.role === 'GitHub' || endpoint.role === 'Model providers')
              return ArchitectureDisplayKind.IntegrationOperation;
            return ArchitectureDisplayKind.WorkflowStep;
          };
          const source = mount(handoff.source, origin, display(handoff.source, rule.from[2]));
          const ownsGate = richGraph && handoff.kind === 'workspace-configure-guard';
          const workerEntry =
            richGraph && handoff.kind === 'sqlite-worker'
              ? decisive.find(({ range }) => range.role === 'worker-entry')
              : undefined;
          const dispatch =
            workerEntry?.span &&
            mount(
              {
                role: 'Worker',
                label: 'Dispatch due work',
                anchor: workerEntry.range,
              },
              workerEntry.span,
              ArchitectureDisplayKind.WorkerInvocation,
              undefined,
              true,
            );
          const parent = ownsGate
            ? openScope(source.id)
            : dispatch
              ? openScope(dispatch.id)
              : undefined;
          const target = mount(
            handoff.target,
            destination,
            display(handoff.target, rule.to[2]),
            parent,
          );
          const id = handoffId(handoff, source.id, target.id);
          const stamped = (item: CheckedSpan, role: string, claimId = id) => ({
            ...item,
            claimId,
            scopeId: 'root',
            role,
          });
          relationships.set(id, {
            id,
            scopeId: 'root',
            kind: rule.view,
            evidenceClaimId: id,
            sourceElementId: source.id,
            targetElementId: target.id,
            sourceGroupElementId: source.groupElementId,
            targetGroupElementId: target.groupElementId,
            ...(richGraph && { predicateIri: rule.predicate }),
            ...(ownsGate && { presentation: { kind: 'flow-entry' } }),
          });
          observations.set(id, {
            id,
            scopeId: 'root',
            title: `${handoff.source.label} → ${handoff.target.label}`.slice(0, 120),
            status: 'supported',
            description: rule.description,
            evidence: stamped(origin, 'Source'),
            targetEvidence: stamped(destination, 'Target'),
            additionalEvidence: decisive.flatMap(({ span, range }) =>
              span && span !== origin && span !== destination ? [stamped(span, range.role)] : [],
            ),
          });
          supported.add(claim.id);
          if (candidateKey) {
            resolvedCandidateKeys.add(candidateKey);
            for (const { path } of handoff.evidence)
              resolvedBindings.set(candidateKey + ':' + path, {
                key: candidateKey,
                path,
                projectScopeId: scopeId,
              });
          }
          acceptedClaims.set(id, {
            id,
            ruleId: rule.predicate,
            sourceId: source.id,
            targetId: target.id,
          });
          acceptedSpans.set(
            id,
            decisive.flatMap(({ span }) => (span ? [span] : [])),
          );
          if (dispatch) {
            const entry = `dispatch-${id}`;
            relationships.set(entry, {
              id: entry,
              scopeId: 'root',
              kind: 'Claims due work',
              evidenceClaimId: id,
              sourceElementId: dispatch.id,
              targetElementId: target.id,
              presentation: { kind: 'flow-entry' },
            });
          }
          if (ownsGate && parent && handoff.validation) {
            const { guard, rejection } = handoff.validation;
            const guardSpan = supportsRole(claim.evidenceLinks, 'validation-guard', guard);
            const rejectionSpan = supportsRole(
              claim.evidenceLinks,
              'validation-rejection',
              rejection,
            );
            if (guardSpan && rejectionSpan) {
              const validate = mount(
                { role: 'Web server', label: 'Validate the setup request', anchor: guard },
                guardSpan,
                ArchitectureDisplayKind.AuthorizationGate,
                parent,
                true,
              );
              const reject = mount(
                {
                  role: 'Web server',
                  label: 'Stop setup on validation failure',
                  anchor: rejection,
                },
                rejectionSpan,
                ArchitectureDisplayKind.HttpResponse,
                parent,
                true,
              );
              for (const [endpoint, span, condition] of [
                [target.id, destination, 'Valid request'],
                [reject.id, rejectionSpan, 'Invalid request'],
              ] as const) {
                const branchId = `branch-${validate.id}-${endpoint}`;
                const continuing = endpoint === target.id;
                const description = continuing
                  ? 'A valid request can reach the checked configure-permission gate.'
                  : 'The failed validation path returns before reaching configuration.';
                relationships.set(branchId, {
                  id: branchId,
                  scopeId: parent,
                  kind: condition,
                  evidenceClaimId: branchId,
                  sourceElementId: validate.id,
                  targetElementId: endpoint,
                  presentation: {
                    kind: 'flow-step',
                    condition,
                    ...(!continuing && { route: 'side' }),
                  },
                });
                observations.set(branchId, {
                  id: branchId,
                  scopeId: parent,
                  title: condition,
                  description,
                  status: 'supported',
                  evidence: {
                    ...stamped(guardSpan, 'Validation guard', branchId),
                    scopeId: parent,
                  },
                  targetEvidence: {
                    ...stamped(span, 'Branch destination', branchId),
                    scopeId: parent,
                  },
                  ...(continuing && {
                    additionalEvidence: [
                      {
                        ...stamped(rejectionSpan, 'Invalid branch return', branchId),
                        scopeId: parent,
                      },
                    ],
                  }),
                });
              }
              const entry = relationships.get(id);
              if (entry) {
                const validationEntry = `entry-${validate.id}`;
                relationships.set(validationEntry, {
                  id: validationEntry,
                  scopeId: 'root',
                  kind: 'Validates request',
                  evidenceClaimId: validationEntry,
                  sourceElementId: source.id,
                  targetElementId: validate.id,
                  presentation: { kind: 'flow-entry' },
                });
                observations.set(validationEntry, {
                  id: validationEntry,
                  scopeId: 'root',
                  title: 'Validate the setup request',
                  status: 'supported',
                  description:
                    'The mounted setup operation tests its parsed request before configuration.',
                  evidence: stamped(origin, 'Operation', validationEntry),
                  targetEvidence: stamped(guardSpan, 'Validation guard', validationEntry),
                  additionalEvidence: [
                    stamped(rejectionSpan, 'Invalid branch return', validationEntry),
                  ],
                });
                relationships.set(id, { ...entry, presentation: { kind: 'dependency' } });
              }
            }
          }
          if (richGraph && handoff.kind === 'api-sqlite') {
            const transaction = decisive.find(({ range }) => range.role === 'transaction');
            const write = decisive.find(({ range }) => range.role === 'write-effect');
            if (transaction?.span && write?.span) {
              const step = mount(
                {
                  role: 'SQLite',
                  label: `Queue ${handoff.target.label} atomically`,
                  anchor: transaction.range,
                },
                transaction.span,
                ArchitectureDisplayKind.Transaction,
              );
              const effect = mount(
                {
                  role: 'SQLite',
                  label: `Write ${handoff.target.label}`,
                  anchor: write.range,
                },
                write.span,
                ArchitectureDisplayKind.WorkflowStep,
                openScope(step.id),
              );
              const writeId = `write-${id}`;
              relationships.set(writeId, {
                id: writeId,
                scopeId: 'root',
                kind: 'Writes',
                evidenceClaimId: id,
                sourceElementId: effect.id,
                targetElementId: target.id,
              });
            }
          }
          if (
            sqlProposals.length &&
            (handoff.kind === 'api-sqlite' || handoff.kind === 'sqlite-worker')
          ) {
            const table = handoff.kind === 'api-sqlite' ? target : source;
            const evidence = decisive.find(({ range }) => range.role === 'table-binding')?.span;
            if (evidence) publishSqliteDetail(handoff, table, evidence);
          }
          represented.add(from.id);
          represented.add(to.id);
        }
        if (prior?.size && (handoff.kind === 'api-sqlite' || handoff.kind === 'sqlite-worker')) {
          const sourceId = elementId(handoff.source);
          const targetId = elementId(handoff.target);
          const id = handoffId(handoff, sourceId, targetId);
          const checked = prior.get(id);
          if (
            acceptedClaims.has(id) ||
            checked?.sourceId !== sourceId ||
            checked.targetId !== targetId ||
            checked.ruleId !== rule.predicate
          )
            continue;
          const endpoint = handoff.kind === 'api-sqlite' ? handoff.target : handoff.source;
          const evidence = [...spans.values()].find((span) => covers(span, endpoint.anchor));
          if (evidence)
            publishSqliteDetail(
              handoff,
              mount(endpoint, evidence, ArchitectureDisplayKind.Table),
              evidence,
            );
        }
      }
    }

    const projectScopeId = input.attempt.investigation?.projectScopeId;
    const bindingKey = (path: string, start: number, written: string) =>
      checkedBindingKey(
        input.indexed.run,
        projectScopeId ?? request.scope.id,
        input.attempt.assignment?.manifest,
        path,
        start,
        written,
      );
    for (const edge of admittedCandidates) {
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
      const outgoing = admittedCandidates.filter(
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
      const callSites = admittedCandidates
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
      acceptedClaims.set(id, { id, ruleId: edge.ruleId, sourceId: caller, targetId: callee });
      acceptedSpans.set(id, [call, target]);
      supported.add(referenceClaim.id);
      represented.add(from.id);
      represented.add(to.id);
      represented.add(reference.id);
      if (projectScopeId) {
        const key = bindingKey(call.path, binding.invocationStart, written);
        resolvedBindings.set(key, { key, projectScopeId, path: call.path });
      }
    }
    const assignment = input.attempt.investigation;
    const paths = assignment?.followUp
      ? (assignment.followUp.seeds?.map(({ path }) => path) ?? [assignment.followUp.seed])
      : assignment?.ownedPaths;
    const crossProjectEvidence: CrossProjectEvidence[] = [];
    const pendingBindings: ExtractionPathCoverage[] = [];
    if (paths && selected.has('backend')) {
      const owned = new Set(paths);
      for (const endpoint of nodes.values()) {
        if (
          endpoint.moduleId !== 'backend' ||
          endpoint.ruleId !== callable ||
          !endpoint.typeIris.includes(callable)
        )
          continue;
        for (const declaration of evidenceOf(endpoint.evidenceLinks, [
          'declaration',
          'implementation-declaration',
        ])) {
          if (!owned.has(declaration.path) || !proof.declarationAt(declaration)) continue;
          crossProjectEvidence.push({ kind: 'declaration', declaration });
          represented.add(endpoint.id);
        }
      }
      for (const edge of admittedCandidates) {
        if (
          !backendApplies ||
          edge.moduleId !== 'backend' ||
          edge.ruleId !== callTargetReference ||
          edge.predicateIri !== callTargetReference ||
          edge.basis !== 'possible-behavior' ||
          Object.keys(edge.qualifiers).length
        )
          continue;
        const from = nodes.get(edge.sourceId);
        const to = nodes.get(edge.targetId);
        const written = to?.attributes[writtenText];
        if (
          from?.moduleId !== 'backend' ||
          from.ruleId !== callSite ||
          !from.typeIris.includes(callSite) ||
          to?.moduleId !== 'backend' ||
          to.ruleId !== writtenCall ||
          !to.typeIris.includes(writtenCall) ||
          typeof written !== 'string'
        )
          continue;
        if (
          result.unresolved.some(
            (issue) =>
              issue.reason === 'conflicting-evidence' &&
              (issue.sourceId === from.id || issue.sourceId === to.id),
          )
        )
          continue;
        const roles = ['written-reference', 'written-call-target'];
        const references = evidenceOf(to.evidenceLinks, roles).filter((reference) =>
          evidenceOf(edge.evidenceLinks, roles).includes(reference),
        );
        for (const call of evidenceOf(from.evidenceLinks, ['invocation'])) {
          if (!owned.has(call.path)) continue;
          const matches = references.filter(
            (reference) => reference.path === call.path && proof.callAt(call, reference, written),
          );
          const [reference] = matches;
          if (matches.length !== 1 || !reference) continue;
          const invocation = proof.callAt(call, reference, written);
          if (!invocation) continue;
          const offset = Buffer.byteLength(
            invocation.getSourceFile().text.slice(0, invocation.getStart()),
          );
          const key = bindingKey(call.path, offset, written);
          if (!resolvedBindings.has(key)) {
            crossProjectEvidence.push({ kind: 'invocation', call, reference, written, key });
            pendingBindings.push({
              path: call.path,
              phase: AnalysisPhase.Verification,
              status: AnalysisScopeStatus.Unresolved,
              reason: 'binding-target-unresolved',
              binding: key,
            });
          }
          supported.add(edge.id);
          represented.add(from.id);
          represented.add(to.id);
        }
      }
    }
    const pathCoverage: ExtractionPathCoverage[] = [...pendingBindings];
    const continuationPaths = new Set<string>();
    const dispositions: InvestigationDisposition[] = [];
    const seedProgress: CheckedSeedProgress[] = [];
    if (paths) {
      const gapByPath = new Map<string, Set<string>>();
      const evidencePaths = new Map(result.evidence.map(({ id, path }) => [id, path]));
      const recordGap = (links: readonly z.infer<typeof link>[], reason: string) => {
        for (const { evidenceId } of links) {
          const path = evidencePaths.get(evidenceId);
          if (!path) continue;
          const reasons = gapByPath.get(path) ?? new Set<string>();
          reasons.add(reason);
          gapByPath.set(path, reasons);
        }
      };
      for (const endpoint of result.nodes)
        if (!nodes.has(endpoint.id)) recordGap(endpoint.evidenceLinks, 'incomplete-source-proof');
      for (const issue of result.unresolved)
        recordGap(issue.evidenceLinks, issue.detail ?? issue.reason ?? 'incomplete-source-proof');
      for (const claim of result.claims) {
        if (supported.has(claim.id)) continue;
        const missing = handoffDecisions.get(claim.id)?.missingEvidence;
        if (!missing?.length) {
          recordGap(claim.evidenceLinks, 'incomplete-source-proof');
          continue;
        }
        for (const { candidateKey, region } of missing) {
          if (!paths.includes(region.path)) continue;
          pathCoverage.push({
            path: region.path,
            phase: AnalysisPhase.Verification,
            status: AnalysisScopeStatus.Unresolved,
            reason: 'missing-evidence-role',
            binding: candidateKey,
          });
        }
      }
      const seeds: readonly InvestigationSeed[] =
        assignment?.seeds ??
        paths.map((path) => ({
          path,
          id: `seed-${extractionDigest(path).slice(0, 24)}`,
        }));
      const coverageBySeed = Map.groupBy(result.coverage, ({ seedId }) => seedId);
      const factsByPath = new Map<string, { id: string; span: CheckedSpan }[]>();
      for (const [id, evidence] of acceptedSpans) {
        for (const span of evidence) {
          const recorded = factsByPath.get(span.path) ?? [];
          recorded.push({ id, span });
          factsByPath.set(span.path, recorded);
        }
      }
      const single = input.attempt.projectSessionKey !== undefined;
      const verifiedUnbound = Map.groupBy(
        crossProjectEvidence.flatMap((item) => (item.kind === 'invocation' ? [item.call] : [])),
        ({ path }) => path,
      );
      for (const { path, id: seedId, anchor } of seeds) {
        const rows = coverageBySeed.get(seedId) ?? [];
        const knownGap = assignment?.gaps.find((gap) => gap.path === path);
        const checkedTerminal = (
          reasonCode: z.infer<typeof fragment>['coverage'][number]['reasonCode'],
        ) =>
          (reasonCode === 'input-unavailable' && knownGap !== undefined) ||
          (reasonCode === 'binding-unproved' &&
            (verifiedUnbound.get(path) ?? []).some(
              ({ startByte, endByte }) =>
                !anchor || (anchor.startByte <= startByte && anchor.endByte >= endByte),
            ));
        const unfinished = rows.find(
          ({ status, reason, reasonCode }) =>
            (status === 'partial' || status === 'unexamined' || (single && status === 'blocked')) &&
            (single
              ? !checkedTerminal(reasonCode)
              : reason === 'tool-budget' || reason === 'output-budget'),
        );
        const pending = rows.length === 0 || unfinished !== undefined;
        if (pending) continuationPaths.add(path);
        const omitted = new Set(
          rows
            .filter((row) => row.status === 'unexamined' || row.status === 'blocked')
            .map(({ reason, reasonCode }) =>
              reasonCode === 'input-unavailable' && knownGap ? knownGap.reason : reason,
            ),
        );
        if (rows.length === 0) omitted.add('scope-unexamined');
        for (const reason of omitted)
          pathCoverage.push({
            path,
            phase: AnalysisPhase.Extraction,
            status: AnalysisScopeStatus.Unexamined,
            reason,
          });
        const unresolved = new Set([
          ...(gapByPath.get(path) ?? []),
          ...rows
            .filter((row) => row.status === 'partial')
            .map(({ reason, reasonCode }) =>
              single && checkedTerminal(reasonCode)
                ? reasonCode === 'input-unavailable'
                  ? (knownGap?.reason ?? reason)
                  : 'binding-target-unresolved'
                : reason,
            ),
        ]);
        if (pending) {
          const reason =
            unfinished?.reasonCode === 'tool-budget' || unfinished?.reasonCode === 'output-budget'
              ? unfinished.reasonCode
              : single
                ? 'unfinished-analysis'
                : (unfinished?.reason ?? 'scope-unexamined');
          dispositions.push({
            seedId,
            kind: 'pending',
            reason,
          });
          const claimIds = [
            ...new Set(
              (factsByPath.get(path) ?? [])
                .filter(
                  ({ span }) =>
                    !anchor || (span.startByte < anchor.endByte && anchor.startByte < span.endByte),
                )
                .map(({ id }) => id),
            ),
          ].sort();
          if (claimIds.length) seedProgress.push({ seedId, claimIds });
        } else {
          const reason = [...omitted, ...unresolved][0];
          dispositions.push(reason ? { seedId, kind: 'gap', reason } : { seedId, kind: 'checked' });
        }
        for (const reason of unresolved)
          pathCoverage.push({
            path,
            phase: AnalysisPhase.Verification,
            status: AnalysisScopeStatus.Unresolved,
            reason,
          });
      }
      if (result.limitations.length && pathCoverage.length === 0) {
        for (const path of paths)
          pathCoverage.push({
            path,
            phase: AnalysisPhase.Verification,
            status: AnalysisScopeStatus.Unresolved,
            reason: 'investigation-limitation-unlocalized',
          });
      }
    }
    return {
      map: {
        workspaceId: input.indexed.run.workspaceId,
        repositoryId: request.source.repositoryId,
        commit: request.source.revision,
        path: '.',
        scopes: [...graphScopes.values()],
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
        pathCoverage.length === 0 &&
        result.unresolved.length === 0 &&
        result.limitations.length === 0 &&
        result.coverage.length > 0 &&
        result.coverage.every((item) => item.status === 'examined') &&
        (request.scope.seedIds?.every((seed) =>
          result.coverage.some((item) => item.seedId === seed && item.status === 'examined'),
        ) ??
          true) &&
        supported.size === result.claims.length &&
        represented.size === result.nodes.length &&
        selected.size === new Set(result.coverage.map((item) => item.moduleId)).size,
      ...(paths && { pathCoverage }),
      ...(crossProjectEvidence.length && { crossProjectEvidence }),
      ...(resolvedBindings.size && { resolvedBindings: [...resolvedBindings.values()] }),
      ...(continuationPaths.size > 0 && { continuationPaths: [...continuationPaths] }),
      ...(paths && { dispositions }),
      ...(input.attempt.workContext && {
        decisions: {
          resolvedCandidateKeys: [...resolvedCandidateKeys],
          accepted: [...acceptedClaims.values()],
          ...(seedProgress.length > 0 && { seedProgress }),
          declined: result.claims
            .filter(({ id }) => !supported.has(id))
            .map((claim): DeclinedClaim => {
              const known = handoffDecisions.get(claim.id);
              if (known) return known;
              const rules = Object.values(onboardingClaimRules).filter(
                ({ module, predicate }) =>
                  claim.moduleId === module &&
                  claim.ruleId === predicate &&
                  claim.predicateIri === predicate,
              );
              const from = nodes.get(claim.sourceId);
              const to = nodes.get(claim.targetId);
              const backendRule =
                claim.moduleId === 'backend' &&
                [bindingHasCallable, bindingHasReference, callTargetReference].some(
                  (rule) => rule === claim.ruleId,
                );
              const conflict = result.unresolved.some(
                ({ reason, sourceId, predicateIri }) =>
                  reason === 'conflicting-evidence' &&
                  sourceId === claim.sourceId &&
                  predicateIri === claim.predicateIri,
              );
              const reason = !checkedCandidates.has(claim.id)
                ? 'invalid-source-span'
                : conflict
                  ? 'conflicting-evidence'
                  : rules.length === 0 && !backendRule
                    ? 'rule-unavailable'
                    : rules.length > 0 &&
                        !rules.some(
                          (rule) =>
                            rule.from[0] === from?.moduleId &&
                            rule.from[1] === from.ruleId &&
                            rule.to[0] === to?.moduleId &&
                            rule.to[1] === to.ruleId,
                        )
                      ? 'incompatible-endpoints'
                      : 'binding-unproved';
              return { localId: claim.id, ruleId: claim.ruleId, reason };
            }),
        },
      }),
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
    offsets = new Map<string, number>(),
  ): Promise<Map<string, CheckedSpan> | undefined> {
    const checked = new Map<string, CheckedSpan>();
    const allowed = new Set(request.scope.allowedPaths);
    const identities = new Set<string>();
    const windows = new Map<string, PinnedSourceWindow | undefined>();
    for (const item of records) {
      if (identities.has(item.id) || !allowed.has(item.path)) return undefined;
      identities.add(item.id);
      const range = input.attempt.investigation?.ranges?.find(({ path }) => path === item.path);
      if (
        range &&
        (item.startByte < range.startByte ||
          item.endByte > range.endByte ||
          item.fileSha256 !== range.fileSha256)
      )
        continue;
      let bytes: Buffer;
      let lineBase = 1;
      let byteBase = 0;
      if (range) {
        if (!windows.has(item.path))
          windows.set(
            item.path,
            await this.bundle.sourceWindow(request, input.attempt, range, signal),
          );
        const window = windows.get(item.path);
        if (!window || window.startLine === undefined) continue;
        bytes = Buffer.from(window.bytes);
        lineBase = window.startLine;
        byteBase = range.startByte;
        if (window.triviaPrefix && !window.hasMore) {
          contents.set(item.path, bytes.toString('utf8'));
          offsets.set(item.path, byteBase);
        }
      } else {
        let text = contents.get(item.path);
        if (text === undefined) {
          const file = await this.bundle.source(request, input.attempt, item.path, signal);
          if (!file) continue;
          try {
            text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(file);
          } catch {
            continue;
          }
          contents.set(item.path, text);
        }
        bytes = Buffer.from(text);
        if (item.fileSha256 !== extractionDigest(bytes)) continue;
      }
      const start = item.startByte - byteBase;
      const end = item.endByte - byteBase;
      if (start < 0 || start >= end || end > bytes.length) continue;
      const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
      let excerpt: string;
      let startLine: number;
      try {
        startLine = lineBase + decoder.decode(bytes.subarray(0, start)).split('\n').length - 1;
        excerpt = decoder.decode(bytes.subarray(start, end));
      } catch {
        continue;
      }
      const endLine = startLine + excerpt.replace(/\r?\n$/, '').split('\n').length - 1;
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
