import { strict as assert } from 'node:assert';
import { database } from '../taskboard/src/database';
import { GET, POST, PATCH } from '../taskboard/src/app/api/projects/[projectId]/tasks/route';

database.exec(`
  INSERT INTO users VALUES ('u');
  INSERT INTO sessions VALUES ('valid','u',9999999999999),('expired','u',0);
  INSERT INTO projects VALUES ('p','Project'),('other','Other project');
  INSERT INTO project_members VALUES ('p','u',1);
`);
const endpoint = 'http://taskboard.example/api/projects/p/tasks';
const context = { params: Promise.resolve({ projectId: 'p' }) };
const headers = { cookie: 'taskboard_session=valid', 'Content-Type': 'application/json' };
const request = (method: string, body?: object) =>
  new Request(endpoint, { method, headers, body: body && JSON.stringify(body) });
assert.equal((await PATCH(new Request(endpoint, { method: 'PATCH' }), context)).status, 401);
assert.equal(
  (await GET(new Request(endpoint, { headers: { cookie: 'taskboard_session=expired' } }), context))
    .status,
  401,
);
assert.equal((await PATCH(request('PATCH', {}), context)).status, 400);
assert.equal(
  (
    await PATCH(request('PATCH', { operations: [], dryRun: false }), {
      params: Promise.resolve({ projectId: 'other' }),
    })
  ).status,
  403,
);
const created = await POST(request('POST', { title: 'Test the canvas' }), context);
assert.equal(created.status, 201);
const { id } = await created.json();
const apply = (type: string, dryRun: boolean) =>
  PATCH(
    request('PATCH', {
      operations: [
        { taskId: id, type },
        { taskId: 'missing', type },
      ],
      dryRun,
    }),
    context,
  );
const current = async () => (await (await GET(request('GET'), context)).json())[0].completed;
assert.deepEqual(await (await apply('COMPLETE', true)).json(), {
  processed: 1,
  skipped: 1,
  dryRun: true,
});
assert.equal(await current(), false);
assert.deepEqual(await (await apply('COMPLETE', false)).json(), {
  processed: 1,
  skipped: 1,
  dryRun: false,
});
assert.equal(await current(), true);
assert.deepEqual(await (await apply('COMPLETE', false)).json(), {
  processed: 0,
  skipped: 2,
  dryRun: false,
});
assert.deepEqual(await (await apply('REOPEN', false)).json(), {
  processed: 1,
  skipped: 1,
  dryRun: false,
});
assert.equal(await current(), false);
console.log(
  'TaskBoard source passed authentication, authorization, request validation, creation, listing, duplicate, dry-run, complete and reopen checks.',
);
