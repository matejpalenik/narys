import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import Ajv2020 from 'ajv/dist/2020.js';
import { ProjectionWire, ProjectionWireError } from '@narys/projection/wire';
import { ScopedProjectionWire } from '@narys/projection/scoped-wire';
import pins from '../../../../packages/projection/contract/scoped/generated/policy-pins.json';
import legacySceneSchema from '../../../../packages/projection/contract/generated/projection-scene.schema.json';
import legacyInspectorRequest from '../../../../packages/projection/inspector/schemas/inspector-request.schema.json';
import legacyInspectorResponse from '../../../../packages/projection/inspector/schemas/inspector-response.schema.json';
import publishedSchema from '../../../../packages/projection/contract/scoped/generated/projection.schema.json';

const legacyWire = new ProjectionWire();
const wire = new ScopedProjectionWire();
const legacy = legacyWire.scene(
  JSON.parse(
    readFileSync(
      new URL(
        import.meta.resolve('@narys/projection/fixtures/contract/service-capabilities.scene.json'),
      ),
      'utf8',
    ),
  ),
);
const request = {
  ...legacy.request,
  schemaVersion: pins.version,
  scope: {
    ...legacy.request.scope,
    policyVersion: pins.version,
    policyDigest: pins.policyDigest,
  },
};
const binding = {
  schemaVersion: pins.version,
  scopeId: legacy.scopeId,
  resultId: 'result:' + '1'.repeat(64),
  resultHandle: 'binding.signature',
  expiresAt: 1_800_000_000_000,
};

describe('versioned projection transport', () => {
  it('keeps new requests and exact results distinct from the original version', () => {
    expect(wire.request(request)).toEqual(request);
    expect(() => wire.request(legacy.request)).toThrow(ProjectionWireError);
    expect(() => legacyWire.projectionRequest(request)).toThrow(ProjectionWireError);
    const result = {
      ...binding,
      kind: 'exact',
      view: { ...legacy, request, schemaVersion: pins.version },
    };
    expect(wire.result(result)).toEqual(result);
    expect(() => wire.result({ ...result, view: legacy })).toThrow(ProjectionWireError);
  });

  it('retains the validated request and scene when the caller edits its input', () => {
    const input = {
      ...request,
      scope: { ...request.scope, anchor: { ...request.scope.anchor } },
    };
    const result = {
      ...binding,
      kind: 'exact',
      view: { ...legacy, request: input, schemaVersion: pins.version },
    };
    const decoded = wire.result(result);
    expect(decoded.kind).toBe('exact');
    if (decoded.kind !== 'exact') throw new Error('Expected the checked scene');
    input.scope.policyDigest = '0'.repeat(64);
    expect(decoded.view.request.scope.policyDigest).toBe(pins.policyDigest);
    expect(Object.isFrozen(decoded.view.request.scope.anchor)).toBe(true);
    expect(decoded.view.request.scope.anchor).not.toBe(input.scope.anchor);
    expect(Object.isFrozen(decoded.view)).toBe(true);
    expect(wire.scene(decoded.view)).toBe(decoded.view);
  });

  it('accepts the published primary variants and preserves rejection locations', () => {
    const ajv = new Ajv2020({ strict: true, ownProperties: true });
    ajv.addSchema([
      legacySceneSchema,
      legacyInspectorRequest,
      legacyInspectorResponse,
      publishedSchema,
    ]);
    const resultSchema = ajv.getSchema(publishedSchema.$id);
    const sceneSchema = ajv.getSchema(`${publishedSchema.$id}#/$defs/ExactScene`);
    if (resultSchema === undefined || sceneSchema === undefined || legacy.kind !== 'graph')
      throw new Error('Expected the published schemas and graph fixture');
    const primary = legacy.nodes.find((node) => node.identity === 'primary');
    if (primary === undefined) throw new Error('Expected a primary node in the graph fixture');
    const withoutRecordKind = { ...primary };
    expect(Reflect.deleteProperty(withoutRecordKind, 'recordKind')).toBe(true);
    const view = { ...legacy, request, schemaVersion: pins.version };
    const result = { ...binding, kind: 'exact', view };
    expect(resultSchema(result)).toBe(true);
    expect(wire.result(result)).toEqual(result);
    expect(wire.scene(view)).toEqual(view);
    for (const invalid of [
      withoutRecordKind,
      { ...primary, recordKind: 'UnregisteredRecord' },
      { ...primary, kind: 'BoundaryReference' },
      { ...primary, variant: 'unregistered-variant' },
    ]) {
      const corruptView = {
        ...view,
        nodes: [invalid, ...view.nodes.filter((node) => node !== primary)],
      };
      const corruptResult = { ...result, view: corruptView };
      expect(sceneSchema(corruptView)).toBe(false);
      expect(resultSchema(corruptResult)).toBe(false);
      expect(() => wire.scene(corruptView)).toThrow(
        expect.objectContaining({
          boundary: 'response',
          field: sceneSchema.errors?.[0]?.instancePath,
        }),
      );
      expect(() => wire.result(corruptResult)).toThrow(
        expect.objectContaining({
          boundary: 'response',
          field: resultSchema.errors?.[0]?.instancePath,
        }),
      );
    }
  });

  it('rejects a request for an unknown policy digest', () => {
    const missingPolicy = { ...request, scope: { ...request.scope, policyDigest: '0'.repeat(64) } };

    expect(() => wire.request(missingPolicy)).toThrow(ProjectionWireError);
  });

  it('keeps a reader-limited result free of exact totals and manifests', () => {
    const result = {
      ...binding,
      kind: 'limited',
      request,
      entries: [],
      extent: 'unmeasured',
      reason: 'reader-limit',
      continuation: 'progress.signature',
    };
    expect(wire.result(result)).toEqual(result);
    expect(() => wire.result({ ...result, totalKnown: 0 })).toThrow(ProjectionWireError);
    expect(() => wire.result({ ...result, scopeMembers: legacy.scopeMembers })).toThrow(
      ProjectionWireError,
    );
  });

  it('decodes an explicit context combination for the eligibility policy to assess', () => {
    const context = { kind: 'selected', ids: ['public-app', 'internal-app'] };
    expect(
      wire.request({ ...request, scope: { ...request.scope, context } }).scope.context,
    ).toEqual(context);
  });
});
