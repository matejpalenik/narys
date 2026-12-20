'use strict';
const { assert, dir, fs, fail, hash } = require('../publication/common.cjs');
const { inTransaction } = require('./transaction.cjs');
const { key, append } = require('../independent/publication.cjs');
const { decode } = require('../independent/database.cjs');
const { prepared } = require('../native-worker/base.cjs');
const { publisher } = require('../native-worker/publish.cjs');
const { writer, activate, seal, finish, signing } = require('../standalone-worker/publish.cjs');
const { open, profile } = require('../standalone-worker/reader.cjs');
const { catalog } = require('../standalone-worker/base.cjs');
const { execute } = require('../integration/jobs.cjs');
const { producer, record } = require('./source.cjs');

async function current(db, stage) {
  const p = stage.pin;
  const { rows } = await db.query(
    'select r.* from compact.pin r join native.base b using(space,snapshot) where r.space=$1 and r.n=$2 and b.valid and b.binding=$3 for share of b',
    [p.space, p.n, stage.binding],
  );
  assert.equal(rows.length, 1, 'incomplete base');
  assert.deepEqual(decode(key(dir), rows[0]), p);
  assert.equal(hash(rows[0].body), stage.binding);
}

function publication(id, { stage, packet, metrics }) {
  const p = stage.pin;
  let hidden = 0;
  return {
    stage,
    async hidden(pool) {
      if (!packet) return;
      assert.equal(p.n, 0);
      const {
        rows: [r],
      } = await pool.query(
        `select n,
     exists(select from compact.pin where space=$1) as pin,
     exists(select from compact.block where space=$1) as block,
     exists(select from compact.compat where space=$1) as compat,
     exists(select from native.base where space=$1) as base,
     exists(select from native.sir_snapshot where workspace_id=$1) as header
     from compact.head where space=$1`,
        [p.space],
      );
      assert.deepEqual(r, {
        n: -1,
        pin: false,
        block: false,
        compat: false,
        base: false,
        header: false,
      });
      hidden++;
    },
    async seal(tx, request, mode, admitted) {
      const db = inTransaction(tx);
      assert.equal(request.base, p.snapshot);
      assert.equal(request.binding, stage.binding);
      if (packet) {
        const start = performance.now();
        const result = await append(db, key(dir), packet);
        assert(!result.duplicate, 'unexpected prior publication');
        if (p.n) {
          const prior = await db.query(
            'select 1 from native.base b join compact.pin c using(space,snapshot) where c.space=$1 and c.revision=$2 and b.valid for share of b',
            [p.space, p.parent],
          );
          assert.equal(prior.rowCount, 1, 'invalid predecessor');
        }
        await catalog(db, stage);
        Object.assign(metrics, {
          written: result.written,
          compat: result.aux,
          appendMs: Math.round(performance.now() - start),
        });
      }
      await current(db, stage);
      return seal(tx, request, mode, admitted);
    },
    committed() {
      if (!packet) return;
      assert.equal(hidden, p.n === 0 ? 2 : 0);
      record(id, stage, { ...metrics, hidden, workerPeakKiB: process.resourceUsage().maxRSS });
    },
    close() {
      packet?.close();
    },
  };
}

async function run() {
  const id = process.argv[2],
    mode = process.argv[3];
  assert.match(id, /^\d+$/);
  assert(['history', 'positive'].includes(mode));
  assert.equal(process.env.NARYS_SHADOW_INDEPENDENT_WRITER, '1');
  const db = writer();
  try {
    await profile(db.db.$client, 'publisher');
  } finally {
    await db.close();
  }
  const { revisions } = require('../qualification/reference/git-input.cjs');
  const { repository, examples } = JSON.parse(fs.readFileSync(process.env.STUDY_TARGET, 'utf8'));
  assert(!examples);
  const issuer = signing('issuer.pem');
  const history = mode === 'history';
  for (const type of ['oracle', 'control'])
    assert(
      !fs.existsSync(dir + '/' + type + '-' + id + '.jsonl'),
      'comparison input in worker scope',
    );
  if (history) assert(!fs.existsSync(dir + '/base-' + id + '-0.json'));
  const builder = history ? await producer(id, repository, revisions) : null;
  try {
    await execute(
      (ctx) => {
        const { base } = ctx;
        return publisher(ctx, { issuer, base, seal: base.seal, finish, activate });
      },
      {
        writer,
        open,
        source(data, n) {
          const item = builder ? builder.produce(data, n) : { stage: prepared(id, n, 'w' + id) };
          assert.equal(item.stage.pin.origin.repositoryIdentifier, repository);
          global.gc?.();
          return publication(id, item);
        },
      },
    );
  } finally {
    builder?.close();
  }
}
if (require.main === module)
  run().catch((e) => {
    fail(e);
    console.error(
      String(e.cause?.message ?? e.message)
        .split('\n')[0]
        .slice(0, 125),
    );
  });
