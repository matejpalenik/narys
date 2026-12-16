import { strict as assert } from 'node:assert';
import { database } from '../fixtures/taskboard/src/database';
import {
  GET,
  POST,
  PATCH,
} from '../fixtures/taskboard/src/app/api/projects/[projectId]/tasks/route';

database.exec(`
  INSERT INTO users VALUES ('u');
  INSERT INTO sessions VALUES ('valid','u',9999999999999),('expired','u',0);
  INSERT INTO projects VALUES ('p','Project'),('other','Other project'),('read','Read only');
  INSERT INTO project_members VALUES ('p','u',1),('read','u',0);
`);
const endpoint = 'http://taskboard.example/api/projects/p/tasks';
const context = { params: Promise.resolve({ projectId: 'p' }) };
const headers = { cookie: 'taskboard_session=valid', 'Content-Type': 'application/json' };

class TaskBoardRouteFixture {
  private constructor() {}

  public static request(this: void, method: string, body?: object): Request {
    return new Request(endpoint, { method, headers, body: body && JSON.stringify(body) });
  }

  public static apply(this: void, type: string, dryRun: boolean): Promise<Response> {
    return PATCH(
      TaskBoardRouteFixture.request('PATCH', {
        operations: [
          { taskId: id, type },
          { taskId: 'missing', type },
        ],
        dryRun,
      }),
      context,
    );
  }

  public static async current(this: void): Promise<boolean> {
    const response = await GET(TaskBoardRouteFixture.request('GET'), context);
    const document: unknown = await response.json();
    assert(Array.isArray(document));
    const row: unknown = document[0];
    assert(
      typeof row === 'object' &&
        row !== null &&
        'completed' in row &&
        typeof row.completed === 'boolean',
    );
    return row.completed;
  }
}

assert.equal((await PATCH(new Request(endpoint, { method: 'PATCH' }), context)).status, 401);
assert.equal(
  (await GET(new Request(endpoint, { headers: { cookie: 'taskboard_session=expired' } }), context))
    .status,
  401,
);
assert.equal((await PATCH(TaskBoardRouteFixture.request('PATCH', {}), context)).status, 400);
assert.equal(
  (
    await PATCH(TaskBoardRouteFixture.request('PATCH', { operations: [], dryRun: false }), {
      params: Promise.resolve({ projectId: 'other' }),
    })
  ).status,
  403,
);
const taskCount = database.prepare('SELECT count(*) AS total FROM tasks');
for (const [cookie, projectId, status] of [
  [undefined, 'p', 401],
  ['', 'p', 401],
  ['unrelated=yes', 'p', 401],
  ['taskboard_session=expired', 'p', 401],
  ['taskboard_session=valid', 'other', 403],
  ['taskboard_session=valid', 'read', 403],
] as const) {
  const request = new Request(endpoint, {
    method: 'POST',
    headers: cookie === undefined ? {} : { cookie },
    body: '{"title":"Blocked"}',
  });
  assert.equal((await POST(request, { params: Promise.resolve({ projectId }) })).status, status);
  assert.equal(request.bodyUsed, false);
  assert.equal(taskCount.get()?.total, 0);
}
for (const body of ['{', 'null', '1', '{}', '{"title":42}', '{"title":"  "}']) {
  const request = new Request(endpoint, { method: 'POST', headers, body });
  assert.equal((await POST(request, context)).status, 400, body);
  assert.equal(taskCount.get()?.total, 0);
}
// A rejected creation must not turn into a successful HTTP response.
database.exec(
  "CREATE TRIGGER reject_insert BEFORE INSERT ON tasks BEGIN SELECT RAISE(ABORT, 'fixture rejected insert'); END",
);
await assert.rejects(
  POST(TaskBoardRouteFixture.request('POST', { title: 'Blocked' }), context),
  /fixture rejected insert/u,
);
assert.equal(taskCount.get()?.total, 0);
database.exec('DROP TRIGGER reject_insert');
const created = await POST(
  TaskBoardRouteFixture.request('POST', { title: '  Test the canvas  ' }),
  context,
);
assert.equal(created.status, 201);
assert.equal(taskCount.get()?.total, 1);
assert.equal(database.prepare('SELECT title FROM tasks').get()?.title, 'Test the canvas');
const createdTask: unknown = await created.json();
assert(
  typeof createdTask === 'object' &&
    createdTask !== null &&
    'id' in createdTask &&
    typeof createdTask.id === 'string',
);
const { id } = createdTask;
assert.deepEqual(await (await TaskBoardRouteFixture.apply('COMPLETE', true)).json(), {
  processed: 1,
  skipped: 1,
  dryRun: true,
});
assert.equal(await TaskBoardRouteFixture.current(), false);
assert.deepEqual(await (await TaskBoardRouteFixture.apply('COMPLETE', false)).json(), {
  processed: 1,
  skipped: 1,
  dryRun: false,
});
assert.equal(await TaskBoardRouteFixture.current(), true);
assert.deepEqual(await (await TaskBoardRouteFixture.apply('COMPLETE', false)).json(), {
  processed: 0,
  skipped: 2,
  dryRun: false,
});
assert.deepEqual(await (await TaskBoardRouteFixture.apply('REOPEN', false)).json(), {
  processed: 1,
  skipped: 1,
  dryRun: false,
});
assert.equal(await TaskBoardRouteFixture.current(), false);
console.log(
  'TaskBoard source passed authentication, authorization, request validation, creation, listing, duplicate, dry-run, complete and reopen checks.',
);
database.close();
