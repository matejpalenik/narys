'use strict';
const { randomUUID, randomBytes } = require('node:crypto');
const { app, connect, assert, dir, fs } = require('../publication/common.cjs');

// The only identity provider substitute. Issue isolated test sessions and
// current repository checks through the fixture writer before app startup.
// No access tokens are supplied. Database authorization runs on every request.
async function session(workspace, repository) {
  const writer = connect('writer');
  const sessionId = randomUUID(),
    userId = randomUUID(),
    grantId = randomUUID();
  const pool = writer.db.$client;
  try {
    const saved = await pool.query(
      'select 1 from architecture_workspace where id=$1 and repository_id=$2',
      [workspace, repository],
    );
    assert.equal(saved.rowCount, 1);
    await pool.query(`insert into "user"(id,name,email) values ($1,'Test viewer',$2)`, [
      userId,
      userId + '@example.invalid',
    ]);
    await pool.query(
      `insert into "session"(id,user_id,token,expires_at,updated_at) values ($1,$2,$3,now()+interval '1 hour',now())`,
      [sessionId, userId, randomBytes(32).toString('hex')],
    );
    await pool.query(
      `insert into workspace_grant(id,workspace_id,user_id,role,created_at) values($1,$2,$3,'viewer',$4)`,
      [grantId, workspace, userId, Date.now()],
    );
    await pool.query(
      'insert into repository_access_verification(id,session_id,repository_id,verified_at) values($1,$2,$3,$4)',
      [randomUUID(), sessionId, repository, Date.now()],
    );
    return { sessionId, grantId, userId };
  } finally {
    await writer.close();
  }
}
async function revoke(id) {
  const writer = connect('writer');
  try {
    assert.equal(
      (await writer.db.$client.query('delete from workspace_grant where id=$1', [id])).rowCount,
      1,
    );
  } finally {
    await writer.close();
  }
}
// A local identity provider for long private caller walks. The application's
// WorkspaceAccess still enforces the real verification TTL and rechecks the
// session and role. Its read connection never receives write privileges.
function localProvider(store, viewer, walk) {
  const { execFileSync } = require('node:child_process');
  const { BetterAuthWorkspaceAccessStore } = app(
    './src/feature/architecture/infrastructure/access/access-store-better-auth.ts',
  );
  const { repo, repository } = JSON.parse(
    fs.readFileSync(dir + '/worker/' + walk.id + '/target.json', 'utf8'),
  );
  const challenge = randomBytes(32).toString('hex');
  const { userId, sessionId } = viewer;
  const scoped = {
    activeSession: store.activeSession.bind(store),
    localRole: store.localRole.bind(store),
    workspaceExists: store.workspaceExists.bind(store),
    githubAccountId: store.githubAccountId.bind(store),
    lastVerifiedAt: store.lastVerifiedAt.bind(store),
    async accessToken(user) {
      return user === userId ? challenge : undefined;
    },
    async rememberVerification(receipt) {
      assert.equal(receipt.sessionId, sessionId);
      assert.equal(receipt.repositoryId, repository);
      const owner = connect('writer');
      try {
        const fixture = new BetterAuthWorkspaceAccessStore({
          database: owner.db,
          headers: new Headers(),
          auth: {},
        });
        await fixture.rememberVerification(receipt);
        walk.renewals++;
      } finally {
        await owner.close();
      }
    },
  };
  return {
    store: scoped,
    github: {
      async verify(input) {
        input.signal.throwIfAborted();
        if (
          input.repositoryId !== repository ||
          input.userId !== userId ||
          input.accessToken !== challenge
        )
          return 'denied';
        if (walk.unavailable) return 'unavailable';
        assert.match(walk.revision, /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/);
        const actual = execFileSync(
          'git',
          [
            '--no-replace-objects',
            '--no-lazy-fetch',
            '-C',
            repo,
            'rev-parse',
            '--verify',
            walk.revision + '^{commit}',
          ],
          { encoding: 'utf8' },
        ).trim();
        return actual === walk.revision ? 'allowed' : 'denied';
      },
    },
  };
}

async function expire({ sessionId, repositoryId }) {
  const owner = connect('writer');
  try {
    const changed = await owner.db.$client.query(
      'update repository_access_verification set verified_at=0 where session_id=$1 and repository_id=$2',
      [sessionId, repositoryId],
    );
    assert.equal(changed.rowCount, 1);
  } finally {
    await owner.close();
  }
}
module.exports = { session, revoke, localProvider, expire };
