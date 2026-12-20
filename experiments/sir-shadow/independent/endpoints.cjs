'use strict';
const fs = require('node:fs'),
  path = require('node:path');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { key } = require('./publication.cjs');
const { config } = require('./database.cjs');
const { application } = require('./application.cjs');
const { digest } = require('./journey.cjs');
const { request, wire, budget } = require('../qualification/reference/requests.cjs');
async function exercise(lab, id, count) {
  const space = 'w' + id,
    secret = randomBytes(32).toString('hex');
  const a = await application(config(lab, space), key(lab), space, secret);
  const control = fs
    .readFileSync(path.join(lab, 'oracle-' + id + '.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map(JSON.parse);
  const send = async (method, route, body) => {
    const u = 'http://127.0.0.1/api/workspaces/' + space + '/' + route;
    const headers = { authorization: 'Bearer ' + secret, 'content-type': 'application/json' };
    const v = await a.endpoint[method](
      new Request(u, { headers, ...(body && { method: 'POST', body: JSON.stringify(body) }) }),
      space,
    );
    assert.equal(v.headers.get('cache-control'), 'private, no-store');
    assert.equal(v.status, 200, method + ' status ' + v.status);
    return v.json();
  };
  try {
    for (const { n, plan, entries } of control.slice(0, count)) {
      const { snapshotId, revision } = plan;
      const check = (label, data) =>
        assert.equal(digest(data), entries.find((x) => x.label === label).hash, label);
      const page = await send(
        'overview',
        'overview?' + new URLSearchParams({ scope: 'modules', snapshotId }),
      );
      assert.equal(page.revision, revision);
      check('modules', { ...page, nextCursor: !!page.nextCursor });
      const result = wire.result(
        await send('project', 'projection', request(snapshotId, plan.body, true)),
      );
      assert.equal(result.kind, 'exact');
      check('body', { kind: result.kind, view: result.view });
      const node = result.view.nodes.find((x) => x.identity === 'primary');
      const c = budget({}),
        target = await a.db.resolve(space, snapshotId, c);
      const record = await a.db.read(
        target.value,
        c,
        async (r) => (await r.records([node.primaryId]))[0],
      );
      const selection = {
        schemaVersion: result.schemaVersion,
        snapshotId,
        sceneId: result.view.sceneId,
        resultHandle: result.resultHandle,
        selection: { kind: 'node', id: node.id },
      };
      let status;
      for (const section of ['overview', 'source']) {
        const payload = wire.inspectorRequest({
          ...selection,
          section,
          ...(section === 'source' && {
            citation: { kind: 'record', recordId: node.primaryId },
            evidenceId: record.evidenceIds[0],
          }),
        });
        const res = wire.inspectionResponse(await send('inspect', 'inspector', payload));
        const { resultId, ...content } = res;
        assert.equal(resultId, result.resultId);
        check('node-' + section, content);
        if (section === 'source') {
          assert.equal(res.data.location.revisionIdentifier, revision);
          status = res.data.status;
        }
      }
      console.log(JSON.stringify({ id, n, revision, status, requests: 4 }));
    }
  } finally {
    await a.close();
  }
}
async function run(lab, count = 10) {
  const { pins } = require('./worker.cjs');
  for (const id of pins.keys()) await exercise(lab, id, Number(count));
}
run(...process.argv.slice(2)).catch((e) => {
  console.error(
    e.message.slice(0, 200),
    e.stack
      .split('\n')
      .filter((l) => l.trim().startsWith('at '))
      .slice(0, 3),
  );
  process.exitCode = 1;
});
