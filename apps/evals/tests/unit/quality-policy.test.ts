import { expect, it } from 'vitest';
import { Metrics, qualityPolicy } from '../../src/feature/evaluation/domain/model';
import { QualityGate } from '../../src/feature/evaluation/domain/quality-policy';
import { EvaluationEnvironment } from '../../src/config/evaluation-environment';
import { Arguments } from '../../src/feature/evaluation/api/arguments';
import { Fingerprint } from '../../src/feature/evaluation/domain/fingerprint';

it('requires conclusive critical checks even with a high recall score', () => {
  const critical = {
    id: 'check',
    capability: 'example',
    expected: 'Valid',
    observed: 'Unavailable',
    critical: true,
    status: 'unassessed' as const,
  };
  const metrics = { recall: Metrics.ratio(9, 10) };
  expect(
    QualityGate.failures([critical], metrics, [
      qualityPolicy.parse({
        minimumMetrics: { recall: 0.8 },
      }),
    ]),
  ).toEqual(['Critical assertions did not pass: check.']);
  expect(
    QualityGate.failures([critical], metrics, [
      qualityPolicy.parse({
        maxCriticalViolations: 1,
        requireConclusive: ['check'],
        minimumMetrics: { missing: 0.2 },
      }),
    ]),
  ).toEqual([
    'Assertion check requires a conclusive result.',
    'Metric missing must reach 0.2. Observed unavailable.',
  ]);
});

it('applies explicit CLI limits after validated configuration and protects live intent', () => {
  expect(
    Arguments.read([
      'run',
      '--profile',
      'full',
      '--variant',
      'baseline',
      '--variant',
      'candidate',
      '--repetitions',
      '7',
      '--dry-run',
    ]),
  ).toMatchObject({
    live: false,
    dryRun: true,
    selection: { profile: 'full' },
    variants: ['baseline', 'candidate'],
    limits: { repetitions: 7 },
  });
  expect(EvaluationEnvironment.read({ OPENAI_API_KEY: 'test-credential' }).allowLive).toBe(false);
  expect(EvaluationEnvironment.read({ NARYS_EVAL_ALLOW_LIVE: '1' }).allowLive).toBe(true);
  expect(() => Arguments.read(['list', '--live'])).toThrow('unavailable');
  expect(() => Arguments.read(['run', '--tier', '9'])).toThrow();
  expect(() => Arguments.read(['run', '--repetitions', '2.5'])).toThrow();
  expect(Fingerprint.json({ z: 0.5, a: ['alpha', 'beta'] })).toBe(
    Fingerprint.json({ a: ['alpha', 'beta'], z: 0.5 }),
  );
  expect(Fingerprint.json({ a: ['alpha', 'beta'] })).not.toBe(
    Fingerprint.json({ a: ['beta', 'alpha'] }),
  );
});
