'use strict';
const { assert, budget } = require('../publication/common.cjs');
const { request, wire } = require('../qualification/reference/requests.cjs');
const { digest } = require('../independent/journey.cjs');
function send(a, secret, method, route, body) {
  const space = a.access.workspaceId;
  const url = 'http://127.0.0.1/api/workspaces/' + space + '/' + route;
  const headers = { authorization: 'Bearer ' + secret, 'content-type': 'application/json' };
  return a.endpoint[method](
    new Request(url, { headers, ...(body && { method: 'POST', body: JSON.stringify(body) }) }),
    space,
  );
}
async function routes(a, secret, plan, entries, sourceProbe) {
  const { snapshotId, revision } = plan;
  const path = 'overview?' + new URLSearchParams({ scope: 'modules', snapshotId });
  const trace = [];
  async function ask(method, route, body) {
    const response = await send(a, secret, method, route, body);
    trace.push(response.status);
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    assert.equal(response.status, 200, method + ' refused');
    return response.json();
  }
  function check(label, value) {
    assert.equal(digest(value), entries.find((x) => x.label === label)?.hash, label);
  }
  const first = await ask('overview', path);
  assert.equal(first.revision, revision);
  check('modules', { ...first, nextCursor: !!first.nextCursor });
  const payload = request(snapshotId, plan.body, true);
  const result = wire.result(await ask('project', 'projection', payload));
  assert.equal(result.kind, 'exact');
  check('body', { kind: result.kind, view: result.view });
  const node = result.view.nodes.find((x) => x.identity === 'primary');
  const c = budget({}),
    target = await a.db.resolve(a.access.workspaceId, snapshotId, c);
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
  let source;
  for (const section of ['overview', 'source']) {
    const input = wire.inspectorRequest({
      ...selection,
      section,
      ...(section === 'source' && {
        citation: { kind: 'record', recordId: node.primaryId },
        evidenceId: record.evidenceIds[0],
      }),
    });
    const { resultId, ...content } = wire.inspectionResponse(
      await ask('inspect', 'inspector', input),
    );
    assert.equal(resultId, result.resultId);
    check('node-' + section, content);
    if (section === 'source') {
      assert.equal(content.data.location.revisionIdentifier, revision);
      assert.equal(content.data.location.id, record.evidenceIds[0]);
      source = { status: content.data.status, digest: digest(content) };
      if (sourceProbe)
        await sourceProbe.check(content.data, async () => {
          const again = await send(a, secret, 'inspect', 'inspector', input);
          assert.equal(again.status, 200);
          const replay = wire.inspectionResponse(await again.json());
          assert.equal(replay.resultId, result.resultId);
          return replay.data;
        });
      const bad = await send(a, secret, 'inspect', 'inspector', {
        ...input,
        sceneId: input.sceneId + '!',
      });
      assert([400, 404, 409].includes(bad.status));
    }
  }
  assert.equal((await send(a, 'denied', 'overview', path)).status, 404);
  await a.revoke();
  assert.equal((await send(a, secret, 'overview', path)).status, 404);
  assert.equal((await send(a, secret, 'project', 'projection', payload)).status, 404);
  return { trace, source };
}
module.exports = { routes, send };
