import { randomUUID } from 'node:crypto';
import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import type { GitHubSignal, TrackedIntegration } from '../../../domain/integration';

/** One configured repository area and its initial pinned revision. */
export const architectureWorkspace = sqliteTable('architecture_workspace', {
  id: text('id').primaryKey(),
  repositoryId: text('repository_id').notNull(),
  repositoryOwner: text('repository_owner').notNull(),
  repositoryName: text('repository_name').notNull(),
  repositoryUrl: text('repository_url').notNull(),
  selectedPath: text('selected_path').notNull(),
  trackedBranch: text('tracked_branch'),
  initialRevision: text('initial_revision').notNull(),
  configuredBy: text('configured_by').notNull(),
  version: integer('version').notNull().default(1),
  createdAt: integer('created_at').notNull(),
});

/** Local workspace grants are checked on every protected request. */
export const workspaceGrant = sqliteTable(
  'workspace_grant',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => architectureWorkspace.id, { onDelete: 'cascade' }),
    userId: text('user_id').notNull(),
    role: text('role', { enum: ['viewer', 'maintainer'] }).notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    uniqueIndex('workspace_grant_workspace_user_unique').on(table.workspaceId, table.userId),
  ],
);

/** Successful upstream access checks are scoped to one session and repository. */
export const repositoryAccessVerification = sqliteTable(
  'repository_access_verification',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    sessionId: text('session_id').notNull(),
    repositoryId: text('repository_id').notNull(),
    verifiedAt: integer('verified_at').notNull(),
  },
  (table) => [
    uniqueIndex('repository_access_session_repository_unique').on(
      table.sessionId,
      table.repositoryId,
    ),
  ],
);

/** Accepted delivery and its scan wake-up. An unread sequence number is outstanding work. */
export const githubDelivery = sqliteTable(
  'github_delivery',
  {
    sequence: integer('sequence').primaryKey({ autoIncrement: true }),
    workspaceId: text('workspace_id').notNull(),
    deliveryId: text('delivery_id').notNull(),
    signal: text('signal', { mode: 'json' }).$type<GitHubSignal>().notNull(),
    recordedAt: integer('recorded_at').notNull(),
  },
  (table) => [
    uniqueIndex('github_delivery_id_unique').on(table.workspaceId, table.deliveryId),
    index('github_delivery_watermark_idx').on(table.workspaceId, table.sequence),
  ],
);

/** A leased scan advances the branch frontier and consumes only the captured delivery watermark. */
export const mergeScan = sqliteTable('merge_scan', {
  workspaceId: text('workspace_id')
    .primaryKey()
    .references(() => architectureWorkspace.id, { onDelete: 'cascade' }),
  frontier: text('frontier').notNull(),
  watermark: integer('watermark').notNull().default(0),
  attributionCursor: text('attribution_cursor'),
  nextScanAt: integer('next_scan_at').notNull(),
  leaseToken: text('lease_token'),
  leaseExpiresAt: integer('lease_expires_at'),
  failure: text('failure'),
});

/** A first-parent interval verified against the tracked branch. */
export const mergeIntegration = sqliteTable(
  'merge_integration',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => architectureWorkspace.id, { onDelete: 'cascade' }),
    before: text('before').notNull(),
    after: text('after').notNull(),
    integration: text('integration', { mode: 'json' })
      .$type<
        TrackedIntegration & {
          readonly replaces?: string;
        }
      >()
      .notNull(),
    discoveredAt: integer('discovered_at').notNull(),
    superseded: integer('superseded', { mode: 'boolean' }).notNull().default(false),
  },
  (table) => [
    uniqueIndex('merge_integration_revision_pair_unique').on(
      table.workspaceId,
      table.before,
      table.after,
    ),
    index('merge_integration_discovery_idx').on(
      table.workspaceId,
      table.superseded,
      table.discoveredAt,
    ),
  ],
);
