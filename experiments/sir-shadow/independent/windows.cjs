'use strict';
// Independent full control for the private module windows. Only the
// projection result digests and the digests of public records leave here.
const { I, app, assert, hash } = require('../qualification/reference/baseline/env.cjs');
const { oracle } = require('../replica/oracle.cjs');
const { budget, paging } = require('../qualification/reference/requests.cjs');
const { ArchitectureOverview } = app('@narys/projection/engine');
const { digest } = require('../references/tickets.cjs');
const limit = 12;
async function control(snapshot, repository, source) {
  const modules = snapshot.records
    .filter((r) => r.kind === 'SourceModule')
    .map((r) => {
      const normalized = I.recordId({ repository, revision: 'private/lookup/2' }, r.identity);
      return { key: hash(JSON.stringify(['reference-directory/2', 0, normalized])), r };
    })
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  assert.equal(new Set(modules.map((m) => m.key)).size, modules.length);
  const read = oracle({ serialize: () => snapshot }, source);
  const pages = [];
  for (let offset = 0; offset < modules.length; offset += limit) {
    const ids = modules.slice(offset, offset + limit).map((m) => m.r.id);
    const c = budget({});
    const answer = await read(c, (reader) => {
      const scoped = new Proxy(reader, {
        get(target, name) {
          if (name === 'orderedRecords')
            return ({ kinds }) => {
              assert.deepEqual(kinds, ['SourceModule']);
              return [...ids].sort();
            };
          const value = target[name];
          return typeof value === 'function' ? value.bind(target) : value;
        },
      });
      return ArchitectureOverview.read(
        scoped,
        {
          snapshotId: snapshot.snapshotId,
          context: { kind: 'contextless' },
          scope: { kind: 'modules' },
          limit,
        },
        c,
        paging,
      );
    });
    assert.equal(answer.kind, 'ready', answer.reason);
    assert.deepEqual(
      answer.value.entries.map((e) => e.recordId),
      [...ids].sort(),
    );
    pages.push({ order: digest(ids), response: digest(answer) });
  }
  const ends = [...new Set([modules[0], modules.at(-1)].filter(Boolean))];
  return {
    population: snapshot.records.length + snapshot.associations.length,
    count: modules.length,
    stableOrder: digest(modules.map(({ key }) => key)),
    limit,
    pages,
    ends: ends.map(({ r }) => digest(r)),
  };
}
module.exports = { control };
