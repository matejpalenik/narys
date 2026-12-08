import { describe, expect, it } from 'vitest';
import type { AssertionSupport, Context } from '@narys/semantic-model';
import { ProjectionContextPolicy } from '../../../../packages/projection/src/projection-context';

const contexts = [
  { id: 'public-app', kind: 'application-resolution', evidenceIds: [] },
  { id: 'internal-app', kind: 'application-resolution', evidenceIds: [] },
  { id: 'simulation', kind: 'scenario', evidenceIds: [] },
] as const satisfies readonly Context[];

const supports = [
  { runId: 'global', basis: 'deterministic', evidenceIds: [] },
  { runId: 'public', basis: 'deterministic', contextId: 'public-app', evidenceIds: [] },
  { runId: 'internal', basis: 'deterministic', contextId: 'internal-app', evidenceIds: [] },
] as const satisfies readonly AssertionSupport[];

describe('scoped projection context eligibility', () => {
  it('uses only global support in a contextless view with unrelated unsupported contexts', () => {
    const policy = ProjectionContextPolicy.resolve({ kind: 'contextless' }, contexts);
    expect(policy.allows({})).toBe(true);
    expect(policy.allows({ contextId: 'public-app' })).toBe(false);
    expect(policy.supports(supports)).toEqual([supports[0]]);
  });

  it('evaluates two alternative application contexts independently', () => {
    for (const [context, admittedSupport] of [
      [contexts[0], supports[1]],
      [contexts[1], supports[2]],
    ] as const) {
      const policy = ProjectionContextPolicy.resolve(
        { kind: 'selected', ids: [context.id] },
        contexts,
      );
      expect(policy.allows({})).toBe(true);
      expect(policy.allows({ contextId: context.id })).toBe(true);
      expect(policy.allows({ contextId: 'simulation' })).toBe(false);
      expect(policy.supports(supports)).toEqual([supports[0], admittedSupport]);
    }
  });

  it.each([
    { ids: ['absent'], reason: 'unknown-context' },
    { ids: ['simulation'], reason: 'unsupported-context' },
    { ids: ['public-app', 'internal-app'], reason: 'incompatible-contexts' },
  ])('refuses explicit selection $ids with $reason', ({ ids, reason }) => {
    expect(() => ProjectionContextPolicy.resolve({ kind: 'selected', ids }, contexts)).toThrow(
      expect.objectContaining({ name: 'ProjectionContextError', reason }),
    );
  });
});
