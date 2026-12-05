import { sql, type SQL } from 'drizzle-orm';

/** Provides one interpretation of the verified source pair for scheduling, publication and reads. */
export class SqliteComparisonIntervals {
  private constructor() {}

  static forWorkspace(workspaceId: string): SQL {
    return sql`
      SELECT id, workspace_id, json_extract(integration, '$.committedAt') AS committed_at,
        CASE WHEN json_extract(integration, '$.attribution.kind') = 'pull-request'
          THEN json_extract(integration, '$.comparisonRevisions.before') ELSE "before" END AS baseline,
        CASE WHEN json_extract(integration, '$.attribution.kind') = 'pull-request'
          THEN json_extract(integration, '$.comparisonRevisions.after') ELSE "after" END AS target
      FROM merge_integration WHERE workspace_id = ${workspaceId} AND superseded = 0`;
  }
}
