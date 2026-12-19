'use strict';
const { app, assert, workspace, budget, time } = require('./common.cjs');
const { isDeepStrictEqual } = require('node:util');
const { randomBytes } = require('node:crypto');
const { SirWorkspaceReads } = app(
  './src/feature/semantic-model/application/projection/sir-workspace-reads.ts',
);
const { ProjectionWire } = app('@narys/projection/wire');
const { ControlStructure, DirectCallers, BranchNavigation, WorkflowAccess } = app(
  '@narys/projection/engine',
);
const { wire, request } = require('../qualification/reference/requests.cjs');
const { scoped } = require('./lookup.cjs');

const operations = {
  summary: ControlStructure,
  callers: DirectCallers,
  branch: BranchNavigation,
  workflow: WorkflowAccess,
};
const ready = (value) => ({ kind: 'ready', value });
const unavailable = () => ({ kind: 'failed', reason: 'unavailable' });

// Use the same application service and real PostgreSQL resolution in both arms.
// On comparison the scoped facts are compact. Never issue or register a second
// scene. Check the exact registration made by the authoritative application.
function mirror(store, db, seal, reader, retained, counters) {
  return {
    resolve: store.resolve.bind(store),
    activeSnapshotId: store.activeSnapshotId.bind(store),
    issuedRequest: store.issuedRequest.bind(store),
    async rememberIssued(target, scene, control) {
      assert.deepEqual(target.seal, seal);
      const entry = await store.issuedRequest(workspace, seal.snapshotId, scene.sceneId, control);
      if (entry.kind !== 'ready' || !isDeepStrictEqual(entry.value, scene.request))
        return unavailable();
      counters.registrations++;
      return ready(undefined);
    },
    async retainedExcerpt(target, location, control) {
      assert.deepEqual(target.seal, seal);
      return scoped(db, seal, control, () => {
        const value = retained(seal.snapshotId, location.id);
        if (value) {
          assert.equal(value.span.id, location.id);
          assert.equal(value.span.revisionId, location.revisionId);
          counters.retained++;
        }
        return ready(value);
      });
    },
    read(target, control, invoke) {
      assert.deepEqual(target.seal, seal);
      return store.read(target, control, () => invoke(reader));
    },
  };
}

function application({ store, connection, seal, origin }) {
  const { snapshotId } = seal;
  const access = {
    workspaceId: workspace,
    repositoryId: origin.repository,
    userId: 'viewer',
    sessionId: 'local',
    role: 'viewer',
    bootstrapMaintainer: false,
    repositoryVerifiedAt: 0,
    sessionExpiresAt: Number.MAX_SAFE_INTEGER,
  };
  const secret = randomBytes(32).toString('hex');
  const recompile = process.env.WIRE_CONTROL === 'recompile';
  assert(!recompile || process.env.PROFILE === 'check');
  const canonical = new SirWorkspaceReads(new ProjectionWire(), {}, secret, undefined, store);
  const observerWire = recompile ? undefined : new ProjectionWire();
  const service = (structure) =>
    new SirWorkspaceReads(observerWire ?? new ProjectionWire(), {}, secret, undefined, structure);
  function permission(control, opts = {}) {
    let checks = 0;
    // Deterministic issuance for equality of opaque handles. The read deadline
    // and all timing measurements use the actual clock.
    const now = opts.issued ?? Date.now();
    return {
      control,
      now: () => now,
      authorize: async (value) => {
        checks++;
        if (!isDeepStrictEqual(value, opts.origin ?? origin) || opts.deny === checks)
          return undefined;
        return opts.expired ? now : now + 60000;
      },
    };
  }
  async function invoke(structure, api, q, control, opts = {}) {
    const scopedAccess = permission(control, opts);
    const grant = opts.grant ?? access;
    switch (q.kind) {
      case 'page': {
        const page = await api.overview(
          grant,
          { snapshotId: q.snapshotId, scope: q.scope, ...(q.cursor && { cursor: q.cursor }) },
          scopedAccess,
        );
        return page === undefined ? unavailable() : ready(page);
      }
      case 'body': {
        const view = await api.projectScoped(
          grant,
          request(q.snapshotId, q.targetId, true),
          wire,
          scopedAccess,
        );
        return view === undefined ? unavailable() : ready(view);
      }
      case 'source':
      case 'inspect': {
        // A disabled external fetch makes a missing retained excerpt observable.
        const value = await api.inspectScoped(
          grant,
          q.input,
          wire,
          async () => undefined,
          scopedAccess,
        );
        return value === undefined ? unavailable() : ready(value);
      }
      default: {
        // Lower-level methods have no public session of their own. Keep the
        // application's exact-snapshot authorization around the engine call.
        if (!(await api.authorizeExactSnapshot(grant, q.snapshotId, scopedAccess)))
          return unavailable();
        const target = await structure.resolve(grant.workspaceId, q.snapshotId, control);
        if (target.kind !== 'ready') return target;
        const answer = await structure.read(target.value, control, async (facts) => {
          if (q.kind === 'record') return ready(await facts.records(q.ids));
          if (q.kind === 'association')
            return ready(
              await facts.provenance({ subjectIds: [], associationIds: q.associationIds }),
            );
          return operations[q.kind].read(
            facts,
            { snapshotId: q.snapshotId, targetId: q.targetId, context: { kind: 'contextless' } },
            control,
          );
        });
        if (!(await api.authorizeExactSnapshot(grant, q.snapshotId, scopedAccess)))
          return unavailable();
        return answer;
      }
    }
  }
  const counters = { registrations: 0, retained: 0 };
  return {
    access,
    counters,
    primary: (q, control, opts) => invoke(store, canonical, q, control, opts),
    observe(q, options) {
      return async (reader, control, retained) => {
        const structure = mirror(store, connection.db, seal, reader, retained, counters);
        return invoke(structure, service(structure), q, control, options);
      };
    },
  };
}

// No fallback can count as a match. Keep the application response on every
// path and account for both independent arm budgets and their aggregate.
async function paired(api, replica, q, opts = {}) {
  const b = budget({});
  const settings = { issued: Date.now(), ...opts };
  const start = time();
  let primaryMs, authority;
  const { result, status, stats } = await replica.compare(
    replica.identity,
    async () => {
      authority = await api.primary(q, b, settings);
      primaryMs = time() - start;
      return authority;
    },
    api.observe(q, settings),
    { query: q },
  );
  const totalMs = time() - start;
  assert.equal(result, authority);
  const used = b.metrics();
  const combined = {};
  for (const k of ['statements', 'rows', 'items', 'bytes'])
    combined[k] = used[k] + (stats?.charges[k] ?? 0);
  return { result, status, primaryMs, totalMs, combined, stats };
}

module.exports = { application, paired };
