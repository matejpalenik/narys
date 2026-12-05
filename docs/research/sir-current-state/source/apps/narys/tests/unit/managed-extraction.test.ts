import { describe, expect, it } from 'vitest';
import { AnalysisScopeStatus } from '../../src/feature/architecture/domain/repository-analysis';
import { initialMapStatus } from '../../src/feature/architecture/domain/extraction-publication';

describe('first-map publication', () => {
  it('waits for the complete inventory and an outcome from each planned scope', () => {
    expect(initialMapStatus(false, [AnalysisScopeStatus.Checked], 1)).toBe('pending');
    expect(
      initialMapStatus(true, [AnalysisScopeStatus.Checked, AnalysisScopeStatus.Running], 1),
    ).toBe('pending');
  });

  it('preserves verified findings when another scope failed', () => {
    expect(
      initialMapStatus(true, [AnalysisScopeStatus.Checked, AnalysisScopeStatus.Failed], 1),
    ).toBe('partial');
  });

  it('distinguishes a checked map from a run with no admitted findings', () => {
    expect(initialMapStatus(true, [AnalysisScopeStatus.Checked], 1)).toBe('available');
    expect(initialMapStatus(true, [AnalysisScopeStatus.Checked], 0)).toBe('unavailable');
  });
});
