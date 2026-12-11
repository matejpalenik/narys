import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ProjectionWire, ProjectionWireError } from '@narys/projection/wire';
import { ScopedProjectionWire } from '@narys/projection/scoped-wire';
import pins from '../../../../packages/projection/contract/scoped/generated/policy-pins.json';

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
