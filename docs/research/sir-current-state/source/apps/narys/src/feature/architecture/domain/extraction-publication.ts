import { AnalysisScopeStatus } from './repository-analysis';

/** Determines what can be published after all initial scopes have reported an outcome. */
export function initialMapStatus(
  filesReady: boolean,
  scopes: readonly AnalysisScopeStatus[],
  findings: number,
): 'pending' | 'partial' | 'available' | 'unavailable' {
  if (
    !filesReady ||
    scopes.some(
      (status) => status === AnalysisScopeStatus.Queued || status === AnalysisScopeStatus.Running,
    )
  )
    return 'pending';
  if (findings === 0) return 'unavailable';
  return scopes.every((status) => status === AnalysisScopeStatus.Checked) ? 'available' : 'partial';
}
