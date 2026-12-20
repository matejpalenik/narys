'use strict';
const { app, assert } = require('../qualification/reference/baseline/env.cjs');
const { SirWorkspaceReads } = app(
  './src/feature/semantic-model/application/projection/sir-workspace-reads.ts',
);
const { SirReadEndpoint } = app('./src/feature/semantic-model/api/sir-read-endpoint.ts');
const { ProjectionWire } = app('@narys/projection/wire');
const { budget } = require('../qualification/reference/requests.cjs');
const { store } = require('./store.cjs');

async function application(settings, publicKey, space, secret) {
  let last;
  const db = await store(settings, publicKey, (s) => {
    last = s;
  });
  try {
    const active = await db.activeSnapshotId(space);
    assert.equal(active.kind, 'ready');
    const target = await db.resolve(space, active.value);
    assert.equal(target.kind, 'ready');
    const repositoryId = target.value.origins[0].repositoryIdentifier;
    const access = {
      workspaceId: space,
      repositoryId,
      userId: settings.user,
      sessionId: settings.user,
      role: 'viewer',
      bootstrapMaintainer: false,
      repositoryVerifiedAt: Date.now(),
      sessionExpiresAt: Date.now() + 3600000,
    };
    const deny = new Proxy(
      {},
      {
        get() {
          throw Error('legacy read forbidden');
        },
      },
    );
    const api = new SirWorkspaceReads(new ProjectionWire(), deny, secret, undefined, db);
    const grant = async (repository, c) =>
      repository === repositoryId && (await db.allowed(space, c)) ? Date.now() + 60000 : undefined;
    const permission = (control = budget({})) => ({
      control,
      now: Date.now,
      authorize: (o) => grant(o.repository, control),
    });
    // The isolated HTTP host has a private capability per session. The
    // endpoint still repeats the actual current-origin and database checks.
    const endpoint = new SirReadEndpoint({
      forRequest: async (headers) => ({
        workspaceId: space,
        repositoryId,
        targetSaved: true,
        session: { sessionId: access.sessionId },
        canonicalReads: api,
        access: {
          authorize: async (q) =>
            headers.get('authorization') === 'Bearer ' + secret &&
            q.workspaceId === space &&
            q.sessionId === access.sessionId &&
            q.permission === 'read' &&
            (await grant(q.repositoryId))
              ? { kind: 'allow', grant: access }
              : { kind: 'deny' },
        },
        prepareScopedWorkspace: async () => ({
          authorize: grant,
          readEvidenceAt: async () => undefined,
        }),
      }),
    });
    return {
      db,
      api,
      active: active.value,
      access,
      permission,
      endpoint,
      reset: () => {
        last = undefined;
        if (process.env.NARYS_SHADOW_NETWORK === '1') db.measure();
      },
      stats: () => last,
      close: () => db.close(),
    };
  } catch (e) {
    await db.close();
    throw e;
  }
}
module.exports = { application };
