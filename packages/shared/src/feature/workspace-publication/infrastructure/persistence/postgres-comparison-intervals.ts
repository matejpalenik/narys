import { sql, type SQL } from 'drizzle-orm';

/** Provides one interpretation of the verified source pair for scheduling, publication and reads. */
export class PostgresComparisonIntervals {
  private constructor() {}

  public static forWorkspace(workspaceId: string): SQL {
    return sql`
      SELECT id, workspace_id, "before" AS branch_before, "after" AS branch_after,
        integration->>'committedAt' AS committed_at,
        CASE WHEN integration#>>'{attribution,kind}' = 'pull-request'
          THEN 'pull-request-contribution' ELSE 'branch-landing' END AS purpose,
        CASE WHEN integration#>>'{attribution,kind}' = 'pull-request'
          THEN integration#>>'{comparisonRevisions,before}' ELSE "before" END AS baseline,
        CASE WHEN integration#>>'{attribution,kind}' = 'pull-request'
          THEN integration#>>'{comparisonRevisions,after}' ELSE "after" END AS target
      FROM merge_integration WHERE workspace_id = ${workspaceId} AND NOT superseded`;
  }

  /** Reads the branch ordering and the exact comparison that establishes each interval's coverage. */
  public static mapCoverage(workspaceId: string): SQL {
    return sql`
      SELECT i.branch_before AS "before", i.branch_after AS "after", EXISTS (
        SELECT 1 FROM sir_comparison c
        JOIN sir_completed_revision b ON b.workspace_id = i.workspace_id
          AND b.revision_identifier = i.baseline AND b.snapshot_id = c.baseline_snapshot_id
        JOIN sir_completed_revision t ON t.workspace_id = i.workspace_id
          AND t.revision_identifier = i.target AND t.snapshot_id = c.target_snapshot_id
        WHERE c.workspace_id = i.workspace_id AND c.integration_id = i.id
          AND t.outcome_json->>'eligibility' = 'eligible'
      ) AS checked
      FROM (${this.forWorkspace(workspaceId)}) i`;
  }
}
