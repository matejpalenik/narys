import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DeliveryEvidence } from '../../scripts/delivery/delivery-evidence';
import { DeliveryQualification } from '../../scripts/delivery/delivery-qualification';

const base = 'a'.repeat(40);
const candidate = 'b'.repeat(40);
const revision = Object.freeze({ candidate, testedBase: base, testedRevision: candidate });
const testCommand = Object.freeze(['pnpm', 'test']);
const criteriaCommand = Object.freeze(['pnpm', 'test:browser']);
const checks = [
  { id: 'unit', kind: 'command', required: true, argv: testCommand },
  { id: 'browser', kind: 'command', required: false, argv: criteriaCommand },
] as const;
const plan = Object.freeze({
  schemaVersion: 1,
  revision,
  checks,
  acceptance: [{ id: 'AC-01', checks: ['browser'] }],
  demonstration: { kind: 'not-applicable', reason: 'Execution evidence only' },
  independentReviewRequired: false,
});

class ReceiptFixture {
  public static async write(
    directory: string,
    id: 'unit' | 'browser',
    exitCode: number | null,
    binding = revision,
  ): Promise<void> {
    await DeliveryEvidence.write(join(directory, id + '.json'), {
      schemaVersion: 1,
      revision: binding,
      id,
      argv: id === 'unit' ? testCommand : criteriaCommand,
      exitCode,
      environment: DeliveryEvidence.environment(),
    });
  }
}

describe('delivery qualification', () => {
  let directory: string;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'narys-delivery-test-'));
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it('qualifies the mapped evidence for the expected revision', async () => {
    await ReceiptFixture.write(directory, 'unit', 0);
    await ReceiptFixture.write(directory, 'browser', 0);
    await expect(DeliveryQualification.assess(plan, directory)).resolves.toMatchObject({
      qualified: true,
      acceptance: [{ id: 'AC-01', result: 'Passed' }],
      demonstration: { result: 'Not applicable' },
    });
  });

  it.each([
    { exitCode: 1, outcome: 'Failed' },
    { exitCode: null, outcome: 'Not run' },
  ])('blocks a mandatory command reported as $outcome', async ({ exitCode, outcome }) => {
    await ReceiptFixture.write(directory, 'unit', exitCode);
    await ReceiptFixture.write(directory, 'browser', 0);
    const assessment = await DeliveryQualification.assess(plan, directory);
    expect(assessment.qualified).toBe(false);
    expect(assessment.checks).toContainEqual(
      expect.objectContaining({ id: 'unit', result: outcome }),
    );
  });

  it('blocks missing acceptance evidence even when mandatory commands passed', async () => {
    await ReceiptFixture.write(directory, 'unit', 0);
    const assessment = await DeliveryQualification.assess(plan, directory);
    expect(assessment.qualified).toBe(false);
    expect(assessment.acceptance).toMatchObject([{ id: 'AC-01', result: 'Not run' }]);
  });

  it('blocks missing recordings unless the trusted plan cites an authorized exception', async () => {
    await ReceiptFixture.write(directory, 'unit', 0);
    await ReceiptFixture.write(directory, 'browser', 0);
    await expect(
      DeliveryQualification.assess(
        {
          ...plan,
          demonstration: { kind: 'required', project: 'chromium', scenario: 'Open the map' },
        },
        directory,
      ),
    ).resolves.toMatchObject({ qualified: false, demonstration: { result: 'Not run' } });
    await expect(
      DeliveryQualification.assess(
        {
          ...plan,
          demonstration: {
            kind: 'exception',
            reason: 'Test fixture for an authorized exception',
            authorization: 'operator-test-record',
          },
        },
        directory,
      ),
    ).resolves.toMatchObject({
      qualified: true,
      demonstration: { result: 'Not applicable', evidence: ['operator-test-record'] },
    });
  });

  it('rejects a receipt for a different candidate, base or integration commit', async () => {
    const stale = 'c'.repeat(40);
    for (const field of ['candidate', 'testedBase', 'testedRevision'] as const) {
      await ReceiptFixture.write(directory, 'unit', 0);
      await ReceiptFixture.write(directory, 'browser', 0, { ...revision, [field]: stale });
      const assessment = await DeliveryQualification.assess(plan, directory);
      expect(assessment.qualified).toBe(false);
      expect(assessment.acceptance).toMatchObject([{ id: 'AC-01', result: 'Failed' }]);
      await rm(join(directory, 'unit.json'));
      await rm(join(directory, 'browser.json'));
    }
  });

  it('blocks an empty result and rejects a plan with no mandatory checks', async () => {
    await expect(DeliveryQualification.assess(plan, directory)).resolves.toMatchObject({
      qualified: false,
    });
    await expect(
      DeliveryQualification.assess({ ...plan, checks: [], acceptance: [] }, directory),
    ).rejects.toThrow('Specify at least one mandatory check');
  });

  it('leaves independent review pending even if the author records an approval', async () => {
    await ReceiptFixture.write(directory, 'unit', 0);
    await ReceiptFixture.write(directory, 'browser', 0);
    await DeliveryEvidence.write(join(directory, 'author-approval.json'), { approved: true });
    await expect(
      DeliveryQualification.assess({ ...plan, independentReviewRequired: true }, directory),
    ).resolves.toMatchObject({ qualified: false, projectEvidenceComplete: true });
  });

  it('uses the latest run for the checked revision and expected GitHub App', async () => {
    const existing = {
      name: 'Narys verification',
      head_sha: candidate,
      status: 'completed',
      conclusion: 'success',
      app: { id: 15368 },
      details_url: 'https://example.test/verification',
    };
    await DeliveryEvidence.write(join(directory, 'github-checks.json'), {
      check_runs: [
        { ...existing, id: 1 },
        { ...existing, id: 2, status: 'in_progress', conclusion: null },
        { ...existing, id: 3, app: { id: 1 } },
        { ...existing, id: 4, head_sha: base },
      ],
    });
    const check = {
      id: 'hosted',
      kind: 'github',
      name: 'Narys verification',
      appId: 15368,
      required: true,
    };
    await expect(
      DeliveryQualification.assess({ ...plan, checks: [check], acceptance: [] }, directory),
    ).resolves.toMatchObject({ qualified: false, checks: [{ id: 'hosted', result: 'Not run' }] });
  });
});
