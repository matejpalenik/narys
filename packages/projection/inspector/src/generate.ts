import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
type Schema = Record<string, unknown>;
/** Reuse the pinned schema fragments rather than duplicating upstream discriminator lists. */
class InspectorSchemaGenerator {
  static readonly #version: '0.1.0-draft.2' = '0.1.0-draft.2';

  private constructor() {}
  public static run(): void {
    const dir = fileURLToPath(new URL('../', import.meta.url));
    const projectionPath = resolve(dir, '../contract/generated/projection-scene.schema.json'),
      sirPath = fileURLToPath(import.meta.resolve('@narys/semantic-model/snapshot.schema.json'));
    const defs: Record<string, Schema> = {};
    const copy = (source: Record<string, Schema>, name: string): void => {
      if (defs[name]) return;
      const raw = source[name];
      if (!raw) throw Error(`Missing upstream schema: ${name}`);
      const definition = this.#clean(raw);
      if (!this.#isObject(definition)) throw Error(`Invalid upstream schema: ${name}`);
      defs[name] = definition;
      for (const [, reference] of JSON.stringify(definition).matchAll(
        /"\$ref":"#\/\$defs\/([^"/]+)"/g,
      )) {
        if (reference !== undefined) copy(source, reference);
      }
    };
    const p = this.#readDefinitions(projectionPath);
    const s = this.#readDefinitions(sirPath);
    for (const n of [
      'RecordId',
      'SnapshotId',
      'SceneId',
      'ScopeId',
      'NodeId',
      'EdgeId',
      'PortId',
      'RecordKind',
      'ContextSelection',
      'CoverageEntry',
      'RoleAnnotation',
      'NavigationAction',
      'Disclosure',
      'ScopeRelation',
      'FlowQualifier',
      'Port',
      'RelationFamily',
      'RelationContribution',
      'SupportBasis',
      'ContextId',
    ])
      copy(p, n);
    for (const n of ['Association', 'FactObject', 'AnalysisRun']) copy(s, n);
    const r = (name: string) => this.#ref(name),
      o = (props: Record<string, Schema>, optional: readonly string[] = []) =>
        this.#object(props, optional),
      e = (...values: string[]) => this.#enum(...values),
      c = (v: string) => this.#literal(v),
      a = (items: Schema, max = 64) => this.#array(items, max),
      t = (max?: number) => this.#text(max),
      i = (min = 0, max = Number.MAX_SAFE_INTEGER) => this.#integer(min, max),
      u = (...schemas: Schema[]) => this.#union(...schemas);
    defs.Selection = u(
      ...(['node', 'edge', 'port', 'member'] as const).map((kind) =>
        o({
          kind: c(kind),
          id: r({ node: 'NodeId', edge: 'EdgeId', port: 'PortId', member: 'RecordId' }[kind]),
        }),
      ),
    );
    defs.AssertionId = this.#identifier('assertion');
    defs.SupportEntryId = this.#identifier('support');
    defs.PageRequest = o({ offset: i(), limit: i(1, 64) });
    defs.Citation = u(
      o({ kind: c('record'), recordId: r('RecordId') }),
      o({ kind: c('support'), assertionId: r('AssertionId'), supportId: r('SupportEntryId') }),
    );
    defs.RecordBrief = o({ id: r('RecordId'), recordKind: r('RecordKind'), label: t() });
    defs.Subject = u(
      o({ kind: c('record'), record: r('RecordBrief') }),
      o({ kind: c('association'), association: r('Association') }),
    );
    defs.EvidenceLocation = o(
      {
        id: r('RecordId'),
        revisionId: r('RecordId'),
        repositoryIdentifier: t(),
        revisionIdentifier: t(),
        origin: e('primary', 'external'),
        path: t(),
        fileSha256: { type: 'string', pattern: '^[a-f0-9]{64}$' },
        startByte: i(),
        endByteExclusive: i(1),
        startLine: i(1),
        endLine: i(1),
        startColumn: i(1),
        endColumn: i(1),
        granularity: e('line', 'column'),
      },
      ['startColumn', 'endColumn'],
    );
    defs.SupportEntry = o(
      {
        id: r('SupportEntryId'),
        run: r('AnalysisRun'),
        basis: r('SupportBasis'),
        contextId: r('ContextId'),
        evidenceCount: i(),
      },
      ['contextId'],
    );
    defs.AssertionEntry = u(
      o({
        id: r('AssertionId'),
        supportCount: i(1),
        kind: c('fact'),
        subjectId: r('RecordId'),
        predicateIri: { type: 'string', pattern: '^[A-Za-z][A-Za-z0-9+.-]*:' },
        object: r('FactObject'),
      }),
      o({
        id: r('AssertionId'),
        supportCount: i(1),
        kind: c('association'),
        association: r('Association'),
      }),
    );
    defs.InspectorDetail = u(
      o({
        kind: c('invocation'),
        writtenReferenceId: r('RecordId'),
        writtenReferenceText: t(),
        resolution: e('unresolved', 'declared-only', 'implementation-established'),
        bindings: a(
          o({
            bindingId: r('RecordId'),
            callableId: r('RecordId'),
            level: e('declared', 'implementation'),
          }),
        ),
        effectAssessment: c('not-assessed-in-this-view'),
      }),
      o(
        {
          kind: c('contract'),
          inputs: a(r('RecordBrief')),
          outcomes: a(r('RecordBrief')),
          implementations: a(r('RecordBrief')),
          bodyId: r('RecordId'),
        },
        ['bodyId'],
      ),
      o({
        kind: c('summary'),
        basis: e('source-supported', 'inferred'),
        memberCount: i(),
        internalReachability: c('not-projected'),
      }),
      o({ kind: c('workflow'), objective: t(), entryStepIds: a(r('RecordId')) }),
      o(
        {
          kind: c('workflow-participation'),
          workflowId: r('RecordId'),
          participant: r('RecordBrief'),
          occurrenceEvidenceId: r('RecordId'),
          outcomeEvidenceId: r('RecordId'),
        },
        ['outcomeEvidenceId'],
      ),
      o({ kind: c('record') }),
      o(
        {
          kind: c('control-flow'),
          transitionId: r('RecordId'),
          source: r('RecordBrief'),
          target: r('RecordBrief'),
          ownerId: r('RecordId'),
          qualifier: r('FlowQualifier'),
          scopeRelation: r('ScopeRelation'),
          guardExpression: t(),
          selectedPort: r('Port'),
        },
        ['guardExpression', 'selectedPort'],
      ),
      o(
        {
          kind: c('relation'),
          family: r('RelationFamily'),
          derivation: e('direct', 'derived', 'aggregated'),
          contributions: a(r('RelationContribution'), 1024),
          progression: a(
            o(
              {
                transitionId: r('RecordId'),
                mechanism: e('local', 'invocation', 'request', 'handoff'),
                basis: e('source-supported', 'inferred'),
                witnessId: r('RecordId'),
                conditionEvidenceIds: a(r('RecordId')),
                handoff: o({
                  mediator: r('RecordBrief'),
                  claimSiteId: r('RecordId'),
                  dispatchSiteId: r('RecordId'),
                  correlationKeys: a(t()),
                  correlationEvidenceIds: a(r('RecordId')),
                  eligibilityEvidenceIds: a(r('RecordId')),
                }),
              },
              ['handoff'],
            ),
            1024,
          ),
        },
        ['progression'],
      ),
    );
    // Derive the projection kind vocabulary from the pinned node definitions, including aliases.
    const primary = p.PrimaryNode;
    if (primary === undefined) throw Error('Missing PrimaryNode schema');
    const kindNames = new Set<string>(['BoundaryReference']);
    this.#collectKinds(primary, kindNames);
    if (kindNames.size < 10) throw Error('Projection kind extraction incomplete');
    defs.Overview = o(
      {
        label: t(),
        primary: r('RecordBrief'),
        placement: o({
          nodeId: r('NodeId'),
          identity: e('primary', 'alias'),
          projectionKind: e(...[...kindNames].sort()),
        }),
        roles: a(r('RoleAnnotation')),
        navigation: a(r('NavigationAction'), 128),
        disclosures: a(r('Disclosure'), 128),
        sceneDisclosures: a(r('Disclosure'), 128),
        coverage: a(r('CoverageEntry')),
        gapRecords: a(o({ gapId: r('RecordId'), subjectId: r('RecordId'), reason: t() })),
        detail: r('InspectorDetail'),
        memberCount: i(),
        subjectCount: i(),
        assertionCount: i(),
      },
      ['primary', 'placement'],
    );
    defs.SourceResult = u(
      o({ location: r('EvidenceLocation'), status: c('verified'), excerpt: t(4096) }),
      o({
        location: r('EvidenceLocation'),
        status: e('unavailable', 'integrity-failure', 'too-large'),
      }),
    );
    const bind = {
      schemaVersion: c(this.#version),
      snapshotId: r('SnapshotId'),
      sceneId: r('SceneId'),
      selection: r('Selection'),
    };
    const response = {
      ...bind,
      scopeId: r('ScopeId'),
      context: r('ContextSelection'),
      sourceStatus: e('admitted', 'fixture'),
    };
    const req = (section: string, props: Record<string, Schema> = {}) =>
      o({ ...bind, section: c(section), ...props });
    const res = (section: string, props: Record<string, Schema>) =>
      o({ ...response, section: c(section), ...props });
    const sections = ['members', 'subjects', 'assertions'];
    defs.InspectorRequest = u(
      req('overview'),
      ...sections.map((n) => req(n, { page: r('PageRequest') })),
      req('supports', { assertionId: r('AssertionId'), page: r('PageRequest') }),
      req('evidence', { citation: r('Citation'), page: r('PageRequest') }),
      req('source', { citation: r('Citation'), evidenceId: r('RecordId') }),
    );
    defs.InspectorResponse = u(
      res('overview', { data: r('Overview') }),
      res('members', { page: this.#page(r('RecordBrief')) }),
      res('subjects', { page: this.#page(r('Subject')) }),
      res('assertions', { page: this.#page(r('AssertionEntry')) }),
      res('supports', { assertionId: r('AssertionId'), page: this.#page(r('SupportEntry')) }),
      res('evidence', { citation: r('Citation'), page: this.#page(r('EvidenceLocation')) }),
      res('source', { citation: r('Citation'), data: r('SourceResult') }),
    );
    const schema = (name: string) => {
      const selected: Record<string, Schema> = {};
      const visit = (key: string): void => {
        if (selected[key]) return;
        const d = defs[key];
        if (!d) throw Error(`Unresolved schema ${key}`);
        selected[key] = d;
        for (const [, reference] of JSON.stringify(d).matchAll(/"\$ref":"#\/\$defs\/([^"/]+)"/g)) {
          if (reference !== undefined) visit(reference);
        }
      };
      visit(name);
      return {
        $schema: 'https://json-schema.org/draft/2020-12/schema',
        $id: `urn:narys:inspector:${this.#version}:${name}`,
        $ref: `#/$defs/${name}`,
        $defs: selected,
      };
    };
    for (const [name, file] of [
      ['InspectorRequest', 'inspector-request.schema.json'],
      ['InspectorResponse', 'inspector-response.schema.json'],
    ] as const)
      writeFileSync(resolve(dir, 'schemas', file), JSON.stringify(schema(name), null, 2) + '\n');
    const inputs = [
      ['projectionSchema', projectionPath],
      ['sirSchema', sirPath],
      ['projectionTypes', resolve(dir, '../contract/generated/model.ts')],
      ['sirTypes', fileURLToPath(import.meta.resolve('@narys/semantic-model'))],
    ] as const;
    const pins = Object.fromEntries(
      inputs.map(([key, path]) => [
        key,
        createHash('sha256').update(readFileSync(path)).digest('hex'),
      ]),
    );
    writeFileSync(resolve(dir, 'schemas/pins.json'), JSON.stringify(pins, null, 2) + '\n');
  }

  static #ref(name: string): Schema {
    return { $ref: `#/$defs/${name}` };
  }
  static #enum(...values: string[]): Schema {
    return { enum: values };
  }
  static #literal(value: string): Schema {
    return { const: value };
  }
  static #text(maxLength?: number): Schema {
    return { type: 'string', ...(maxLength ? { maxLength } : {}) };
  }
  static #integer(minimum = 0, maximum = Number.MAX_SAFE_INTEGER): Schema {
    return { type: 'integer', minimum, maximum };
  }
  static #object(properties: Record<string, Schema>, optional: readonly string[] = []): Schema {
    return {
      type: 'object',
      properties,
      required: Object.keys(properties).filter((k) => !optional.includes(k)),
      additionalProperties: false,
    };
  }
  static #array(items: Schema, maxItems = 64): Schema {
    return { type: 'array', items, maxItems };
  }
  static #union(...oneOf: Schema[]): Schema {
    return { oneOf };
  }
  static #identifier(prefix: string): Schema {
    return { type: 'string', pattern: `^${prefix}:[a-f0-9]{64}$` };
  }
  static #page(items: Schema): Schema {
    return this.#object(
      {
        entries: this.#array(items),
        totalKnown: this.#integer(),
        offset: this.#integer(),
        limit: this.#integer(1, 64),
        nextOffset: this.#integer(1),
      },
      ['nextOffset'],
    );
  }
  static #clean(value: unknown): unknown {
    if (Array.isArray(value)) return value.map((v) => this.#clean(v));
    if (value && typeof value === 'object')
      return Object.fromEntries(
        Object.entries(value)
          .filter(([k]) => !k.startsWith('x-sir-') && k !== 'format')
          .map(([k, v]) => [k, this.#clean(v)]),
      );
    return value;
  }
  static #isObject(value: unknown): value is Schema {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }

  static #readDefinitions(path: string): Record<string, Schema> {
    const document: unknown = JSON.parse(readFileSync(path, 'utf8'));
    if (!this.#isObject(document) || !this.#isObject(document.$defs))
      throw Error(`Missing schema definitions in ${path}`);
    const defs: Record<string, Schema> = {};
    for (const [name, definition] of Object.entries(document.$defs)) {
      if (!this.#isObject(definition)) throw Error(`Invalid schema definition ${name} in ${path}`);
      defs[name] = definition;
    }
    return defs;
  }

  static #collectKinds(value: unknown, names: Set<string>): void {
    if (Array.isArray(value)) {
      for (const item of value) this.#collectKinds(item, names);
      return;
    }
    if (!this.#isObject(value)) return;
    const kind = this.#isObject(value.properties) ? value.properties.kind : undefined;
    if (this.#isObject(kind)) {
      if (typeof kind.const === 'string') names.add(kind.const);
      if (Array.isArray(kind.enum))
        for (const name of kind.enum) if (typeof name === 'string') names.add(name);
    }
    for (const child of Object.values(value)) this.#collectKinds(child, names);
  }
}
InspectorSchemaGenerator.run();
