import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { relationshipPreviewLimit, scopedProjectionVersion as version } from './model.ts';

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const read = (path) => readFileSync(new URL(path, import.meta.url));
const sceneBytes = read('../generated/projection-scene.schema.json');
const legacy = JSON.parse(sceneBytes);
const inspectorRequestBytes = read('../../inspector/schemas/inspector-request.schema.json');
const inspectorResponseBytes = read('../../inspector/schemas/inspector-response.schema.json');
// Draft.3 already issued requests with this manifest. Its source hashes describe the
// original implementation and belong to that historical policy identity.
const policy = JSON.parse(read('./generated/policy-pins.json'));
const policyDigest = policy.policyDigest;
const legacyPolicyBytes = read('../generated/policy-pins.json');
const legacyPolicy = JSON.parse(legacyPolicyBytes);
const contractInputs = {
  legacyScene: digest(sceneBytes),
  legacyInspectorRequest: digest(inspectorRequestBytes),
  legacyInspectorResponse: digest(inspectorResponseBytes),
  legacyPolicy: digest(legacyPolicyBytes),
};
const declaredRules = {
  mapping: digest(read('../../mapping-registry.json')),
  navigation: digest(read('../../navigation/README.md')),
  relationships: digest(read('../../relationships/edge-policy.json')),
};
if (
  policy.version !== version ||
  digest(JSON.stringify([version, policy.sources])) !== policyDigest ||
  Object.entries(contractInputs).some(([name, hash]) => policy.sources[name] !== hash) ||
  Object.entries(declaredRules).some(([name, hash]) => legacyPolicy.pins[name] !== hash)
) {
  throw new Error('The published scoped policy inputs changed. Review a new policy identity.');
}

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

const schemaBytes = JSON.stringify(schema, null, 2) + '\n';
// Preserve the published schema, including the accepted digest on persisted requests.
const draft3SchemaSha256 = 'd8d8aa8e6c936c4320cb0a80a638d6f972dda81763dfb3ed455a9826b77ac796';
const publishedSchema = new URL('./generated/projection.schema.json', import.meta.url);
if (
  digest(schemaBytes) !== draft3SchemaSha256 ||
  digest(readFileSync(publishedSchema)) !== draft3SchemaSha256
) {
  throw new Error('The published draft.3 wire schema changed. Review a new policy identity.');
}

const workspace = fileURLToPath(new URL('../../../../', import.meta.url));
const implementationFiles = [
  'packages/projection/contract/scoped/generate.mjs',
  'packages/projection/contract/scoped/model.ts',
  'packages/projection/contract/scoped/wire.ts',
  'packages/projection/contract/src/projection-wire-error.ts',
  'packages/projection/contract/src/wire-document.ts',
  'packages/projection/contract/workspace-inspection-provenance.ts',
  'packages/projection/contract/overview-model.ts',
  'packages/semantic-model/contract/source-binding-policy.ts',
  'packages/semantic-model/executable/generated/vocabulary.ts',
];
for (const directory of ['packages/projection/src', 'packages/semantic-model/src']) {
  for (const entry of readdirSync(join(workspace, directory), {
    recursive: true,
    withFileTypes: true,
  })) {
    if (entry.isFile() && entry.name.endsWith('.ts')) {
      const file = relative(workspace, join(entry.parentPath, entry.name));
      implementationFiles.push(file.split(sep).join('/'));
    }
  }
}

const sources = Object.fromEntries(
  implementationFiles.sort().map((file) => [file, digest(readFileSync(join(workspace, file)))]),
);
const implementationDigest = digest(JSON.stringify([version, policyDigest, sources]));
const implementation =
  JSON.stringify({ version, policyDigest, implementationDigest, sources }, null, 2) + '\n';
const provenancePath = new URL('./generated/implementation-provenance.json', import.meta.url);
if (process.argv.includes('--check')) {
  if (readFileSync(provenancePath, 'utf8') !== implementation) {
    throw new Error('Regenerate the scoped implementation provenance.');
  }
} else {
  writeFileSync(provenancePath, implementation);
}
