import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { relationshipPreviewLimit, scopedProjectionVersion as version } from './model.ts';

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const read = (path) => readFileSync(new URL(path, import.meta.url));
const sceneBytes = read('../generated/projection-scene.schema.json');
const legacy = JSON.parse(sceneBytes);
const inspectorRequestBytes = read('../../inspector/schemas/inspector-request.schema.json');
const inspectorResponseBytes = read('../../inspector/schemas/inspector-response.schema.json');
const sources = {
  legacyScene: digest(sceneBytes),
  legacyInspectorRequest: digest(inspectorRequestBytes),
  legacyInspectorResponse: digest(inspectorResponseBytes),
  legacyPolicy: digest(read('../generated/policy-pins.json')),
  contextPolicy: digest(read('../../src/projection-context.ts')),
  navigationPolicy: digest(read('../../src/projection-navigation.ts')),
  placementPolicy: digest(read('../../src/projection-keys.ts')),
  readPolicy: digest(read('../../src/structural-projection-read.ts')),
  workflowPremises: digest(read('../../src/workflow-projection-premises.ts')),
  materializationPolicy: digest(read('../../src/sir-projection.ts')),
  inspectorPolicy: digest(read('../../src/sir-inspector.ts')),
  relationshipPolicy: digest(read('../../src/projection-relations.ts')),
  invocationPlacement: digest(read('../../src/invocation-placement.ts')),
  sqlRelationshipPolicy: digest(read('../../src/projection-sql-effects.ts')),
  backendWritePolicy: digest(read('../../src/projection-backend-writes.ts')),
  backendPathPolicy: digest(read('../../src/projection-backend-paths.ts')),
  authorizationPolicy: digest(read('../../src/projection-authorization.ts')),
  eventBindingPolicy: digest(read('../../src/projection-event-bindings.ts')),
  componentUsePolicy: digest(read('../../src/projection-component-uses.ts')),
  httpRelationshipPolicy: digest(read('../../src/projection-http-relations.ts')),
  httpReadPolicy: digest(read('../../src/structure-http-closure.ts')),
  httpWitnesses: digest(read('../../../semantic-model/src/domain/http-request-witnesses.ts')),
  scopedGenerator: digest(read('./generate.mjs')),
  scopedModel: digest(read('./model.ts')),
};
const policyDigest = digest(JSON.stringify([version, sources]));
const id = `urn:narys:projection:${version}:scoped`;
const prefix = '#/$defs/';
const ref = (name) => ({ $ref: prefix + name });
const legacyRef = (name) => ({ $ref: legacy.$id + prefix + name });
const literal = (value) => ({ const: value });
const fields = (properties, optional = []) => ({
  type: 'object',
  properties,
  required: Object.keys(properties).filter((key) => !optional.includes(key)),
  additionalProperties: false,
});

const overridden = new Set(['Scope', 'ProjectionRequest', 'GraphScene', 'MemberListScene']);
const inherit = (name) =>
  JSON.parse(
    JSON.stringify(legacy.$defs[name], (key, value) => {
      if (
        key !== '$ref' ||
        !value.startsWith(prefix) ||
        overridden.has(value.slice(prefix.length))
      ) {
        return value;
      }
      return legacy.$id + value;
    }),
  );

const handle = { type: 'string', pattern: '^[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+$', maxLength: 32_768 };
const scope = inherit('Scope');
scope.properties.policyVersion = literal(version);
scope.properties.policyDigest = literal(policyDigest);

const request = inherit('ProjectionRequest');
request.properties.schemaVersion = literal(version);
delete request.properties.cursor;
request.properties.continuation = handle;

const graph = inherit('GraphScene');
const members = inherit('MemberListScene');
graph.properties.schemaVersion = literal(version);
members.properties.schemaVersion = literal(version);
const destinations = {
  type: 'array',
  maxItems: 4096,
  items: fields(
    {
      selectionId: { type: 'string', minLength: 1, maxLength: 1024 },
      actionIndex: { type: 'integer', minimum: 0, maximum: 127 },
      route: scope.properties.route,
      eligibleContextIds: {
        type: 'array',
        minItems: 1,
        uniqueItems: true,
        items: legacyRef('ContextId'),
      },
    },
    ['eligibleContextIds'],
  ),
};
graph.properties.destinations = destinations;
members.properties.destinations = destinations;
graph.properties.relationshipExtents = {
  type: 'array',
  maxItems: 4096,
  items: fields({
    edgeId: legacyRef('EdgeId'),
    totalKnown: {
      type: 'integer',
      minimum: relationshipPreviewLimit + 1,
      maximum: Number.MAX_SAFE_INTEGER,
    },
  }),
};

const binding = {
  schemaVersion: literal(version),
  scopeId: legacyRef('ScopeId'),
  resultId: { type: 'string', pattern: '^result:[a-f0-9]{64}$' },
  resultHandle: handle,
  expiresAt: { type: 'integer', minimum: 1, maximum: Number.MAX_SAFE_INTEGER },
};
const result = {
  oneOf: [
    fields({ ...binding, kind: literal('exact'), view: ref('ExactScene'), continuation: handle }, [
      'continuation',
    ]),
    fields(
      {
        ...binding,
        kind: literal('limited'),
        request: ref('ProjectionRequest'),
        entries: { type: 'array', items: legacyRef('MemberEntry'), maxItems: 256 },
        extent: literal('unmeasured'),
        reason: literal('reader-limit'),
        continuation: handle,
      },
      ['continuation'],
    ),
  ],
};

const contributionId = { type: 'string', pattern: '^contribution:[a-f0-9]{64}$' };
const contributionBinding = {
  schemaVersion: literal(version),
  snapshotId: legacyRef('SnapshotId'),
  sceneId: legacyRef('SceneId'),
  selection: fields({ kind: literal('edge'), id: legacyRef('EdgeId') }),
  section: literal('contributions'),
};
const pageIndex = { type: 'integer', minimum: 0, maximum: Number.MAX_SAFE_INTEGER };
const contributionPageRequest = fields({
  ...contributionBinding,
  resultHandle: handle,
  page: { $ref: JSON.parse(inspectorRequestBytes).$id + prefix + 'PageRequest' },
});
const contributionPageResponse = fields({
  ...contributionBinding,
  resultId: binding.resultId,
  scopeId: legacyRef('ScopeId'),
  context: legacyRef('ContextSelection'),
  sourceStatus: { enum: ['admitted', 'fixture'] },
  page: fields(
    {
      entries: {
        type: 'array',
        maxItems: 64,
        items: fields({
          id: contributionId,
          contribution: legacyRef('RelationContribution'),
          sourceLabel: { type: 'string', minLength: 1, maxLength: 4096 },
          targetLabel: { type: 'string', minLength: 1, maxLength: 4096 },
        }),
      },
      totalKnown: pageIndex,
      offset: pageIndex,
      limit: { type: 'integer', minimum: 1, maximum: 64 },
      nextOffset: pageIndex,
    },
    ['nextOffset'],
  ),
});

const inspector = (bytes, type, field, bindingSchema, page) => {
  const document = JSON.parse(bytes);
  const qualifyRefs = (definition) =>
    JSON.parse(
      JSON.stringify(definition, (key, value) =>
        key === '$ref' && value.startsWith(prefix) ? document.$id + value : value,
      ),
    );
  const definition = qualifyRefs(document.$defs[type]);
  const overview = type === 'InspectorResponse' ? qualifyRefs(document.$defs.Overview) : undefined;
  return {
    oneOf: [
      ...definition.oneOf.map((part) => ({
        ...part,
        properties: {
          ...part.properties,
          schemaVersion: literal(version),
          [field]: bindingSchema,
          contributionId,
          ...(overview !== undefined && part.properties.section.const === 'overview'
            ? {
                data: {
                  ...overview,
                  properties: {
                    ...overview.properties,
                    unresolvedWrites: {
                      type: 'array',
                      maxItems: 128,
                      items: fields({
                        claimId: legacyRef('RecordId'),
                        writtenTarget: { type: 'string', minLength: 1 },
                      }),
                    },
                    authorization: {
                      type: 'array',
                      maxItems: 128,
                      items: fields({
                        gateId: legacyRef('RecordId'),
                        permission: { type: 'string', minLength: 1 },
                        outcome: { enum: ['allow', 'deny'] },
                        conditions: {
                          type: 'array',
                          maxItems: 128,
                          items: { type: 'string', minLength: 1 },
                        },
                      }),
                    },
                  },
                },
              }
            : {}),
        },
        required: [...part.required, field],
      })),
      page,
    ],
  };
};

const schema = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $id: id,
  ...ref('ProjectionResult'),
  $defs: {
    Scope: scope,
    ProjectionRequest: request,
    GraphScene: graph,
    MemberListScene: members,
    ExactScene: { oneOf: [ref('GraphScene'), ref('MemberListScene')] },
    ProjectionResult: result,
    InspectorRequest: inspector(
      inspectorRequestBytes,
      'InspectorRequest',
      'resultHandle',
      handle,
      contributionPageRequest,
    ),
    InspectorResponse: inspector(
      inspectorResponseBytes,
      'InspectorResponse',
      'resultId',
      binding.resultId,
      contributionPageResponse,
    ),
  },
};

const directory = new URL('./generated/', import.meta.url);
const checking = process.argv.includes('--check');
if (!checking) mkdirSync(directory, { recursive: true });
for (const [file, value] of [
  ['policy-pins.json', { version, policyDigest, sources }],
  ['projection.schema.json', schema],
]) {
  const bytes = JSON.stringify(value, null, 2) + '\n';
  const path = new URL(file, directory);
  if (checking) {
    if (readFileSync(path, 'utf8') !== bytes) throw new Error(`Regenerate the scoped ${file}.`);
  } else {
    writeFileSync(path, bytes);
  }
}
