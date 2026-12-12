import {
  ContractCompiler,
  CoreBindings,
  federation,
  type Schema,
  RDF_TYPE,
  VERSION,
} from './compiler.ts';
import {
  CanonicalJson,
  IdentityAllocator,
  SourceCoordinates,
  PinnedSourceCache,
  type SourceReader,
} from './identity.ts';
import { RdfGraph, SirRdfCodec, WireFields, type RdfTriple } from './rdf.ts';
import type { RecordId, SirRecord, Snapshot } from '../generated/model.ts';
import { AssociationKinds, ExtensionFields, FacetKinds, RecordKinds } from '../generated/vocabulary.ts';

import { AdmissionError, type JsonSchemaValidator, type Violation } from './schema-adapter.ts';

export interface ValidationPolicy {
  readonly source: SourceReader;
  readonly schema: JsonSchemaValidator;
  readonly fixture?: boolean;
  /** Additional evidence origins must be approved by a trusted acquisition manifest, not by the agent. */
  readonly verifyEvidenceRevision?: (
    revision: Extract<SirRecord, { kind: typeof RecordKinds.SourceRevision }>,
    snapshot: Snapshot,
  ) => boolean;
  // This port validates domain-specific identity keys and contextual co-classification against trusted facts.
  readonly verifyIdentity?: (record: SirRecord, snapshot: Snapshot) => boolean;
  readonly verifyFacetIdentity?: (
    record: SirRecord,
    facetKind: string,
    snapshot: Snapshot,
  ) => boolean;
}
type Row = Record<string, unknown> & {
  id: RecordId;
  kind: string;
  evidenceIds: readonly RecordId<typeof RecordKinds.SourceSpan>[];
  identity: SirRecord['identity'];
};
type Placement = {
  kind: 'root' | 'child';
  parentId?: string;
  sourceOrder?: number;
  exceptionRole?: string;
};
type Cleanup = { boundaryId: string; completionKind: string; token: string };

export class GraphValidator {
  public static readonly schema = new ContractCompiler().generate();
  public static validate(input: unknown, policy: ValidationPolicy): readonly Violation[] {
    const shape = policy.schema.validate(input, this.schema);
    if (shape.length) return shape;
    const s = input as Snapshot;
    const activeModules: readonly string[] = s.ontology.modules;
    const errors: Violation[] = [];
    let currentSubject = '/',
      currentCode = 'graph:envelope';
    const fail = (detail: string, subject = currentSubject, code = currentCode) => {
      errors.push({ code, subject, detail });
    };
    const require = (ok: unknown, message: string) => {
      if (!ok) fail(message);
    };
    const rows = s.records as unknown as readonly Row[];
    const byId = new Map<string, Row>(rows.map((r) => [r.id, r]));
    const classes = new Map(
      rows.map((r) => [
        r.id,
        federation.actualClasses(
          r.kind,
          ((r.facets ?? []) as { kind: string }[]).map((f) => f.kind),
        ),
      ]),
    );
    const get = (id: unknown) => (typeof id === 'string' ? byId.get(id) : undefined);
    const matches = (r: Row | undefined, k: string) =>
      !!r && classes.get(r.id)!.has(federation.byKind.get(k)!.iri);
    const typed = (id: unknown, iris: readonly string[], where: string) => {
      const r = get(id);
      require(r &&
        (!iris.length ||
          iris.some((i) =>
            classes.get(r.id)!.has(i),
          )), `${where}: dangling or incorrectly typed reference ${String(id)}`);
      return r;
    };
    const is = (id: unknown, k: string, where: string) =>
      typed(id, [federation.byKind.get(k)!.iri], where);
    const ev = (ids: readonly unknown[], where: string) =>
      ids.forEach((x) => is(x, RecordKinds.SourceSpan, where));
    const roots = new Map<string, Row>();
    const siblings = new Set<string>();
    const sourceModules = new Map<string, string>();
    const contexts = new Map(s.contexts.map((c) => [c.id, c]));
    const runIds = new Set(s.provenance.runs.map((r) => r.id));
    const assocIds = new Set(s.associations.map((a) => a.id));
    const hasGap = (r: Row) =>
      rows.some(
        (g) =>
          g.kind === RecordKinds.AnalysisGap &&
          (g.subjectId === r.id || g.subjectId === r.ownerId || g.subjectId === r.callerId),
      );
    const effectiveEvidence = (r: Row) =>
      new Set([
        ...r.evidenceIds,
        ...federation.properties
          .filter((p) => p.superPropertyIris.includes(CoreBindings.iri('has source evidence')))
          .flatMap(
            (p) =>
              ((r.extensions ?? {}) as Record<string, readonly RecordId<typeof RecordKinds.SourceSpan>[]>)[
                p.fieldKey ?? ''
              ] ?? [],
          ),
      ]);
    const fileForModule = (r: Row | undefined): string | undefined =>
      r ? (get(r.evidenceIds[0])?.path as string | undefined) : undefined;
    require(byId.size === rows.length, 'Duplicate record ID');
    require(assocIds.size === s.associations.length, 'Duplicate association ID');
    require(contexts.size === s.contexts.length, 'Duplicate context ID');
    require(runIds.size === s.provenance.runs.length, 'Duplicate run ID');
    require(federation.moduleClosure(
      s.ontology.modules,
    ), 'Selected modules are not dependency-closed');
    const revision = get(s.sourceRevisionId);
    require(revision?.kind ===
      RecordKinds.SourceRevision, 'A primary repository source revision is required');
    if (!revision || revision.kind !== RecordKinds.SourceRevision) return errors;
    // The primary revision scopes software identities; evidence may originate in other pinned artifacts.
    const rootRepository = revision.repositoryIdentifier as string,
      rootRevision = revision.revisionIdentifier as string;
    const evidenceRevisions = new Set<string>();
    const fileCaches = new Map<string, PinnedSourceCache>();
    currentCode = 'graph:evidence-revision';
    for (const origin of rows.filter((r) => r.kind === RecordKinds.SourceRevision)) {
      currentSubject = origin.id;
      const repository = origin.repositoryIdentifier as string,
        version = origin.revisionIdentifier as string;
      const key = CanonicalJson.tuple([repository, version]);
      require(!evidenceRevisions.has(key), 'Duplicate evidence source revision');
      evidenceRevisions.add(key);
      if (origin.id !== s.sourceRevisionId) {
        let authorized = false;
        try {
          authorized =
            policy.verifyEvidenceRevision?.(
              origin as unknown as Extract<SirRecord, { kind: typeof RecordKinds.SourceRevision }>,
              s,
            ) === true;
        } catch {
          authorized = false;
        }
        require(authorized, 'Additional evidence revision is not authorized by the acquisition manifest');
        if (!authorized) continue; // fail closed: do not ask the reader to resolve untrusted origins
      }
      fileCaches.set(origin.id, new PinnedSourceCache(policy.source, repository, version));
    }
    currentCode = 'graph:context';
    for (const c of s.contexts) {
      currentSubject = c.id;
      ev(c.evidenceIds, `context ${c.id}`);
      if (c.kind === 'compiler-configuration')
        require(c.configurationSha256, `context ${c.id}: compiler configuration digest required`);
      if (s.analysisMode === 'repository-static')
        require(c.kind !== 'scenario', `context ${c.id}: scenario in static snapshot`);
    }
    currentCode = 'graph:record';
    for (const r of rows) {
      currentSubject = r.id;
      const where = `${r.kind} ${r.id}`;
      const c = federation.byKind.get(r.kind)!;
      require(activeModules.includes(c.module), `${where}: module not selected`);
      if (s.analysisMode === 'repository-static')
        require(c.sourceMode !==
          'source-described-scenario-or-external-observation-only', `${where}: scenario/observation-only record in static snapshot`);
      require(IdentityAllocator.record(rootRepository, rootRevision, r.identity) ===
        r.id, `${where}: ID differs from revision-scoped key`);
      if (r.identity.policy === 'fixture')
        require(policy.fixture, `${where}: fixture identity forbidden in production`);
      else if (r.kind === RecordKinds.SourceRevision)
        require(CanonicalJson.encode(r.identity) ===
          CanonicalJson.encode(
            IdentityAllocator.revisionKey(
              r.repositoryIdentifier as string,
              r.revisionIdentifier as string,
            ),
          ), `${where}: wrong revision identity`);
      else if (r.kind === RecordKinds.SourceSpan) {
        const origin = get(r.revisionId);
        require(origin?.kind === RecordKinds.SourceRevision &&
          CanonicalJson.encode(r.identity) ===
            CanonicalJson.encode(
              IdentityAllocator.spanKey(
                origin.repositoryIdentifier as string,
                origin.revisionIdentifier as string,
                r.path as string,
                r.startByte as number,
                r.endByteExclusive as number,
                r.granularity as string,
              ),
            ), `${where}: wrong span identity`);
      } else if (r.kind === RecordKinds.SourceModule)
        require(CanonicalJson.encode(r.identity) ===
          CanonicalJson.encode(
            IdentityAllocator.sourceModuleKey(fileForModule(r) ?? ''),
          ), `${where}: wrong module identity`);
      else
        require(policy.verifyIdentity?.(
          r as unknown as SirRecord,
          s,
        ), `${where}: trusted identity allocator has not verified contextual/source key`);
      if (r.contextId !== undefined)
        require(contexts.has(r.contextId as string), `${where}: unknown context`);
      ev([...effectiveEvidence(r)], where);
      if (r.kind === RecordKinds.SourceRevision || r.kind === RecordKinds.SourceSpan)
        require(!r.evidenceIds
          .length, `${where}: evidence records cannot recursively cite evidence`);
      else require(effectiveEvidence(r).size > 0, `${where}: source evidence is required`);
      for (const binding of CoreBindings.fields) {
        if (!CoreBindings.matches(binding, r.kind)) continue;
        const p = federation.coreByLabel.get(binding.label)!;
        const v = WireFields.get(r, binding.path);
        if (v === undefined || p.propertyKind !== 'object' || binding.vocabulary) continue;
        for (const value of binding.many ? (v as readonly unknown[]) : [v])
          typed(
            value,
            binding.direction === 'inverse' ? p.domainIris : p.rangeIris,
            `${where}:${binding.path}`,
          );
      }
      const facets = (r.facets ?? []) as { kind: string; evidenceIds: RecordId<typeof RecordKinds.SourceSpan>[] }[];
      require(new Set(facets.map((f) => f.kind)).size ===
        facets.length, `${where}: duplicate facet kind`);
      for (const f of facets) {
        const fc = federation.byKind.get(f.kind)!;
        require(activeModules.includes(fc.module), `${where}: unselected facet module`);
        ev(f.evidenceIds, `${where}:${f.kind}`);
        require(federation
          .permittedFacets(r.kind)
          .some((x) => x.kind === f.kind), `${where}: incompatible facet ${f.kind}`);
        require(!federation.ancestors(c.iri).has(fc.iri), `${where}: redundant inherited facet`);
        if (fc.compatibleSameIdentitySpecialistKinds?.includes(r.kind))
          require(c.iri < fc.iri, `${where}: primary specialist tie-break violated`);
        if (fc.representation === 'record-or-facet' || facets.length > 1)
          require(policy.verifyFacetIdentity?.(
            r as unknown as SirRecord,
            f.kind,
            s,
          ), `${where}: co-classification needs trusted identity evidence`);
        if (f.kind === FacetKinds.SqlDatabase.GuardCondition) {
          const ext = r.extensions as Record<string, unknown[]> | undefined;
          const roles = ext?.[ExtensionFields.SqlDatabase.GuardRole] ?? [];
          const predicates = ext?.[ExtensionFields.SqlDatabase.GuardExpression] ?? [];
          require(roles.length === 1 && roles[0] ===
              'execution', `${where}: SQL/core guard reuse requires execution role`);
          require(!!r.guardExpression &&
            predicates.length === 1 && predicates[0] ===
              r.guardExpression, `${where}: SQL/core guard reuse requires same predicate`);
        }
      }
      for (const [field, values] of Object.entries(
        (r.extensions ?? {}) as Record<string, readonly unknown[]>,
      )) {
        const p = federation.properties.find(
          (x) => x.fieldKey === field && x.representation !== 'typed-association',
        );
        if (!p) {
          fail(`${where}: unregistered extension field ${field}`);
          continue;
        }
        require(activeModules.includes(p.module), `${where}: unselected extension field module`);
        require(p.allowedSubjectClassIris.some((i) =>
          classes.get(r.id)!.has(i),
        ), `${where}: field ${field} is not admitted on actual classes`);
        if (p.representation === 'reference-field')
          for (const v of values) typed(v, p.allowedTargetClassIris ?? [], `${where}:${field}`);
        if (p.superPropertyIris.includes(CoreBindings.iri('has source evidence')))
          require(values.every(
            (v) => !r.evidenceIds.includes(v as RecordId<typeof RecordKinds.SourceSpan>),
          ), `${where}: redundant generic evidence assertion`);
      }
      if (r.kind === RecordKinds.EffectClaim)
        fail(
          `${where}: no approved generic effect-kind vocabulary; withhold and create AnalysisGap`,
        );
      if (r.kind === RecordKinds.WorkflowDefinition) {
        const scope = get(r.scopeId);
        require(scope?.kind === RecordKinds.SourceRevision ||
          matches(scope, 'StructuralElement'), `${where}: invalid workflow scope`);
        require((r.entryStepIds as readonly string[]).every(
          (id) => get(id)?.workflowId === r.id,
        ), `${where}: workflow entry belongs to another definition`);
      }
      if (r.kind === RecordKinds.WorkflowStep) {
        require(r.evidenceIds.includes(
          r.occurrenceSpanId as RecordId<typeof RecordKinds.SourceSpan>,
        ), `${where}: missing participation evidence`);
        if (r.outcomeSpanId !== undefined)
          require(r.evidenceIds.includes(
            r.outcomeSpanId as RecordId<typeof RecordKinds.SourceSpan>,
          ), `${where}: missing outcome evidence`);
      }
      if (r.kind === RecordKinds.WorkflowTransition) {
        require(get(r.fromStepId)?.workflowId === r.workflowId &&
          get(r.toStepId)?.workflowId ===
            r.workflowId, `${where}: workflow transition crosses definitions`);
        require((r.conditionEvidenceIds as readonly RecordId<typeof RecordKinds.SourceSpan>[]).every((id) =>
          r.evidenceIds.includes(id),
        ), `${where}: missing condition evidence`);
        const witness = get(r.witnessId);
        if (r.progressionKind === 'invocation') {
          const call = get(r.invocationId);
          require(witness?.kind === RecordKinds.TargetBinding &&
            call?.kind === RecordKinds.CallSite &&
            call.targetReferenceId === witness.referenceId &&
            (call.applicableBindingIds as readonly string[]).includes(
              witness.id,
            ), `${where}: missing exact invocation binding`);
        } else {
          require(r.invocationId === undefined, `${where}: inapplicable invocation field`);
          const expected = new Map([
            ['local', RecordKinds.ControlFlowTransition],
            ['handoff', RecordKinds.BackgroundWorkAndEvents.StaticWorkHandoff],
            ['request', RecordKinds.FrontendBackendBridge.ReceiverAssessment],
          ]).get(r.progressionKind as string);
          require(witness !== undefined &&
            witness.kind === expected, `${where}: progression is missing its registered witness`);
        }
      }
      if (r.kind === RecordKinds.SourceSpan) {
        const fileCache = fileCaches.get(r.revisionId as string);
        require(fileCache, `${where}: span references an absent or unauthorized evidence revision`);
        if (!fileCache) continue;
        const path = r.path as string;
        require(SourceCoordinates.validPath(path), `${where}: invalid source path`);
        try {
          const file = fileCache.file(path);
          if (!file) {
            fail(`${where}: pinned source unavailable`, r.id, 'source:unavailable');
            continue;
          }
          const expected = file.range(
            r.startLine as number,
            r.endLine as number,
            r.startColumn as number | undefined,
            r.endColumn as number | undefined,
          );
          require(expected.fileSha256 === r.fileSha256 &&
            expected.startByte === r.startByte &&
            expected.endByteExclusive ===
              r.endByteExclusive, `${where}: source digest/offsets mismatch`);
          require(r.granularity ===
            (r.startColumn === undefined
              ? 'line'
              : 'column'), `${where}: span granularity mismatch`);
        } catch (e) {
          fail(`${where}: ${String(e)}`, r.id, 'source:invalid');
        }
      }
      if (r.kind === RecordKinds.SourceModule) {
        const files = new Set([...effectiveEvidence(r)].map((id) => get(id)?.path));
        require(files.size === 1 &&
          !files.has(undefined), `${where}: module evidence spans must share file`);
        require([...effectiveEvidence(r)].every(
          (id) => get(id)?.revisionId === s.sourceRevisionId,
        ), `${where}: source module must belong to primary repository revision`);
        const file = fileForModule(r);
        if (file) {
          require(!sourceModules.has(file), `${where}: duplicate source module for ${file}`);
          sourceModules.set(file, r.id);
        }
      }
      const placement = r.placement as Placement | undefined;
      if (matches(r, 'BehaviorElement')) {
        if (placement) {
          require(r.ownerId, `${where}: placed occurrence requires owner`);
          if (placement.kind === 'root') {
            require(matches(r, 'BehaviorRegion'), `${where}: only a region can be callable root`);
            require(!roots.has(r.ownerId as string), `${where}: duplicate callable root`);
            roots.set(r.ownerId as string, r);
          } else {
            const parent = is(placement.parentId, 'BehaviorElement', where);
            require(parent?.ownerId === r.ownerId, `${where}: containment owner differs`);
            const key = CanonicalJson.tuple([placement.parentId ?? '', placement.sourceOrder ?? 0]);
            require(!siblings.has(key), `${where}: duplicate sibling source order`);
            siblings.add(key);
            if (placement.exceptionRole) {
              require(parent?.kind ===
                RecordKinds.ExceptionBoundary, `${where}: exception role requires direct exception boundary parent`);
              require(placement.exceptionRole === 'catch'
                ? r.kind === RecordKinds.CatchClause
                : placement.exceptionRole === 'finally'
                  ? r.kind === RecordKinds.FinallyClause
                  : matches(r, 'BehaviorRegion') &&
                    r.kind !== RecordKinds.CatchClause &&
                    r.kind !== RecordKinds.FinallyClause, `${where}: role/child kind mismatch`);
            }
          }
        } else
          require(matches(r, 'Action') &&
            hasGap(r), `${where}: unplaced occurrence requires a gap`);
        if (r.kind === RecordKinds.CatchClause || r.kind === RecordKinds.FinallyClause)
          require(placement?.kind === 'child' &&
            placement.exceptionRole ===
              (r.kind === RecordKinds.CatchClause
                ? 'catch'
                : 'finally'), `${where}: handler/cleanup placement required`);
      }
      if (r.kind === RecordKinds.ExceptionBoundary) {
        const children = rows.filter((x) => WireFields.get(x, 'placement.parentId') === r.id);
        require(children.filter((x) => WireFields.get(x, 'placement.exceptionRole') === 'protected')
          .length === 1, `${where}: exactly one protected region required`);
        require(children.filter((x) => WireFields.get(x, 'placement.exceptionRole') === 'finally')
          .length <= 1, `${where}: at most one finally clause`);
      }
      if (r.kind === RecordKinds.CallSite) {
        if (r.callerId !== undefined && r.ownerId !== undefined)
          require(r.callerId === r.ownerId, `${where}: caller and flow owner disagree`);
        const bindings = ((r.applicableBindingIds as string[]) ?? []).map(get);
        require(bindings.every(
          (b) => b?.referenceId === r.targetReferenceId,
        ), `${where}: call binding identifies different written reference`);
        if (!placement)
          require(r.callerId || r.ownerId, `${where}: standalone call must identify caller`);
      }
      if (r.kind === RecordKinds.Loop && ['pre-test', 'post-test'].includes(r.loopKind as string))
        require(r.guardId, `${where}: conditional loop requires guard`);
      if (r.kind === RecordKinds.BranchRegion && r.branchKind === 'case')
        require(typeof r.caseExpression === 'string' &&
          r.caseExpression.trim(), `${where}: case branch requires expression`);
      if (r.kind === RecordKinds.ControlPoint)
        require(get(r.regionId)?.ownerId ===
          r.ownerId, `${where}: control-point owner differs from region`);
      if (r.kind === RecordKinds.ControlFlowTransition) {
        require(get(r.sourceId)?.ownerId === r.ownerId &&
          get(r.targetId)?.ownerId === r.ownerId, `${where}: cross-callable flow`);
        if (['true', 'false'].includes(r.transitionKind as string))
          require(r.guardId, `${where}: conditional transition needs guard`);
        if (r.transitionKind === 'case')
          require(typeof r.caseExpression === 'string' &&
            r.caseExpression.trim(), `${where}: case transition needs expression`);
        const cleanup = r.cleanup as Cleanup | undefined;
        if (['finally-enter', 'finally-resume'].includes(r.transitionKind as string))
          require(cleanup, `${where}: cleanup transition requires token, boundary and completion`);
        if (cleanup) {
          require(['finally-enter', 'finally-resume'].includes(
            r.transitionKind as string,
          ), `${where}: cleanup fields on unrelated transition`);
          require(get(cleanup.boundaryId)?.ownerId ===
            r.ownerId, `${where}: cleanup boundary owner differs`);
          if (r.transitionKind === 'finally-resume')
            require(rows.some(
              (x) =>
                x.kind === RecordKinds.ControlFlowTransition &&
                x.ownerId === r.ownerId &&
                x.transitionKind === 'finally-enter' &&
                CanonicalJson.encode(x.cleanup ?? null) === CanonicalJson.encode(cleanup),
            ), `${where}: unmatched cleanup resume`);
        }
      }
      if (r.kind === RecordKinds.BehaviorGroup)
        for (const member of r.memberIds as string[]) {
          let current = get(member);
          const seen = new Set<string>();
          let descendant = false;
          while (current && !seen.has(current.id)) {
            seen.add(current.id);
            const parent = WireFields.get(current, 'placement.parentId');
            if (parent === r.regionId) {
              descendant = true;
              break;
            }
            current = get(parent);
          }
          require(descendant, `${where}: group member is not a region descendant`);
        }
      if (r.kind === RecordKinds.BehaviorPath) {
        const call = get(r.leadingCallSiteId);
        if (r.selectedBindingIds && (r.selectedBindingIds as string[]).length) {
          require(call, `${where}: selected binding requires leading call site`);
          const bindings = (r.selectedBindingIds as string[]).map(get);
          require(bindings.every(
            (b) => b?.referenceId === call?.targetReferenceId,
          ), `${where}: selected path binding points at another reference`);
          require(new Set(bindings.map((b) => b?.bindingLevel)).size ===
            bindings.length, `${where}: multiple selected bindings at one level`);
        }
        if (call && r.callableId)
          require((call.callerId ?? call.ownerId) ===
            r.callableId, `${where}: selected call is not in path callable`);
        require((r.requiredTrueGuardIds as string[]).every(
          (g) => !(r.requiredFalseGuardIds as string[]).includes(g),
        ), `${where}: same guard required true and false`);
      }
      if (r.kind === RecordKinds.WrittenModuleReference)
        require([...effectiveEvidence(r)].every(
          (id) =>
            get(id)?.path === fileForModule(get(r.moduleId)) &&
            get(id)?.revisionId === s.sourceRevisionId,
        ), `${where}: reference evidence is not in issuing module`);
      if (r.kind === RecordKinds.ModuleReferenceResolution) {
        const ref = get(r.referenceId);
        const issuing = get(ref?.moduleId);
        require([...effectiveEvidence(r)].every(
          (id) =>
            get(id)?.path === fileForModule(issuing) && get(id)?.revisionId === s.sourceRevisionId,
        ), `${where}: resolution evidence not in issuing module`);
        if (r.outcome === 'resolved')
          require(r.locatedModuleId, `${where}: resolved reference needs located module`);
        else
          require(!r.locatedModuleId &&
            !r.nextResolutionId, `${where}: unresolved reference cannot locate/continue`);
        if (r.nextResolutionId) {
          const next = get(r.nextResolutionId);
          const nextReference = get(next?.referenceId);
          require(nextReference?.moduleId ===
            r.locatedModuleId, `${where}: continuation must start in located module`);
          require(nextReference?.moduleReferenceKind === 're-export' &&
            nextReference.writtenLocalName ===
              ref?.referencedExportName, `${where}: continuation does not expose requested re-export`);
        }
      }
    }
    const noCycle = (
      nodes: readonly string[],
      successors: (id: string) => readonly string[],
      label: string,
    ) => {
      const state = new Map<string, 'active' | 'done'>();
      for (const root of nodes) {
        if (state.has(root)) continue;
        const stack = [{ id: root, edges: successors(root), next: 0 }];
        state.set(root, 'active');
        while (stack.length) {
          const frame = stack.at(-1)!;
          if (frame.next === frame.edges.length) {
            state.set(frame.id, 'done');
            stack.pop();
            continue;
          }
          const target = frame.edges[frame.next++]!;
          const targetState = state.get(target);
          if (targetState === 'active') {
            fail(`${label}: cycle at ${target}`);
            continue;
          }
          if (targetState === 'done') continue;
          state.set(target, 'active');
          stack.push({ id: target, edges: successors(target), next: 0 });
        }
      }
    };
    currentSubject = '/';
    currentCode = 'graph:composition';
    noCycle(
      rows.map((r) => r.id),
      (id) => {
        const parent = WireFields.get(get(id), 'placement.parentId');
        return typeof parent === 'string' ? [parent] : [];
      },
      'Behavior containment',
    );
    noCycle(
      rows.map((r) => r.id),
      (id) => {
        const x = get(id)?.nextPathId;
        return typeof x === 'string' ? [x] : [];
      },
      'Selected behavior path',
    );
    noCycle(
      rows.map((r) => r.id),
      (id) => {
        const x = get(id)?.nextResolutionId;
        return typeof x === 'string' ? [x] : [];
      },
      'Module resolution',
    );
    const structuralChildren = new Map<string, string[]>();
    for (const a of s.associations)
      if (a.kind === AssociationKinds.StructuralPart) {
        const list = structuralChildren.get(a.sourceId) ?? [];
        list.push(a.targetId);
        structuralChildren.set(a.sourceId, list);
      }
    noCycle(
      rows.map((r) => r.id),
      (id) => structuralChildren.get(id) ?? [],
      'Structural composition',
    );
    currentCode = 'graph:association';
    for (const a of s.associations) {
      currentSubject = a.id;
      const rule = SirRdfCodec.associationRules.find((x) => x.kind === a.kind)!;
      require(activeModules.includes(rule.module), `association ${a.id}: module not selected`);
      typed(a.sourceId, rule.sourceIris, `association ${a.id}: source`);
      typed(a.targetId, rule.targetIris, `association ${a.id}: target`);
      require(a.id ===
        IdentityAllocator.association(
          a.kind,
          a.sourceId,
          a.targetId,
        ), `association ${a.id}: wrong identity`);
      const sameEndpoints = s.associations
        .filter((x) => x.sourceId === a.sourceId && x.targetId === a.targetId)
        .map((x) => ({
          subject: x.sourceId,
          predicate: SirRdfCodec.associationRules.find((y) => y.kind === x.kind)!.iri,
          object: RdfGraph.iri(x.targetId),
        }));
      require(!RdfGraph.isSubsumed(
        { subject: a.sourceId, predicate: rule.iri, object: RdfGraph.iri(a.targetId) },
        sameEndpoints,
      ), `association ${a.id}: redundant generic assertion`);
    }
    currentSubject = '/';
    currentCode = 'graph:coverage';
    const coverageKeys = new Set<string>();
    const coverageGaps = new Set<string>();
    for (const c of s.coverage) {
      currentSubject = c.subjectId;
      typed(c.subjectId, [], 'coverage subject');
      const k = CanonicalJson.tuple([c.subjectId, c.analysis]);
      require(!coverageKeys.has(k), 'Duplicate coverage scope');
      coverageKeys.add(k);
      for (const g of c.gapIds) {
        const gap = is(g, RecordKinds.AnalysisGap, 'coverage gap');
        coverageGaps.add(g);
        require(gap?.subjectId === c.subjectId, 'Coverage gap is on a different subject');
      }
      if (c.status === 'complete') require(!c.gapIds.length, 'Complete scope contains gaps');
      if (c.status === 'partial') require(c.gapIds.length > 0, 'Partial scope must identify gaps');
    }
    for (const g of rows.filter((r) => r.kind === RecordKinds.AnalysisGap))
      require(coverageGaps.has(g.id), `AnalysisGap ${g.id} is missing from coverage`);
    currentSubject = '/';
    currentCode = 'graph:provenance';
    try {
      const triples = SirRdfCodec.export(s).triples;
      const closure = new Set(RdfGraph.closure(triples).map((t) => RdfGraph.key(t)));
      const keys = new Set<string>();
      const assocPredicates = new Set(SirRdfCodec.associationRules.map((a) => a.iri));
      const validateSupports = (
        supports: Snapshot['provenance']['facts'][number]['supports'],
        where: string,
        needsEvidence: boolean,
      ) => {
        const supportKeys = new Set<string>();
        for (const support of supports) {
          const key = CanonicalJson.tuple([
            support.runId,
            support.contextId ?? null,
            support.basis,
          ]);
          require(!supportKeys.has(
            key,
          ), `${where}: duplicate support; merge evidence for the same run/context/basis`);
          supportKeys.add(key);
          require(runIds.has(support.runId), `${where}: unknown provenance run`);
          if (support.contextId !== undefined)
            require(contexts.has(support.contextId), `${where}: unknown supporting context`);
          ev(support.evidenceIds, where);
          if (!policy.fixture) {
            require(support.basis !== 'fixture', `${where}: fixture provenance forbidden`);
            if (needsEvidence)
              require(support.evidenceIds.length > 0, `${where}: source support required`);
          }
        }
      };
      for (const p of s.provenance.facts) {
        currentSubject = p.subjectId;
        const triple = { subject: p.subjectId, predicate: p.predicateIri, object: p.object };
        const key = RdfGraph.key(triple as RdfTriple);
        require(closure.has(
          key,
        ), `Provenance references absent assertion ${p.subjectId}:${p.predicateIri}`);
        // A derived generic relationship may have independent support, but not a second canonical association.
        const directAssociation = s.associations.some(
          (a) =>
            a.sourceId === p.subjectId &&
            p.object.kind === 'iri' &&
            a.targetId === p.object.value &&
            SirRdfCodec.associationRules.find((x) => x.kind === a.kind)?.iri === p.predicateIri,
        );
        require(!directAssociation, `Duplicate association/fact provenance ${p.subjectId}:${p.predicateIri}`);
        require(!keys.has(key), 'Duplicate fact provenance');
        keys.add(key);
        const subject = get(p.subjectId);
        validateSupports(
          p.supports,
          `fact ${p.subjectId}:${p.predicateIri}`,
          subject?.kind !== RecordKinds.SourceRevision && subject?.kind !== RecordKinds.SourceSpan,
        );
      }
      for (const t of triples)
        if (!assocPredicates.has(t.predicate))
          require(keys.has(
            RdfGraph.key(t),
          ), `Assertion lacks provenance ${t.subject}:${t.predicate}`);
      const aKeys = new Set<string>();
      for (const p of s.provenance.associations) {
        currentSubject = p.associationId;
        require(assocIds.has(p.associationId), 'Provenance references absent association');
        require(!aKeys.has(p.associationId), 'Duplicate association provenance');
        aKeys.add(p.associationId);
        validateSupports(p.supports, `association ${p.associationId}`, true);
      }
      for (const id of assocIds) require(aKeys.has(id), `Association ${id} lacks provenance`);
      currentSubject = '/';
      currentCode = 'graph:digest';
      const { snapshotId, ...body } = s;
      require(snapshotId === IdentityAllocator.snapshot(body), 'Snapshot digest mismatch');
    } catch (e) {
      fail(`RDF/provenance validation failed: ${String(e)}`);
    }
    return errors;
  }
}

/** The production adapter MUST run pinned authored SHACL and SPARQL integrity predicates against the RDF closure. */
export interface OntologyAdmissionPort {
  validate(input: {
    readonly triples: readonly RdfTriple[];
    readonly ontology: Snapshot['ontology'];
  }): Promise<{
    readonly federationSha256: string;
    readonly executedModules: readonly string[];
    readonly violations: readonly Violation[];
  }>;
}
export interface SourceAdmissionPort {
  /** Source-aware semantic evidence/identity checks, not just digest verification. */
  validate(snapshot: Snapshot): Promise<readonly Violation[]>;
}

export class SirSnapshot {
  readonly #value: Snapshot;
  readonly #records: ReadonlyMap<RecordId, SirRecord>;
  private constructor(value: Snapshot) {
    this.#value = value;
    this.#records = new Map(value.records.map((r) => [r.id, r]));
  }
  public static async admit(
    input: unknown,
    policy: ValidationPolicy,
    ontology: OntologyAdmissionPort,
    source: SourceAdmissionPort,
  ): Promise<SirSnapshot> {
    if (policy.fixture)
      throw new AdmissionError([
        {
          code: 'admission:fixture',
          subject: '/',
          detail: 'Fixtures cannot be published through production admission',
        },
      ]);
    // Validate the same frozen clone passed to all adapters. No caller/adapter mutation during admission.
    const candidate = this.freeze(structuredClone(input));
    const issues = GraphValidator.validate(candidate, policy);
    if (issues.length) throw new AdmissionError(issues);
    const snapshot = candidate as Snapshot;
    const result = await ontology.validate(
      this.freeze({
        triples: RdfGraph.closure(SirRdfCodec.export(snapshot).triples),
        ontology: snapshot.ontology,
      }),
    );
    if (
      result.federationSha256 !== federation.pins.federationSha256 ||
      CanonicalJson.encode(result.executedModules) !==
        CanonicalJson.encode(snapshot.ontology.modules)
    )
      throw new AdmissionError([
        { code: 'ontology:pins', subject: '/', detail: 'Pinned ontology admission failed' },
      ]);
    if (result.violations.length) throw new AdmissionError(result.violations);
    const sourceIssues = await source.validate(snapshot);
    if (sourceIssues.length) throw new AdmissionError(sourceIssues);
    return new SirSnapshot(snapshot);
  }
  public static freeze<T>(value: T): T {
    const seen = new WeakSet<object>();
    const visit = (v: unknown): void => {
      if (v && typeof v === 'object' && !seen.has(v)) {
        seen.add(v);
        for (const child of Object.values(v)) visit(child);
        Object.freeze(v);
      }
    };
    visit(value);
    return value;
  }
  public get value(): Snapshot {
    return this.#value;
  }
  public record(id: RecordId): SirRecord | undefined {
    return this.#records.get(id);
  }
}
