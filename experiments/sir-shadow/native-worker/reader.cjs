'use strict';
const { isDeepStrictEqual: same } = require('node:util');
const { app, connect, shared } = require('../publication/common.cjs');
const { StructureReadError } = app('@narys/projection/structural-projection-read');
const { PostgresSirSealVerification: Seal } = shared('postgres-sir-seal-verification');
const { visitor } = require('./database.cjs');
const { decode, overlay } = require('./receipt.cjs');
const { failed, ready } = require('../independent/store.cjs');

// The active map and issued scenes are still controlled by the app. Resolution
// uses only the seal header and the workspace-restricted native publication.
// The production resolver would also fetch the primary SourceRevision rows.
async function delivery(key, space, workspace, resolveSeal = Seal.current.bind(Seal)) {
  const db = await visitor(workspace);
  const authority = connect('reader');
  async function load(snapshot, c) {
    c.charge('statements', 1);
    const saved = await db.query(
      'select * from native.delivery where workspace=$1 and space=$2 and snapshot=$3',
      [workspace, space, snapshot],
    );
    if (saved.rowCount !== 1) return;
    const [row] = saved.rows;
    c.charge('rows', 1);
    c.charge('bytes', row.body.length + row.signature.length);
    let p;
    try {
      p = decode(key, row, space, workspace, snapshot, c);
    } catch (cause) {
      // Keep budget errors distinct. A damaged persisted receipt is a
      // storage failure, even if its payload fails JSON decoding.
      if (cause instanceof StructureReadError) throw cause;
      throw new StructureReadError('storage-failure', { cause });
    }
    c.charge('statements', 1);
    const current = await resolveSeal(authority.db, workspace, snapshot);
    if (!current) return;
    c.charge('rows', 1);
    c.charge('bytes', Buffer.byteLength(JSON.stringify(current)));
    if (same(p.target.seal, current) && p.delta.readable) return p;
  }
  return {
    async resolve(snapshot, c) {
      const p = await load(snapshot, c);
      return p ? ready(p.target) : failed();
    },
    async read(target, c) {
      const p = await load(target.seal.snapshotId, c);
      if (p && same(p.target, target)) return overlay(p);
    },
    async close() {
      await db.end();
      await authority.close();
    },
  };
}
module.exports = { delivery };
