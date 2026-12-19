'use strict';
const { assert, I } = require('../qualification/reference/baseline/env.cjs');
const { open } = require('../qualification/reference/reader.cjs');
const { decoder, resolve } = require('../qualification/reference/addresses.cjs');

// Read just the original grant and roots. Do not copy get(), grant or
// snapshotId into a different revision. The decoder only rewrites typed slots.
function inspect(archive, anchor, target, visit, audit = false) {
  const view = open(archive, anchor.grant.index, { pointOnly: !audit, maxMemo: 32768 });
  try {
    assert.deepEqual(view.grant, anchor.grant, 'different historical grant');
    assert.deepEqual(view.origin, anchor.basis.origin);
    assert.equal(view.run.startedAt, anchor.basis.startedAt);
    assert.equal(target.origin.repository, view.origin.repository);
    const same =
      target.origin.revision === view.origin.revision && target.startedAt === view.run.startedAt;
    if (!same) {
      assert(anchor.portable && !view.m.contexts, 'unportable input');
      assert.equal(view.m.analysisMode, 'repository-static');
      assert.equal(view.run.producer, 'typescript');
    }
    const { db, m, file, files, excerpt } = view;
    const origin = target.origin;
    const decode = decoder(origin, view.find, { maxMemo: 32768 });
    const source = decode.record(resolve(null, m.primary));
    assert.equal(source.kind, 'SourceRevision');
    assert.equal(source.repositoryIdentifier, origin.repository);
    assert.equal(source.revisionIdentifier, origin.revision);
    assert.equal(source.id, I.recordId(origin, source.identity));
    return visit(
      {
        db,
        m,
        origin,
        run: { ...view.run, startedAt: target.startedAt },
        file,
        files,
        excerpt,
        decode,
      },
      source,
    );
  } finally {
    view.db.close();
  }
}
module.exports = { inspect };
