import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  CoreBindings,
  ContractCompiler,
  federation,
  HANDLE_PATTERN,
  Schemas,
  VERSION,
  XSD,
  type Schema,
} from './compiler.ts';
import { CanonicalJson } from './identity.ts';
import { SirRdfCodec } from './rdf.ts';
import type { JsonSchemaValidator, Violation } from './schema-adapter.ts';
import type { RecordKind } from '../generated/model.ts';
import { AssociationKinds, ExtensionFields, FacetKinds, RecordKinds } from '../generated/vocabulary.ts';

/** Produced by the application, never by the model. Handles are session-scoped capability names, not canonical IDs. */
export interface ExtractionTask {
  readonly taskId: string;
  readonly producer: 'deterministic' | 'semantic';
  readonly modules: readonly string[];
  readonly ontologyPins: typeof federation.pins;
  readonly existing: readonly {
    readonly handle: string;
    readonly kind: RecordKind;
    readonly facets: readonly string[];
  }[];
  readonly slots: readonly {
    readonly handle: string;
    readonly anchorHandle: string;
    readonly allowedKinds: readonly RecordKind[];
  }[];
  readonly evidenceHandles: readonly string[];
  readonly contextHandles: readonly string[];
  readonly allowedFacetKinds: readonly string[];
  readonly allowedPredicateIris: readonly string[];
  readonly allowedAssociationKinds: readonly string[];
  readonly maxProposals: number;
}
type Proposal = Record<string, unknown> & { kind: string; evidenceHandles: readonly string[] };
export interface ExtractionBatch {
  readonly taskId: string;
  readonly proposals: readonly Proposal[];
}

export class ExtractionContract {
  public static readonly semanticCoreKinds: readonly RecordKind[] = Object.freeze([
    RecordKinds.System,
    RecordKinds.Application,
    RecordKinds.Component,
    RecordKinds.Resource,
    RecordKinds.DataResource,
    RecordKinds.Operation,
    RecordKinds.OperationInput,
    RecordKinds.DeclaredOutcome,
    RecordKinds.SemanticRoleClaim,
    RecordKinds.BehaviorGroup,
    RecordKinds.BehaviorPath,
    RecordKinds.AnalysisGap,
  ]);
  public static readonly semanticCorePredicates = [
    'has descriptive name',
    'has claim subject',
    'has semantic role',
    'has claim basis',
    'groups behavior',
    'has group region',
    'has gap subject',
    'has gap reason',
    'is in callable',
    'checks operation input',
    'requires guard true',
    'requires guard false',
    'has leading call site',
    'continues with behavior path',
    'has selected call binding',
    'reaches declared outcome',
  ];
  public static verifyTask(task: ExtractionTask): void {
    const fail = (msg: string): never => {
      throw Error(`Invalid extraction task: ${msg}`);
    };
    if (!['deterministic', 'semantic'].includes(task.producer)) fail('unknown producer');
    if (
      CanonicalJson.encode(task.ontologyPins) !== CanonicalJson.encode(federation.pins) ||
      !federation.moduleClosure(task.modules)
    )
      fail('ontology pins/module closure');
    if (
      !Number.isSafeInteger(task.maxProposals) ||
      task.maxProposals < 1 ||
      task.maxProposals > 256
    )
      fail('bounded proposal count');
    if (!new RegExp(HANDLE_PATTERN).test(task.taskId)) fail('task ID');
    const handles = [
      ...task.existing.map((x) => x.handle),
      ...task.slots.map((x) => x.handle),
      ...task.evidenceHandles,
      ...task.contextHandles,
    ];
    if (
      handles.some((h) => !new RegExp(HANDLE_PATTERN).test(h)) ||
      new Set(handles).size !== handles.length ||
      !task.evidenceHandles.length
    )
      fail('invalid or duplicate handles, or absent evidence');
    if (handles.length > 1024) fail('task handle limit');
    for (const slot of task.slots) {
      if (!new RegExp(HANDLE_PATTERN).test(slot.anchorHandle) || !slot.allowedKinds.length)
        fail('slot anchor');
      for (const kind of slot.allowedKinds) {
        const c = federation.byKind.get(kind);
        if (
          !c ||
          !federation.primary(kind) ||
          !task.modules.includes(c.module) ||
          kind === RecordKinds.SourceRevision ||
          kind === RecordKinds.SourceSpan ||
          kind === RecordKinds.EffectClaim ||
          c.sourceMode === 'source-described-scenario-or-external-observation-only'
        )
          fail(`unavailable slot kind ${kind}`);
        if (
          task.producer === 'semantic' &&
          c?.module === 'software' &&
          !this.semanticCoreKinds.includes(kind)
        )
          fail(`semantic producer cannot introduce deterministic core kind ${kind}`);
      }
    }
    if (new Set(task.slots.map((x) => x.anchorHandle)).size !== task.slots.length)
      fail('one new slot per trusted identity anchor');
    for (const existing of task.existing) {
      const c = federation.byKind.get(existing.kind);
      if (
        !c ||
        !federation.primary(c.kind) ||
        !task.modules.includes(c.module) ||
        existing.facets.some(
          (f) =>
            !federation.permittedFacets(c.kind).some((x) => x.kind === f) ||
            !task.modules.includes(federation.byKind.get(f)?.module ?? ''),
        )
      )
        fail(`invalid existing handle ${existing.handle}`);
    }
    for (const kind of task.allowedFacetKinds) {
      const c = federation.facets.find((x) => x.kind === kind);
      if (!c || !task.modules.includes(c.module)) fail(`invalid facet ${kind}`);
    }
    for (const iri of task.allowedPredicateIris) {
      const core = federation.core.properties.find((p) => p.iri === iri);
      const spec = federation.properties.find((p) => p.iri === iri);
      if (
        (!core && !spec) ||
        core?.representation === 'association' ||
        spec?.representation === 'typed-association'
      )
        fail(`invalid field predicate ${iri}`);
      if (core) {
        if (
          [
            'has source evidence',
            'has effect kind',
            'has effect target',
            'has repository identifier',
            'has revision identifier',
            'has source path',
            'has start line',
            'has end line',
            'has start column',
            'has end column',
            'is at source revision',
          ].includes(core.label)
        )
          fail(`trusted source/vocabulary predicate ${core.label}`);
        if (task.producer === 'semantic' && !this.semanticCorePredicates.includes(core.label))
          fail(`semantic producer cannot assert deterministic predicate ${core.label}`);
      }
      if (spec && !task.modules.includes(spec.module)) fail(`predicate module not selected ${iri}`);
    }
    for (const kind of task.allowedAssociationKinds) {
      const a = SirRdfCodec.associationRules.find((a) => a.kind === kind);
      if (!a || !task.modules.includes(a.module)) fail(`invalid association ${kind}`);
    }
  }
  public static schema(task: ExtractionTask): Schema {
    this.verifyTask(task);
    const handles = [...task.existing.map((x) => x.handle), ...task.slots.map((x) => x.handle)];
    if (!handles.length) throw Error('No subject handles');
    const h = Schemas.enum(...handles);
    const e = Schemas.array(
      Schemas.enum(...task.evidenceHandles),
      1,
      Math.min(16, task.evidenceHandles.length),
    );
    const context: Schema = task.contextHandles.length
      ? { anyOf: [Schemas.enum(...task.contextHandles), { type: 'null' }] }
      : { type: 'null' };
    const variants: Schema[] = [];
    for (const slot of task.slots)
      for (const kind of slot.allowedKinds)
        variants.push(
          Schemas.object({
            kind: { const: 'proposeRecord' },
            handle: { const: slot.handle },
            recordKind: { const: kind },
            anchorHandle: { const: slot.anchorHandle },
            contextHandle: context,
            evidenceHandles: e,
          }),
        );
    for (const facetKind of task.allowedFacetKinds)
      variants.push(
        Schemas.object({
          kind: { const: 'attachFacet' },
          facetKind: { const: facetKind },
          subjectHandle: h,
          contextHandle: context,
          evidenceHandles: e,
        }),
      );
    for (const predicateIri of task.allowedPredicateIris) {
      const core = federation.core.properties.find((p) => p.iri === predicateIri);
      const spec = federation.properties.find((p) => p.iri === predicateIri);
      if (core?.label === 'has semantic role')
        variants.push(
          Schemas.object({
            kind: { const: 'assertVocabulary' },
            predicateIri: { const: predicateIri },
            subjectHandle: h,
            valueIri: Schemas.enum(...federation.core.semanticRoleRegistry.map((r) => r.iri)),
            contextHandle: context,
            evidenceHandles: e,
          }),
        );
      else if (core?.propertyKind === 'datatype' || spec?.representation === 'literal-field') {
        let value: Schema = core
          ? Schemas.literal(CoreBindings.datatype(core))
          : Schemas.literal(spec!.literalDatatypes![0]!);
        if (core) {
          const binding = CoreBindings.fields.find((b) => b.label === core.label);
          if (binding) {
            const kinds = binding.kinds === '*' ? ['Operation'] : binding.kinds;
            const mapped = kinds.map((k) => ContractCompiler.fieldSchema(binding, k));
            if (!binding.many) value = mapped.length === 1 ? mapped[0]! : { anyOf: mapped };
          }
        }
        variants.push(
          Schemas.object({
            kind: { const: 'assertLiteral' },
            predicateIri: { const: predicateIri },
            subjectHandle: h,
            value,
            contextHandle: context,
            evidenceHandles: e,
          }),
        );
      } else {
        const range = core?.rangeIris ?? spec?.allowedTargetClassIris ?? [];
        const permitsSpan = range.includes(federation.byKind.get(RecordKinds.SourceSpan)!.iri);
        variants.push(
          Schemas.object({
            kind: { const: 'assertReference' },
            predicateIri: { const: predicateIri },
            subjectHandle: h,
            targetHandle: permitsSpan ? Schemas.enum(...handles, ...task.evidenceHandles) : h,
            contextHandle: context,
            evidenceHandles: e,
          }),
        );
      }
    }
    for (const associationKind of task.allowedAssociationKinds)
      variants.push(
        Schemas.object({
          kind: { const: 'assertAssociation' },
          associationKind: { const: associationKind },
          sourceHandle: h,
          targetHandle: h,
          contextHandle: context,
          evidenceHandles: e,
        }),
      );
    variants.push(
      Schemas.object({
        kind: { const: 'withhold' },
        subjectHandle: h,
        reason: { type: 'string', minLength: 1, maxLength: 1024, pattern: '\\S' },
        contextHandle: context,
        evidenceHandles: e,
      }),
    );
    return {
      $schema: 'https://json-schema.org/draft/2020-12/schema',
      title: `SIR extraction task ${task.taskId}`,
      ...Schemas.object({
        taskId: { const: task.taskId },
        proposals: Schemas.array({ anyOf: variants }, 0, task.maxProposals),
      }),
    };
  }
  public static validate(
    task: ExtractionTask,
    output: unknown,
    schema: JsonSchemaValidator,
  ): readonly Violation[] {
    const shape = schema.validate(output, this.schema(task));
    if (shape.length) return shape;
    const batch = output as ExtractionBatch;
    const errors: Violation[] = [];
    const fail = (detail: string) =>
      errors.push({ code: 'extraction:policy', subject: task.taskId, detail });
    const known = new Map<string, { kind: string; facets: string[] }>(
      task.existing.map((r) => [r.handle, { kind: r.kind, facets: [...r.facets] }]),
    );
    const seen = new Set<string>();
    for (const p of batch.proposals.filter((p) => p.kind === 'proposeRecord')) {
      const handle = p.handle as string;
      if (known.has(handle)) fail(`Duplicate declaration ${handle}`);
      else known.set(handle, { kind: p.recordKind as string, facets: [] });
    }
    for (const p of batch.proposals.filter((p) => p.kind === 'attachFacet')) {
      const row = known.get(p.subjectHandle as string);
      const facet = p.facetKind as string;
      if (!row) {
        fail('Facet subject was not declared');
        continue;
      }
      if (!federation.permittedFacets(row.kind).some((f) => f.kind === facet))
        fail(`Incompatible facet ${facet}`);
      else if (!row.facets.includes(facet)) row.facets.push(facet);
    }
    const check = (handle: unknown, iris: readonly string[], message: string) => {
      const row = known.get(handle as string);
      if (
        !row ||
        (iris.length && !iris.some((i) => federation.actualClasses(row.kind, row.facets).has(i)))
      )
        fail(`${message}: undeclared or wrong handle ${String(handle)}`);
      return row;
    };
    for (const p of batch.proposals) {
      const { evidenceHandles: _, ...fact } = p;
      const key = CanonicalJson.encode(fact);
      if (seen.has(key)) fail('Duplicate proposal; merge evidence in one proposal');
      seen.add(key);
      if (p.kind === 'proposeRecord' || p.kind === 'attachFacet') continue;
      if (p.kind === 'withhold') {
        check(p.subjectHandle, [], 'Withheld fact subject');
        continue;
      }
      if (p.kind === 'assertAssociation') {
        const a = SirRdfCodec.associationRules.find((a) => a.kind === p.associationKind)!;
        check(p.sourceHandle, a.sourceIris, 'Association source');
        check(p.targetHandle, a.targetIris, 'Association target');
        continue;
      }
      const core = federation.core.properties.find((x) => x.iri === p.predicateIri);
      const spec = federation.properties.find((x) => x.iri === p.predicateIri);
      const subject = check(
        p.subjectHandle,
        core?.domainIris ?? spec?.allowedSubjectClassIris ?? [],
        'Field subject',
      );
      if (core && subject) {
        const binding = CoreBindings.fields.find((b) => b.label === core.label);
        if (
          binding &&
          binding.direction !== 'inverse' &&
          !CoreBindings.matches(binding, subject.kind)
        )
          fail(`Core field not admitted on ${subject.kind}:${core.label}`);
      }
      if (p.kind === 'assertReference') {
        // Qualified evidence properties refer to pre-authorized span handles in the evidence channel; never a model-minted span.
        const range = core?.rangeIris ?? spec?.allowedTargetClassIris ?? [];
        if (task.evidenceHandles.includes(p.targetHandle as string)) {
          if (!range.includes(federation.byKind.get(RecordKinds.SourceSpan)!.iri))
            fail('Evidence handle used for an incompatible reference');
        } else check(p.targetHandle, range, 'Field target');
      }
    }
    return errors;
  }
}

/** Small illustrative task: semantic classification of already-established operation and input identities. */
export class ExampleExtraction {
  public static task(): ExtractionTask {
    const p = federation.properties.find((x) => x.fieldKey === ExtensionFields.Backend.HttpMethod);
    if (!p) throw Error('Registry changed');
    return {
      taskId: 'classifyHttpOperation',
      producer: 'semantic',
      modules: ['software', 'backend'],
      ontologyPins: federation.pins,
      existing: [
        { handle: 'operation', kind: RecordKinds.Operation, facets: [] },
        { handle: 'input', kind: RecordKinds.OperationInput, facets: [] },
      ],
      slots: [],
      evidenceHandles: ['routeDeclaration', 'requestInput'],
      contextHandles: ['applicationContext'],
      allowedFacetKinds: [FacetKinds.Backend.HttpOperation, FacetKinds.Backend.HttpRequestInput],
      allowedPredicateIris: [p.iri],
      allowedAssociationKinds: [AssociationKinds.Backend.HasHttpRequestInput],
      maxProposals: 6,
    };
  }
  public static batch(): ExtractionBatch {
    const p = federation.properties.find((x) => x.fieldKey === ExtensionFields.Backend.HttpMethod)!;
    return {
      taskId: 'classifyHttpOperation',
      proposals: [
        {
          kind: 'attachFacet',
          facetKind: FacetKinds.Backend.HttpOperation,
          subjectHandle: 'operation',
          contextHandle: 'applicationContext',
          evidenceHandles: ['routeDeclaration'],
        },
        {
          kind: 'attachFacet',
          facetKind: FacetKinds.Backend.HttpRequestInput,
          subjectHandle: 'input',
          contextHandle: 'applicationContext',
          evidenceHandles: ['requestInput'],
        },
        {
          kind: 'assertLiteral',
          predicateIri: p.iri,
          subjectHandle: 'operation',
          value: 'POST',
          contextHandle: 'applicationContext',
          evidenceHandles: ['routeDeclaration'],
        },
        {
          kind: 'assertAssociation',
          associationKind: AssociationKinds.Backend.HasHttpRequestInput,
          sourceHandle: 'operation',
          targetHandle: 'input',
          contextHandle: 'applicationContext',
          evidenceHandles: ['routeDeclaration', 'requestInput'],
        },
      ],
    };
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const task = ExampleExtraction.task();
  const output = ExampleExtraction.batch();
  for (const [name, value] of [
    ['extraction-task.example.json', task],
    ['extraction-batch.schema.json', ExtractionContract.schema(task)],
    ['extraction-batch.example.json', output],
  ] as const)
    writeFileSync(
      new URL('../generated/' + name, import.meta.url),
      JSON.stringify(value, null, 2) + '\n',
    );
  console.log('Bounded example generated; run tests to validate it');
}
