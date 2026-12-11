import { describe, expect, it } from 'vitest';
import { Arguments } from '../../src/feature/evaluation/api/arguments';
import { ExecutionPlan, profiles } from '../../src/feature/evaluation/domain/planning';
import { manifest } from '../support/extraction-input';

describe('execution planning', () => {
  it('uses the regression defaults and never selects a holdout implicitly', () => {
    expect(profiles.regression.limits.repetitions).toBe(3);
    const cases = [
      {
        id: 'public',
        classification: 'regression',
        profiles: ['regression'],
        tier: 3,
        capabilities: ['binding'],
      },
      {
        id: 'hidden',
        classification: 'holdout',
        profiles: ['regression'],
        tier: 3,
        capabilities: ['binding'],
      },
    ] as const;
    expect(
      ExecutionPlan.select(cases, { profile: 'regression', tier: 3 }).map(({ id }) => id),
    ).toEqual(['public']);
    expect(ExecutionPlan.select(cases, { profile: 'regression', id: 'hidden' })).toEqual([]);
    expect(
      ExecutionPlan.select(cases, { profile: 'regression', classification: 'holdout' }).map(
        ({ id }) => id,
      ),
    ).toEqual(['hidden']);
  });

  it('selects validation by classification or exact case ID', () => {
    const development = manifest('development-case', { profiles: ['smoke'] });
    const validation = manifest('validation-case', {
      classification: 'validation',
      profiles: ['smoke'],
    });
    const cases = [development, validation];
    const validationBatch = Arguments.read([
      'list',
      '--profile',
      'smoke',
      '--classification',
      'validation',
    ]).selection;

    expect(ExecutionPlan.select(cases, { profile: 'smoke' })).toEqual([development]);
    expect(ExecutionPlan.select(cases, validationBatch)).toEqual([validation]);
    expect(ExecutionPlan.select(cases, { profile: 'smoke', id: validation.id })).toEqual([
      validation,
    ]);
  });
});

it('reserves the entire execution and session budget before scheduling', () => {
  const cases = [{ id: 'fixture', requirements: { modes: ['discovery'] } }];
  const variants = [{ id: 'baseline', mode: 'discovery', sessionLimit: 1, modelCentsLimit: 3 }];
  expect(() =>
    ExecutionPlan.create(
      cases,
      variants,
      ExecutionPlan.limits('smoke', {
        repetitions: 3,
        maxExecutions: 2,
      }),
      true,
    ),
  ).toThrow('logical execution');
  expect(() =>
    ExecutionPlan.create(
      cases,
      variants,
      ExecutionPlan.limits('smoke', {
        repetitions: 3,
        maxSessions: 2,
      }),
      true,
    ),
  ).toThrow('managed session');
  expect(() =>
    ExecutionPlan.create(
      cases,
      variants,
      ExecutionPlan.limits('smoke', {
        repetitions: 3,
        maxModelCents: 8,
      }),
      true,
    ),
  ).toThrow('model spend');
  const limits = ExecutionPlan.limits('smoke', { repetitions: 3, maxModelCents: 9 });
  const result = ExecutionPlan.create(cases, variants, limits, true);
  expect(result.map(({ repetition }) => repetition)).toEqual([1, 2, 3]);
  expect(new Set(result.map(({ id }) => id)).size).toBe(3);
  expect(ExecutionPlan.create(cases, variants, limits, true)).toEqual(result);
  expect(() => ExecutionPlan.create([], variants, limits, true)).toThrow('No cases');
});
