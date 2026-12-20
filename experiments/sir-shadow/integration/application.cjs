'use strict';
const {
  app,
  assert,
  dir,
  web,
  shared,
  SirDraftSchema,
  budget,
} = require('../publication/common.cjs');
const { WorkspaceAccess } = app('@narys/shared/architecture');
const { ProjectionWire } = app('@narys/projection/wire');
const { PostgresSirStore } = shared('postgres-sir-store');
const { BetterAuthWorkspaceAccessStore } = app(
  './src/feature/architecture/infrastructure/access/access-store-better-auth.ts',
);
const { PinnedInventoryFiles } = app(
  './src/feature/architecture/infrastructure/analysis/pinned-inventory-files.ts',
);
const { LocalExtractionArtifacts } = app(
  '@narys/shared/architecture/infrastructure/analysis/local-extraction-artifacts',
);
const { SirWorkspaceReads } = app(
  './src/feature/semantic-model/application/projection/sir-workspace-reads.ts',
);
const { SirReadEndpoint } = app('./src/feature/semantic-model/api/sir-read-endpoint.ts');
const { session, revoke, localProvider } = require('./access.cjs');
const { scoped } = require('./scoped.cjs');

async function application(settings, key, space, secret, arm, workspaceId = space, source, walk) {
  assert(['primary', 'shadow'].includes(arm));
  const restricted = process.env.NARYS_SHADOW_PAYLOAD_FREE === '1';
  if (restricted) assert(arm === 'shadow' && process.env.NARYS_SHADOW_NATIVE_WORKER === '1');
  const standalone = process.env.NARYS_SHADOW_INDEPENDENT_WRITER === '1';
  if (standalone) assert(restricted);
  const primary = standalone
    ? await require('../standalone-worker/reader.cjs').open()
    : restricted
      ? await require('../payload-free/authority.cjs').open()
      : await web();
  let last, db;
  const close = async () => {
    if (db && arm === 'shadow') await db.close();
    await primary.connection.close();
  };
  try {
    const row = (
      await primary.pool.query('select repository_id from architecture_workspace where id=$1', [
        workspaceId,
      ])
    ).rows[0];
    const repositoryId = row.repository_id;
    const viewer = await session(workspaceId, repositoryId);
    const { sessionId, grantId } = viewer;
    const database = primary.connection.db;
    const store = new BetterAuthWorkspaceAccessStore({
      database,
      headers: new Headers(),
      auth: {},
    });
    const provider = walk
      ? localProvider(store, viewer, walk)
      : { store, github: { verify: async () => 'unavailable' } };
    const auth = new WorkspaceAccess({ ...provider, now: Date.now, bootstrapGitHubIds: new Set() });
    const authorize = (signal) =>
      auth.authorize({ workspaceId, repositoryId, sessionId, signal, permission: 'read' });
    const first = await authorize(new AbortController().signal);
    assert.equal(first.kind, 'allow');
    db =
      arm === 'primary'
        ? primary.store
        : await scoped(primary.store, settings, key, space, workspaceId, (s) => {
            last = s;
          });
    const metadata = restricted ? primary : new PostgresSirStore(database, new SirDraftSchema());
    const inventory = new PinnedInventoryFiles(
      new LocalExtractionArtifacts(dir + '/artifacts'),
      secret,
    );
    const api = new SirWorkspaceReads(
      new ProjectionWire(),
      { initialStatus: metadata.initialStatus.bind(metadata) },
      secret,
      workspaceId === space
        ? undefined
        : ({ workspaceId, repositoryId }, commit, c) =>
            inventory.projectionInventory({ workspaceId, repositoryId, commit }, c),
      db,
    );
    async function grant(repo, c) {
      if (repo !== repositoryId) return;
      const result = await authorize(c.signal);
      if (result.kind === 'allow')
        return Math.min(result.grant.sessionExpiresAt, result.grant.repositoryVerifiedAt + 60000);
    }
    const permission = (control = budget({})) => ({
      control,
      now: Date.now,
      authorize: (o) => grant(o.repository, control),
    });
    const endpoint = new SirReadEndpoint({
      forRequest: async (headers) => ({
        workspaceId,
        repositoryId,
        targetSaved: true,
        canonicalReads: api,
        access: auth,
        session: {
          sessionId: headers.get('authorization') === 'Bearer ' + secret ? sessionId : null,
        },
        prepareScopedWorkspace: async () => ({
          authorize: grant,
          readEvidenceAt: source?.read ?? (async () => undefined),
        }),
      }),
    });
    return {
      api,
      db,
      endpoint,
      permission,
      access: first.grant,
      reset: () => {
        last = undefined;
      },
      stats: () => last,
      close,
      revoke: () => revoke(grantId),
    };
  } catch (e) {
    await close();
    throw e;
  }
}
module.exports = { application };
