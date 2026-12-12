import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** Reviewed catalogue/registry are the inputs; generated contracts are never hand-edited. */
export type Json =
  null | boolean | number | string | readonly Json[] | { readonly [key: string]: Json };
export type Schema = { readonly [key: string]: unknown };
interface ClassEntry {
  readonly iri: string;
  readonly kind: string;
  readonly representation: string;
  readonly superclassIris: readonly string[];
  readonly family?: string;
  readonly sourceMode?: string;
  readonly allowedPrimaryCoreKinds?: readonly string[];
  readonly compatibleSameIdentitySpecialistKinds?: readonly string[];
}
interface CoreProperty {
  readonly iri: string;
  readonly label: string;
  readonly propertyKind: 'object' | 'datatype';
  readonly domainIris: readonly string[];
  readonly rangeIris: readonly string[];
  readonly representation: string;
  readonly logicalMapping: string;
  readonly directSoftwareShapeRules: readonly { readonly datatype?: string }[];
}
interface SpecialistProperty {
  readonly iri: string;
  readonly kind: string;
  readonly fieldKey?: string;
  readonly representation: 'literal-field' | 'reference-field' | 'typed-association';
  readonly allowedSubjectClassIris: readonly string[];
  readonly allowedTargetClassIris?: readonly string[];
  readonly literalDatatypes?: readonly string[];
  readonly superPropertyIris: readonly string[];
  readonly propertyShapes: readonly {
    readonly constraints: Readonly<Record<string, readonly unknown[]>>;
    readonly targets: readonly {
      readonly targetClassIris: readonly string[];
      readonly targetSubjectsOf: readonly string[];
      readonly targetObjectsOf: readonly string[];
      readonly targetNodes: readonly string[];
    }[];
  }[];
}
interface ModuleEntry {
  readonly dependencies: readonly string[];
  readonly classes: readonly ClassEntry[];
  readonly properties: readonly SpecialistProperty[];
}
export const XSD = 'http://www.w3.org/2001/XMLSchema#';
export const RDF_TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
export const VERSION = '0.1.0-draft.4';

export class InputFiles {
  static readonly #locations = new Map([
    ['federation.json', new URL(import.meta.resolve('@narys/ontology/federation.json'))],
    ['ontology-mapping.json', new URL('../../ontology-mapping.json', import.meta.url)],
    ['extension-registry.json', new URL('../../extension-registry.json', import.meta.url)],
  ]);

  public static bytes(name: string): Buffer {
    const location = InputFiles.#locations.get(name);
    if (location === undefined) throw Error(`Unknown SIR input: ${name}`);
    return readFileSync(location);
  }
  public static read<T>(name: string): T {
    return JSON.parse(this.bytes(name).toString('utf8')) as T;
  }
  public static sha(bytes: string | Buffer): string {
    return createHash('sha256').update(bytes).digest('hex');
  }
}

export class Federation {
  public readonly core = InputFiles.read<{
    readonly classes: readonly ClassEntry[];
    readonly properties: readonly CoreProperty[];
    readonly semanticRoleRegistry: readonly { readonly iri: string }[];
  }>('ontology-mapping.json');
  public readonly extension = InputFiles.read<{
    readonly source: {
      readonly coreMappingSha256: string;
      readonly federationManifestSha256: string;
    };
    readonly modules: Readonly<Record<string, ModuleEntry>>;
  }>('extension-registry.json');
  public readonly pins = Object.freeze({
    federationSha256: InputFiles.sha(InputFiles.bytes('federation.json')),
    coreMappingSha256: InputFiles.sha(InputFiles.bytes('ontology-mapping.json')),
    extensionRegistrySha256: InputFiles.sha(InputFiles.bytes('extension-registry.json')),
  });
  public readonly modules = ['software', ...Object.keys(this.extension.modules)];
  public readonly specialists = Object.entries(this.extension.modules).flatMap(([module, value]) =>
    value.classes.map((c) => ({ ...c, module })),
  );
  public readonly classes = [
    ...this.core.classes.map((c) => ({ ...c, module: 'software' })),
    ...this.specialists,
  ];
  public readonly properties = Object.entries(this.extension.modules).flatMap(([module, value]) =>
    value.properties.map((p) => ({ ...p, module })),
  );
  public readonly primaries = this.classes.filter((c) =>
    ['instance-record', 'specialist-record', 'record-or-facet'].includes(c.representation),
  );
  public readonly facets = this.specialists.filter((c) =>
    ['facet-only', 'record-or-facet'].includes(c.representation),
  );
  public readonly byKind = new Map(this.classes.map((c) => [c.kind, c]));
  public readonly byIri = new Map(this.classes.map((c) => [c.iri, c]));
  public readonly coreByLabel = new Map(this.core.properties.map((p) => [p.label, p]));
  public constructor() {
    if (
      this.pins.coreMappingSha256 !== this.extension.source.coreMappingSha256 ||
      this.pins.federationSha256 !== this.extension.source.federationManifestSha256
    )
      throw Error('Registry pin mismatch');
    if (this.classes.length !== this.byKind.size || this.classes.length !== this.byIri.size)
      throw Error('Duplicate class');
    if (
      new Set([...this.core.properties, ...this.properties].map((p) => p.iri)).size !==
      this.core.properties.length + this.properties.length
    )
      throw Error('Duplicate predicate');
    for (const c of this.classes) this.ancestors(c.iri);
  }
  public ancestors(iri: string, stack: readonly string[] = []): Set<string> {
    if (stack.includes(iri)) throw Error('Class inheritance cycle');
    const c = this.byIri.get(iri);
    if (!c) throw Error(`Unknown class ${iri}`);
    return new Set([
      iri,
      ...c.superclassIris.flatMap((p) => [...this.ancestors(p, [...stack, iri])]),
    ]);
  }
  public permittedFacets(kind: string): readonly ClassEntry[] {
    return this.facets.filter(
      (f) =>
        f.kind !== kind &&
        (f.allowedPrimaryCoreKinds?.includes(kind) ||
          f.compatibleSameIdentitySpecialistKinds?.includes(kind)),
    );
  }
  public actualClasses(kind: string, facets: readonly string[]): Set<string> {
    const kinds = [kind, ...facets];
    return new Set(
      kinds.flatMap((k) => {
        const c = this.byKind.get(k);
        if (!c) throw Error(`Unknown kind ${k}`);
        return [...this.ancestors(c.iri)];
      }),
    );
  }
  public possibleClasses(kind: string): Set<string> {
    return this.actualClasses(
      kind,
      this.permittedFacets(kind).map((f) => f.kind),
    );
  }
  public possibleTargets(iris: readonly string[]): readonly string[] {
    return this.primaries
      .filter((c) => !iris.length || iris.some((i) => this.possibleClasses(c.kind).has(i)))
      .map((c) => c.kind);
  }
  public primary(kind: string): boolean {
    return this.primaries.some((c) => c.kind === kind);
  }
  public moduleClosure(modules: readonly string[]): boolean {
    return (
      modules.includes('software') &&
      new Set(modules).size === modules.length &&
      modules.every(
        (m) =>
          m === 'software' ||
          (this.extension.modules[m] !== undefined &&
            this.extension.modules[m].dependencies.every((d) => modules.includes(d))),
      )
    );
  }
}

export const federation = new Federation();
export const RECORD_PATTERN = '^urn:narys:sir:record:[a-f0-9]{64}$';
export const ASSOCIATION_PATTERN = '^urn:narys:sir:association:[a-f0-9]{64}$';
export const SNAPSHOT_PATTERN = '^urn:narys:sir:snapshot:[a-f0-9]{64}$';
export const SHA_PATTERN = '^[a-f0-9]{64}$';
export const HANDLE_PATTERN = '^[A-Za-z][A-Za-z0-9_-]{0,63}$';

/** An explicit executable mapping for every foundational predicate. Direction is relative to the record. */
export interface FieldBinding {
  readonly label: string;
  readonly path: string;
  readonly kinds: readonly string[] | '*';
  readonly direction?: 'inverse';
  readonly many?: boolean;
  readonly vocabulary?: boolean;
}
const regions = federation.primaries.filter((c) => c.family === 'region').map((c) => c.kind);
const actions = federation.primaries.filter((c) => c.family === 'action').map((c) => c.kind);
const behavior = [...regions, ...actions];
export class CoreBindings {
  public static readonly fields: readonly FieldBinding[] = [
    { label: 'is in callable', path: 'callableId', kinds: ['BehaviorPath'] },
    {
      label: 'checks operation input',
      path: 'checkedInputIds',
      kinds: ['GuardCondition'],
      many: true,
    },
    {
      label: 'requires guard true',
      path: 'requiredTrueGuardIds',
      kinds: ['BehaviorPath'],
      many: true,
    },
    {
      label: 'requires guard false',
      path: 'requiredFalseGuardIds',
      kinds: ['BehaviorPath'],
      many: true,
    },
    { label: 'has leading call site', path: 'leadingCallSiteId', kinds: ['BehaviorPath'] },
    { label: 'continues with behavior path', path: 'nextPathId', kinds: ['BehaviorPath'] },
    { label: 'has call site caller', path: 'callerId', kinds: ['CallSite'] },
    { label: 'has call target reference', path: 'targetReferenceId', kinds: ['CallSite'] },
    {
      label: 'has selected call binding',
      path: 'selectedBindingIds',
      kinds: ['BehaviorPath'],
      many: true,
    },
    { label: 'binding has reference', path: 'referenceId', kinds: ['TargetBinding'] },
    { label: 'binding has callable', path: 'callableId', kinds: ['TargetBinding'] },
    { label: 'reaches declared outcome', path: 'outcomeId', kinds: ['BehaviorPath'] },
    { label: 'has source evidence', path: 'evidenceIds', kinds: '*', many: true },
    { label: 'is at source revision', path: 'revisionId', kinds: ['SourceSpan'] },
    { label: 'has input name', path: 'inputName', kinds: ['OperationInput'] },
    { label: 'has guard expression', path: 'guardExpression', kinds: ['GuardCondition'] },
    { label: 'has callable name', path: 'callableName', kinds: ['Callable'] },
    {
      label: 'has written reference text',
      path: 'writtenReferenceText',
      kinds: ['WrittenCallableReference', 'WrittenCallTargetReference'],
    },
    { label: 'has binding level', path: 'bindingLevel', kinds: ['TargetBinding'] },
    { label: 'has repository identifier', path: 'repositoryIdentifier', kinds: ['SourceRevision'] },
    { label: 'has revision identifier', path: 'revisionIdentifier', kinds: ['SourceRevision'] },
    { label: 'has source path', path: 'path', kinds: ['SourceSpan'] },
    { label: 'has start line', path: 'startLine', kinds: ['SourceSpan'] },
    { label: 'has end line', path: 'endLine', kinds: ['SourceSpan'] },
    { label: 'is written in module', path: 'moduleId', kinds: ['WrittenModuleReference'] },
    {
      label: 'assesses module reference',
      path: 'referenceId',
      kinds: ['ModuleReferenceResolution'],
    },
    { label: 'has located module', path: 'locatedModuleId', kinds: ['ModuleReferenceResolution'] },
    {
      label: 'continues with resolution',
      path: 'nextResolutionId',
      kinds: ['ModuleReferenceResolution'],
    },
    { label: 'has module specifier', path: 'moduleSpecifier', kinds: ['WrittenModuleReference'] },
    {
      label: 'has written local name',
      path: 'writtenLocalName',
      kinds: ['WrittenModuleReference'],
    },
    {
      label: 'has referenced export name',
      path: 'referencedExportName',
      kinds: ['WrittenModuleReference'],
    },
    {
      label: 'has module reference kind',
      path: 'moduleReferenceKind',
      kinds: ['WrittenModuleReference'],
    },
    {
      label: 'has module reference usage',
      path: 'moduleReferenceUsage',
      kinds: ['WrittenModuleReference'],
    },
    {
      label: 'has module resolution outcome',
      path: 'outcome',
      kinds: ['ModuleReferenceResolution'],
    },
    { label: 'has descriptive name', path: 'descriptiveName', kinds: '*' },
    { label: 'has declared input type', path: 'declaredInputTypeId', kinds: ['OperationInput'] },
    { label: 'has callable kind', path: 'callableKind', kinds: ['Callable'] },
    { label: 'has source order', path: 'placement.sourceOrder', kinds: behavior },
    {
      label: 'has flow owner',
      path: 'ownerId',
      kinds: [...behavior, 'ControlPoint', 'ControlFlowTransition'],
    },
    { label: 'has control point', path: 'regionId', kinds: ['ControlPoint'], direction: 'inverse' },
    { label: 'has control point kind', path: 'pointKind', kinds: ['ControlPoint'] },
    { label: 'has flow source', path: 'sourceId', kinds: ['ControlFlowTransition'] },
    { label: 'has flow target', path: 'targetId', kinds: ['ControlFlowTransition'] },
    { label: 'has flow kind', path: 'transitionKind', kinds: ['ControlFlowTransition'] },
    {
      label: 'has flow guard',
      path: 'guardId',
      kinds: ['Loop', 'CollectionIteration', 'Decision', 'ControlFlowTransition'],
    },
    {
      label: 'has case expression',
      path: 'caseExpression',
      kinds: ['BranchRegion', 'ControlFlowTransition'],
    },
    { label: 'has branch kind', path: 'branchKind', kinds: ['BranchRegion'] },
    { label: 'has loop kind', path: 'loopKind', kinds: ['Loop', 'CollectionIteration'] },
    { label: 'has iteration source', path: 'iterationSource', kinds: ['CollectionIteration'] },
    { label: 'has pending completion', path: 'cleanup.token', kinds: ['ControlFlowTransition'] },
    { label: 'has cleanup boundary', path: 'cleanup.boundaryId', kinds: ['ControlFlowTransition'] },
    {
      label: 'has pending completion kind',
      path: 'cleanup.completionKind',
      kinds: ['ControlFlowTransition'],
    },
    { label: 'has written expression', path: 'writtenExpression', kinds: '*' },
    { label: 'has start column', path: 'startColumn', kinds: ['SourceSpan'] },
    { label: 'has end column', path: 'endColumn', kinds: ['SourceSpan'] },
    {
      label: 'has applicable call binding',
      path: 'applicableBindingIds',
      kinds: ['CallSite'],
      many: true,
    },
    { label: 'has claim subject', path: 'subjectId', kinds: ['SemanticRoleClaim', 'EffectClaim'] },
    { label: 'has semantic role', path: 'roleIri', kinds: ['SemanticRoleClaim'], vocabulary: true },
    { label: 'has effect kind', path: 'effectKind', kinds: ['EffectClaim'] },
    { label: 'has effect target', path: 'effectTargetId', kinds: ['EffectClaim'] },
    {
      label: 'has claim basis',
      path: 'basis',
      kinds: [
        'SemanticRoleClaim',
        'EffectClaim',
        'BehaviorGroup',
        'WorkflowDefinition',
        'WorkflowTransition',
      ],
    },
    { label: 'has semantic description', path: 'semanticDescription', kinds: '*' },
    { label: 'has workflow scope', path: 'scopeId', kinds: ['WorkflowDefinition'] },
    {
      label: 'has workflow entry',
      path: 'entryStepIds',
      kinds: ['WorkflowDefinition'],
      many: true,
    },
    { label: 'is in workflow', path: 'workflowId', kinds: ['WorkflowStep', 'WorkflowTransition'] },
    { label: 'references workflow participant', path: 'participantId', kinds: ['WorkflowStep'] },
    { label: 'has participation occurrence', path: 'occurrenceSpanId', kinds: ['WorkflowStep'] },
    { label: 'has evidenced workflow outcome', path: 'outcomeSpanId', kinds: ['WorkflowStep'] },
    { label: 'has preceding step', path: 'fromStepId', kinds: ['WorkflowTransition'] },
    { label: 'has following step', path: 'toStepId', kinds: ['WorkflowTransition'] },
    { label: 'has progression kind', path: 'progressionKind', kinds: ['WorkflowTransition'] },
    { label: 'has progression witness', path: 'witnessId', kinds: ['WorkflowTransition'] },
    { label: 'has progression invocation', path: 'invocationId', kinds: ['WorkflowTransition'] },
    {
      label: 'has progression condition evidence',
      path: 'conditionEvidenceIds',
      kinds: ['WorkflowTransition'],
      many: true,
    },
    { label: 'groups behavior', path: 'memberIds', kinds: ['BehaviorGroup'], many: true },
    { label: 'has group region', path: 'regionId', kinds: ['BehaviorGroup'] },
    { label: 'has gap subject', path: 'subjectId', kinds: ['AnalysisGap'] },
    { label: 'has gap reason', path: 'reason', kinds: ['AnalysisGap'] },
  ];
  public static readonly derived = [
    'has body',
    'contains behavior',
    'has protected region',
    'has catch clause',
    'has finally clause',
  ] as const;
  public static readonly associations = federation.core.properties
    .filter((p) => p.representation === 'association')
    .map((p) => ({
      kind: p.logicalMapping.split('(')[0]!,
      iri: p.iri,
      sourceIris: p.domainIris,
      targetIris: p.rangeIris,
      module: 'software',
    }));
  public static verify(): void {
    const labels = [
      ...this.fields.map((f) => f.label),
      ...this.derived,
      ...federation.core.properties
        .filter((p) => p.representation === 'association')
        .map((p) => p.label),
    ];
    if (
      new Set(labels).size !== labels.length ||
      labels.length !== federation.core.properties.length ||
      labels.some((l) => !federation.coreByLabel.has(l))
    )
      throw Error('Foundation predicate mapping is not total and exclusive');
  }
  public static iri(label: string): string {
    const p = federation.coreByLabel.get(label);
    if (!p) throw Error(label);
    return p.iri;
  }
  public static datatype(p: CoreProperty): string {
    const datatypes = [
      ...new Set([
        ...p.rangeIris,
        ...p.directSoftwareShapeRules.flatMap((s) => (s.datatype ? [s.datatype] : [])),
      ]),
    ];
    if (datatypes.length !== 1 || !datatypes[0]!.startsWith(XSD))
      throw Error(`Missing/ambiguous datatype on ${p.label}`);
    return datatypes[0]!;
  }
  public static matches(binding: FieldBinding, kind: string): boolean {
    return binding.kinds === '*' || binding.kinds.includes(kind);
  }
}
CoreBindings.verify();

export class Schemas {
  public static ref(name: string): Schema {
    return { $ref: `#/$defs/${name}` };
  }
  public static string(pattern?: string): Schema {
    return { type: 'string', minLength: 1, ...(pattern ? { pattern } : {}) };
  }
  public static text(): Schema {
    return { type: 'string' };
  }
  public static enum(...values: readonly string[]): Schema {
    return { type: 'string', enum: values };
  }
  public static object(
    properties: Record<string, Schema>,
    required: readonly string[] = Object.keys(properties),
  ): Schema {
    return { type: 'object', properties, required, additionalProperties: false };
  }
  public static array(items: Schema, minItems = 0, maxItems?: number): Schema {
    return {
      type: 'array',
      items,
      uniqueItems: true,
      minItems,
      ...(maxItems === undefined ? {} : { maxItems }),
    };
  }
  public static id(kinds: readonly string[] = federation.primaries.map((c) => c.kind)): Schema {
    return { type: 'string', pattern: RECORD_PATTERN, 'x-sir-targetKinds': kinds };
  }
  public static ids(kinds: readonly string[], minItems = 0, maxItems?: number): Schema {
    return this.array(this.id(kinds), minItems, maxItems);
  }
  public static int(minimum = 1): Schema {
    return { type: 'integer', minimum, maximum: Number.MAX_SAFE_INTEGER };
  }
  public static literal(datatype: string): Schema {
    if (datatype === XSD + 'string') return this.text();
    if (datatype === XSD + 'integer')
      return {
        type: 'integer',
        minimum: Number.MIN_SAFE_INTEGER,
        maximum: Number.MAX_SAFE_INTEGER,
      };
    if (datatype === XSD + 'boolean') return { type: 'boolean' };
    throw Error(`Unsupported datatype: ${datatype}`);
  }
  public static specValue(p: SpecialistProperty): Schema {
    if (p.representation === 'literal-field') {
      if (p.literalDatatypes?.length !== 1) throw Error(`Non-single datatype ${p.kind}`);
      return this.literal(p.literalDatatypes[0]!);
    }
    return this.id(federation.possibleTargets(p.allowedTargetClassIris ?? []));
  }
}

export class ContractCompiler {
  public readonly defs: Record<string, Schema> = {};
  public readonly recordNames: string[] = [];
  public readonly facetNames: string[] = [];
  public readonly associationNames: string[] = [];
  public readonly associations = [
    ...CoreBindings.associations,
    ...federation.properties
      .filter((p) => p.representation === 'typed-association')
      .map((p) => ({
        kind: p.kind,
        iri: p.iri,
        sourceIris: p.allowedSubjectClassIris,
        targetIris: p.allowedTargetClassIris ?? [],
        module: p.module,
      })),
  ];
  public static name(kind: string): string {
    return kind.replaceAll('.', '_');
  }
  public static bindingsFor(kind: string): readonly FieldBinding[] {
    return CoreBindings.fields.filter((b) => CoreBindings.matches(b, kind));
  }
  public static fieldSchema(binding: FieldBinding, kind: string): Schema {
    const p = federation.coreByLabel.get(binding.label)!;
    const key = binding.path.split('.').at(-1)!;
    const enums: Record<string, readonly string[]> = {
      callableKind: ['function', 'method', 'constructor', 'accessor', 'lambda', 'other'],
      bindingLevel: ['declared', 'implementation'],
      moduleReferenceKind: ['import', 're-export'],
      moduleReferenceUsage: ['value', 'type-only'],
      outcome: ['resolved', 'unresolved'],
      pointKind: ['entry', 'exit', 'exception-exit', 'test', 'dispatch', 'join', 'resume'],
      transitionKind: [
        'normal',
        'true',
        'false',
        'case',
        'default',
        'case-unmatched',
        'iteration-next',
        'iteration-exhausted',
        'exception',
        'return',
        'throw',
        'break',
        'continue',
        'finally-enter',
        'finally-resume',
      ],
      branchKind: ['true', 'false', 'case', 'default'],
      loopKind:
        kind === 'CollectionIteration'
          ? ['collection']
          : ['pre-test', 'post-test', 'counted', 'unconditional'],
      completionKind: ['normal', 'return', 'throw', 'break', 'continue'],
      basis: ['source-supported', 'inferred'],
      roleIri: federation.core.semanticRoleRegistry.map((r) => r.iri),
      progressionKind: ['local', 'invocation', 'request', 'handoff'],
    };
    let value: Schema;
    if (enums[key]) value = Schemas.enum(...enums[key]!);
    else if (p.propertyKind === 'object')
      value = Schemas.id(
        federation.possibleTargets(binding.direction === 'inverse' ? p.domainIris : p.rangeIris),
      );
    else if (['startLine', 'endLine', 'startColumn', 'endColumn', 'sourceOrder'].includes(key))
      value = Schemas.int();
    else if (
      [
        'writtenReferenceText',
        'repositoryIdentifier',
        'revisionIdentifier',
        'path',
        'reason',
        'moduleSpecifier',
        'writtenLocalName',
        'referencedExportName',
        'iterationSource',
        'effectKind',
        'token',
        'semanticDescription',
      ].includes(key)
    )
      value = Schemas.string('\\S');
    else value = Schemas.text();
    return binding.many
      ? Schemas.array(
          value,
          ['memberIds', 'entryStepIds'].includes(key) ? 1 : 0,
          key === 'selectedBindingIds' ? 2 : undefined,
        )
      : value;
  }
  public static required(kind: string): readonly string[] {
    const specific: Record<string, readonly string[]> = {
      SourceRevision: ['repositoryIdentifier', 'revisionIdentifier'],
      SourceSpan: [
        'revisionId',
        'path',
        'startLine',
        'endLine',
        'fileSha256',
        'startByte',
        'endByteExclusive',
        'granularity',
      ],
      Loop: ['ownerId', 'placement', 'loopKind'],
      CollectionIteration: ['ownerId', 'placement', 'loopKind', 'iterationSource'],
      BranchRegion: ['ownerId', 'placement', 'branchKind'],
      CallSite: ['targetReferenceId', 'applicableBindingIds'],
      ControlPoint: ['ownerId', 'regionId', 'pointKind'],
      ControlFlowTransition: ['ownerId', 'sourceId', 'targetId', 'transitionKind'],
      GuardCondition: ['checkedInputIds'],
      WrittenCallableReference: ['writtenReferenceText'],
      WrittenCallTargetReference: ['writtenReferenceText'],
      TargetBinding: ['referenceId', 'callableId', 'bindingLevel'],
      WrittenModuleReference: [
        'moduleId',
        'moduleSpecifier',
        'writtenLocalName',
        'referencedExportName',
        'moduleReferenceKind',
      ],
      ModuleReferenceResolution: ['referenceId', 'outcome'],
      SemanticRoleClaim: ['subjectId', 'roleIri', 'basis'],
      EffectClaim: ['subjectId', 'effectKind', 'basis'],
      BehaviorGroup: ['regionId', 'memberIds', 'basis'],
      AnalysisGap: ['subjectId', 'reason'],
      BehaviorPath: ['requiredTrueGuardIds', 'requiredFalseGuardIds', 'selectedBindingIds'],
      WorkflowDefinition: ['scopeId', 'entryStepIds', 'semanticDescription', 'basis'],
      WorkflowStep: ['workflowId', 'participantId', 'occurrenceSpanId'],
      WorkflowTransition: [
        'workflowId',
        'fromStepId',
        'toStepId',
        'progressionKind',
        'witnessId',
        'conditionEvidenceIds',
        'basis',
      ],
    };
    return specific[kind] ?? (regions.includes(kind) ? ['ownerId', 'placement'] : []);
  }
  public generate(): Schema {
    this.defs.IdentityKey = Schemas.object({
      policy: Schemas.enum(
        'revision',
        'source-span',
        'source-declaration',
        'source-occurrence',
        'logical-boundary',
        'contextual-finding',
        'synthetic-control',
        'relationship',
        'fixture',
      ),
      key: Schemas.string('\\S'),
    });
    this.defs.Placement = {
      oneOf: [
        Schemas.object({ kind: { const: 'root' } }),
        Schemas.object(
          {
            kind: { const: 'child' },
            parentId: Schemas.id(behavior),
            sourceOrder: Schemas.int(),
            exceptionRole: Schemas.enum('protected', 'catch', 'finally'),
          },
          ['kind', 'parentId', 'sourceOrder'],
        ),
      ],
    };
    this.defs.Cleanup = Schemas.object({
      boundaryId: Schemas.id(['ExceptionBoundary']),
      completionKind: Schemas.enum('normal', 'return', 'throw', 'break', 'continue'),
      token: Schemas.string('\\S'),
    });
    for (const c of federation.facets) {
      const name = `Facet_${ContractCompiler.name(c.kind)}`;
      this.facetNames.push(name);
      this.defs[name] = Schemas.object({
        kind: { const: c.kind },
        evidenceIds: Schemas.ids(['SourceSpan'], 1),
      });
    }
    this.defs.Facet = { oneOf: this.facetNames.map(Schemas.ref) };
    for (const c of federation.primaries) {
      const kind = c.kind,
        name = `Record_${ContractCompiler.name(kind)}`;
      this.recordNames.push(name);
      const props: Record<string, Schema> = {
        id: Schemas.id([kind]),
        kind: { const: kind },
        identity: Schemas.ref('IdentityKey'),
        evidenceIds: Schemas.ids(['SourceSpan']),
        descriptiveName: Schemas.text(),
        contextId: Schemas.string(HANDLE_PATTERN),
        writtenExpression: Schemas.text(),
      };
      const required = [
        'id',
        'kind',
        'identity',
        'evidenceIds',
        ...ContractCompiler.required(kind),
      ];
      for (const binding of ContractCompiler.bindingsFor(kind))
        if (!binding.path.includes('.'))
          props[binding.path] = ContractCompiler.fieldSchema(binding, kind);
      if (behavior.includes(kind)) props.placement = Schemas.ref('Placement');
      if (kind === 'ControlFlowTransition') props.cleanup = Schemas.ref('Cleanup');
      if (kind === 'SourceSpan')
        Object.assign(props, {
          fileSha256: Schemas.string(SHA_PATTERN),
          startByte: Schemas.int(0),
          endByteExclusive: Schemas.int(0),
          granularity: Schemas.enum('line', 'column'),
        });
      const allowedFacets = federation.permittedFacets(kind);
      if (allowedFacets.length)
        props.facets = Schemas.array(
          {
            oneOf: allowedFacets.map((f) => Schemas.ref(`Facet_${ContractCompiler.name(f.kind)}`)),
          },
          1,
          allowedFacets.length,
        );
      const possible = federation.possibleClasses(kind);
      const fields = federation.properties.filter(
        (p) =>
          p.representation !== 'typed-association' &&
          p.allowedSubjectClassIris.some((i) => possible.has(i)),
      );
      if (fields.length) {
        const fragments: Record<string, Schema> = {};
        for (const p of fields) {
          if (!p.fieldKey) throw Error(`Missing field key ${p.kind}`);
          fragments[p.fieldKey] = Schemas.array(Schemas.specValue(p), 1);
        }
        const extensionName = `Extension_${ContractCompiler.name(kind)}`;
        this.defs[extensionName] = { ...Schemas.object(fragments, []), minProperties: 1 };
        props.extensions = Schemas.ref(extensionName);
      }
      this.defs[name] = Schemas.object(props, required);
    }
    this.defs.SirRecord = { oneOf: this.recordNames.map(Schemas.ref) };
    for (const a of this.associations) {
      const name = `Association_${ContractCompiler.name(a.kind)}`;
      this.associationNames.push(name);
      this.defs[name] = Schemas.object(
        {
          id: Schemas.string(ASSOCIATION_PATTERN),
          kind: { const: a.kind },
          sourceId: Schemas.id(federation.possibleTargets(a.sourceIris)),
          targetId: Schemas.id(federation.possibleTargets(a.targetIris)),
        },
        ['id', 'kind', 'sourceId', 'targetId'],
      );
    }
    this.defs.Association = { oneOf: this.associationNames.map(Schemas.ref) };
    this.defs.Context = Schemas.object(
      {
        id: Schemas.string(HANDLE_PATTERN),
        kind: Schemas.enum(
          'compiler-configuration',
          'application-resolution',
          'domain-context',
          'scenario',
        ),
        configurationSha256: Schemas.string(SHA_PATTERN),
        evidenceIds: Schemas.ids(['SourceSpan'], 1),
      },
      ['id', 'kind', 'evidenceIds'],
    );
    this.defs.Coverage = Schemas.object({
      subjectId: Schemas.id(),
      analysis: Schemas.enum(
        'structure',
        'behavior',
        'module-resolution',
        'semantics',
        ...federation.modules.filter((m) => m !== 'software'),
      ),
      status: Schemas.enum('complete', 'partial', 'not-assessed'),
      gapIds: Schemas.ids(['AnalysisGap']),
    });
    this.defs.AnalysisRun = Schemas.object({
      id: Schemas.string(HANDLE_PATTERN),
      producer: Schemas.string(),
      producerVersion: Schemas.string(),
      inputSha256: Schemas.string(SHA_PATTERN),
      startedAt: { type: 'string', format: 'date-time' },
    });
    this.defs.FactObject = {
      oneOf: [
        Schemas.object({
          kind: { const: 'iri' },
          value: Schemas.string('^[A-Za-z][A-Za-z0-9+.-]*:'),
        }),
        ...[XSD + 'string', XSD + 'integer', XSD + 'boolean'].map((datatype) =>
          Schemas.object({
            kind: { const: 'literal' },
            datatype: { const: datatype },
            value: Schemas.literal(datatype),
          }),
        ),
      ],
    };
    this.defs.AssertionSupport = Schemas.object(
      {
        runId: Schemas.string(HANDLE_PATTERN),
        contextId: Schemas.string(HANDLE_PATTERN),
        evidenceIds: Schemas.ids(['SourceSpan']),
        basis: Schemas.enum('deterministic', 'source-supported', 'inferred', 'fixture'),
      },
      ['runId', 'evidenceIds', 'basis'],
    );
    this.defs.FactProvenance = Schemas.object({
      subjectId: Schemas.id(),
      predicateIri: Schemas.enum(
        RDF_TYPE,
        ...federation.core.properties.map((p) => p.iri),
        ...federation.properties.map((p) => p.iri),
      ),
      object: Schemas.ref('FactObject'),
      supports: Schemas.array(Schemas.ref('AssertionSupport'), 1),
    });
    this.defs.AssociationProvenance = Schemas.object({
      associationId: Schemas.string(ASSOCIATION_PATTERN),
      supports: Schemas.array(Schemas.ref('AssertionSupport'), 1),
    });
    this.defs.Snapshot = Schemas.object({
      schemaVersion: { const: VERSION },
      snapshotId: Schemas.string(SNAPSHOT_PATTERN),
      sourceRevisionId: Schemas.id(['SourceRevision']),
      analysisMode: Schemas.enum('repository-static', 'source-scenario'),
      ontology: Schemas.object({
        ...Object.fromEntries(Object.entries(federation.pins).map(([k, v]) => [k, { const: v }])),
        modules: Schemas.array(Schemas.enum(...federation.modules), 1, federation.modules.length),
      }),
      records: Schemas.array(Schemas.ref('SirRecord'), 1),
      associations: Schemas.array(Schemas.ref('Association')),
      contexts: Schemas.array(Schemas.ref('Context')),
      coverage: Schemas.array(Schemas.ref('Coverage')),
      provenance: Schemas.object({
        runs: Schemas.array(Schemas.ref('AnalysisRun'), 1),
        facts: Schemas.array(Schemas.ref('FactProvenance')),
        associations: Schemas.array(Schemas.ref('AssociationProvenance')),
      }),
    });
    return {
      $schema: 'https://json-schema.org/draft/2020-12/schema',
      $id: 'urn:narys:sir:contract:' + VERSION,
      title: 'Canonical SIR snapshot',
      ...Schemas.ref('Snapshot'),
      $defs: this.defs,
    };
  }
}

/** Types are generated directly from exactly the schemas emitted above, including typed reference ranges. */
export class TypeEmitter {
  public static value(s: Schema): string {
    if (typeof s.$ref === 'string') return s.$ref.split('/').at(-1)!;
    if ('const' in s) return JSON.stringify(s.const);
    if (Array.isArray(s.enum)) return s.enum.map((v) => JSON.stringify(v)).join(' | ');
    if (Array.isArray(s['x-sir-targetKinds']))
      return `RecordId<${s['x-sir-targetKinds'].map((v) => JSON.stringify(v)).join(' | ') || 'never'}>`;
    if (s.pattern === ASSOCIATION_PATTERN) return 'AssociationId';
    if (s.pattern === SNAPSHOT_PATTERN) return 'SnapshotId';
    if (s.pattern === SHA_PATTERN) return 'Sha256';
    if (Array.isArray(s.oneOf ?? s.anyOf))
      return ((s.oneOf ?? s.anyOf) as Schema[]).map((v) => `(${this.value(v)})`).join(' | ');
    if (Array.isArray(s.type)) return s.type.map((x) => this.value({ type: x })).join(' | ');
    if (s.type === 'object') {
      const required = new Set(s.required as readonly string[]);
      return `{ ${Object.entries(s.properties as Record<string, Schema>)
        .map(
          ([k, v]) =>
            `readonly ${JSON.stringify(k)}${required.has(k) ? '' : '?'}: ${this.value(v)};`,
        )
        .join(' ')} }`;
    }
    if (s.type === 'array') return `ReadonlyArray<${this.value(s.items as Schema)}>`;
    if (s.type === 'integer' || s.type === 'number') return 'number';
    if (s.type === 'string' || s.type === 'boolean' || s.type === 'null') return s.type;
    throw Error(`Unhandled schema ${JSON.stringify(s)}`);
  }
  public static emit(defs: Record<string, Schema>): string {
    return [
      '// Generated from reviewed mappings by ContractCompiler. DO NOT EDIT.',
      'declare const brand: unique symbol;',
      'export type RecordKind = ' +
        federation.primaries.map((c) => JSON.stringify(c.kind)).join(' | ') +
        ';',
      'export type RecordId<K extends RecordKind = RecordKind> = string & { readonly [brand]: {readonly record: K} };',
      'export type AssociationId = string & { readonly [brand]: "association" };',
      'export type SnapshotId = string & { readonly [brand]: "snapshot" };',
      'export type Sha256 = string & { readonly [brand]: "sha256" };',
      ...Object.entries(defs).map(
        ([name, schema]) => `export type ${name} = ${this.value(schema)};`,
      ),
      '',
    ].join('\n');
  }
}

/** Exposes the reviewed SIR vocabulary to TypeScript consumers. */
export class VocabularyEmitter {
  public static emit(compiler: ContractCompiler): string {
    return [
      '// Generated from reviewed mappings by ContractCompiler. DO NOT EDIT.',
      this.#object(
        'RecordKinds',
        federation.primaries.map(({ kind }) => kind),
      ),
      this.#object(
        'FacetKinds',
        federation.facets.map(({ kind }) => kind),
      ),
      this.#object(
        'AssociationKinds',
        compiler.associations.map(({ kind }) => kind),
      ),
      this.#object(
        'ExtensionFields',
        federation.properties.flatMap(({ fieldKey, representation }) =>
          fieldKey === undefined || representation === 'typed-association' ? [] : [fieldKey],
        ),
      ),
      this.#object(
        'AdmissionFields',
        CoreBindings.fields.map(({ path }) => path),
      ),
    ].join('\n\n') + '\n';
  }

  static #object(name: string, values: readonly string[]): string {
    const groups = new Map<string, string[]>();
    for (const value of new Set(values)) {
      const prefix = value.slice(0, value.indexOf('.') + 1);
      const group = groups.get(prefix) ?? [];
      group.push(value);
      groups.set(prefix, group);
    }
    const entries = Array.from(groups, ([prefix, group]) => {
      if (prefix === '') return group.map((value) => this.#entry(value, prefix, '  ')).join('\n');
      return [
        `  ${this.#member(prefix.slice(0, -1))}: Object.freeze({`,
        ...group.map((value) => this.#entry(value, prefix, '    ')),
        '  } as const),',
      ].join('\n');
    });
    return [`export const ${name} = Object.freeze({`, ...entries, '} as const);'].join('\n');
  }

  static #entry(value: string, prefix: string, indent: string): string {
    return `${indent}${this.#member(value.slice(prefix.length))}: ${JSON.stringify(value)},`;
  }

  static #member(value: string): string {
    return value.replace(/(^|_)([a-z])/gu, (_, _separator: string, letter: string) =>
      letter.toUpperCase(),
    );
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const c = new ContractCompiler();
  const schema = c.generate();
  writeFileSync(
    new URL('../generated/snapshot.schema.json', import.meta.url),
    JSON.stringify(schema, null, 2) + '\n',
  );
  writeFileSync(new URL('../generated/model.ts', import.meta.url), TypeEmitter.emit(c.defs));
  writeFileSync(new URL('../generated/vocabulary.ts', import.meta.url), VocabularyEmitter.emit(c));
  console.log(
    JSON.stringify(
      {
        classes: federation.classes.length,
        coreProperties: federation.core.properties.length,
        specialistProperties: federation.properties.length,
        records: c.recordNames.length,
        facets: c.facetNames.length,
        associations: c.associationNames.length,
        pins: federation.pins,
      },
      null,
      2,
    ),
  );
}
