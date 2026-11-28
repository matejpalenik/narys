import { randomUUID } from 'node:crypto';
import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import type { StartingMap } from '../../../domain/observations';

/** One configured repository area and the current complete map revision. */
export const architectureWorkspace = sqliteTable('architecture_workspace', {
  id: text('id').primaryKey(),
  repositoryId: text('repository_id').notNull(),
  repositoryOwner: text('repository_owner').notNull(),
  repositoryName: text('repository_name').notNull(),
  repositoryUrl: text('repository_url').notNull(),
  selectedPath: text('selected_path').notNull(),
  initialRevision: text('initial_revision').notNull(),
  currentRevision: text('current_revision'),
  configuredBy: text('configured_by').notNull(),
  version: integer('version').notNull().default(1),
  createdAt: integer('created_at').notNull(),
});

/** Durable, retryable first-map analysis work with an expiring worker lease. */
export const analysisJob = sqliteTable(
  'analysis_job',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => architectureWorkspace.id, { onDelete: 'cascade' }),
    repositoryId: text('repository_id').notNull(),
    path: text('path').notNull(),
    revision: text('revision').notNull(),
    status: text('status', { enum: ['queued', 'running', 'retry', 'complete'] })
      .notNull()
      .default('queued'),
    attempts: integer('attempts').notNull().default(0),
    nextAttemptAt: integer('next_attempt_at').notNull(),
    leaseToken: text('lease_token'),
    leaseExpiresAt: integer('lease_expires_at'),
    lastFailure: text('last_failure'),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    uniqueIndex('analysis_job_workspace_unique').on(table.workspaceId),
    index('analysis_job_due_idx').on(table.status, table.nextAttemptAt, table.leaseExpiresAt),
  ],
);

/** A complete map and all evidence for one immutable repository revision. */
export const architecturePublication = sqliteTable(
  'architecture_publication',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => architectureWorkspace.id, { onDelete: 'cascade' }),
    revision: text('revision').notNull(),
    payload: text('payload', { mode: 'json' }).$type<StartingMap>().notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    uniqueIndex('architecture_publication_workspace_revision_unique').on(
      table.workspaceId,
      table.revision,
    ),
  ],
);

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
