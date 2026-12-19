'use strict';
const { test } = require('node:test');
const {
  fs,
  path,
  assert,
  hash,
  app,
  worker,
} = require('../qualification/reference/baseline/env.cjs');
const { Session } = require('./session.cjs');
const { Batch } = require('./native.cjs');
const { Witness } = require('./witness.cjs');
const { adapt } = require('../receipts/adapter.cjs');
const { open } = require('../qualification/reference/reader.cjs');
const { fingerprint } = require('../qualification/reference/identity.cjs');
const { SirProvenance } = worker('@narys/semantic-model/domain/sir-provenance');
const fc = app('fast-check');

// Replay both complete predecessor suites, including the original canonical
// oracle. The private envelope cannot accept a public ID or emit a draft.
function expected(snapshot, canonical) {
  const full = SirProvenance.deterministic(snapshot, snapshot.provenance.runs[0].id);
  assert.deepEqual(fingerprint(full), canonical);
  const witness = new Witness();
  for (const row of full) witness.add(row);
  return witness.finish();
}
adapt(
  './receipts.test.cjs',
  [
    [
      "const { Batch, domain } = require('./receipts.cjs');",
      "const { domain } = require('./receipts.cjs');",
    ],
    [
      "out.envelope('urn:narys:sir:snapshot:' + hash('test envelope'));",
      "assert.throws(()=>out.envelope('urn:narys:sir:snapshot:' + hash('test envelope'))); out.envelope();",
    ],
    ['assert.equal(emitted.length, out.facts.n);', 'assert.equal(emitted.length,0);'],
    [
      'const want = full(snapshot, x).facts;',
      'const want = expected(snapshot, full(snapshot, x).facts);',
    ],
  ],
  { Batch, expected },
);
const { fixture, change } = adapt(
  './session.test.cjs',
  [
    ["const { session, adapt } = require('./adapter.cjs');", 'module.exports={};'],
    ['{ Session: session() },', '{ Session },'],
    [
      "const { test } = require('node:test');",
      "module.exports={fixture,change}; const { test } = require('node:test');",
    ],
  ],
  { Session, adapt },
);

test('private order binds every term, multiplicity, operand order and evidence sequence', () => {
  const text = fc.string({ maxLength: 40 });
  const field = fc.tuple(text, text);
  fc.assert(
    fc.property(text, fc.array(field, { minLength: 1, maxLength: 32 }), (subject, rows) => {
      const supports = [{ runId: 'one', basis: 'deterministic', evidenceIds: ['first', 'last'] }];
      const digest = (id, values, refs) => {
        const w = new Witness();
        for (const [p, v] of values) w.term(id, p, { kind: 'literal', value: v }, refs);
        return w.finish().witness;
      };
      const exact = digest(subject, rows, supports);
      const changed = [...rows, [rows[0][0], rows[0][1] + '!']];
      assert.notEqual(exact, digest(subject + '!', rows, supports));
      assert.notEqual(exact, digest(subject, changed, supports));
      const [[predicate, object], ...tail] = rows;
      assert.notEqual(exact, digest(subject, [[predicate + '!', object], ...tail], supports));
      assert.notEqual(exact, digest(subject, [[predicate, object + '!'], ...tail], supports));
      assert.notEqual(exact, digest(subject, rows, [{ ...supports[0], runId: 'other' }]));
      assert.notEqual(exact, digest(subject, [...rows, rows[0]], supports));
      assert.notEqual(
        digest(subject, changed, supports),
        digest(subject, changed.reverse(), supports),
      );
      assert.notEqual(
        exact,
        digest(subject, rows, [{ ...supports[0], evidenceIds: ['last', 'first'] }]),
      );
    }),
    { seed: 807321, numRuns: 256 },
  );
  const w = new Witness();
  w.term('a', 'p', 'x', [{ basis: 'deterministic', runId: '1' }]);
  assert.throws(
    () => w.term('a', 'p', 'y', [{ basis: 'deterministic', runId: '2' }]),
    /mixed support/,
  );
});

function local(t) {
  const { dir, gate, ...inputs } = fixture(t);
  const scratch = fs.mkdtempSync(path.join(path.dirname(dir), 'private-'));
  let denied,
    authorize = () => true;
  const session = gate({
    scratch,
    authorize: (origin) => origin.revision !== denied && authorize(origin),
  });
  const clean = () => assert(!fs.readdirSync(scratch).some((f) => f.startsWith('draft-')));
  return {
    ...inputs,
    dir,
    session,
    clean,
    deny: (x) => {
      denied = x?.origin.revision;
    },
    acl: (fn) => {
      authorize = fn;
    },
  };
}

test('seal detaches verification state and binds export to the exact input and live session', async (t) => {
  const { a, b, dir, session: s, clean } = local(t);
  const ticket = await s.validate(0, a);
  assert.equal(ticket.proof.snapshotId, undefined);
  await assert.rejects(s.export(ticket, a), /seal first/);
  s.seal();
  await assert.rejects(s.validate(1, b), /sealed/);
  await assert.rejects(s.export(structuredClone(ticket), a), /unknown verification/);
  await assert.rejects(s.export(ticket, b), /different input/);
  const altered = structuredClone(a);
  altered.files[0].bytes[0] ^= 1;
  await assert.rejects(s.export(ticket, altered), /different input/);
  await assert.rejects(
    s.export(ticket, { ...a, startedAt: new Date(0).toISOString() }),
    /different input/,
  );
  await assert.rejects(s.export(ticket, a, AbortSignal.abort()), /abort/i);
  clean();
  const original = ticket.proof.assembly;
  ticket.index = 1;
  ticket.proof.assembly = 'wrong';
  const running = s.export(ticket, a);
  await assert.rejects(s.export(ticket, a), /busy/);
  const result = await running;
  assert.equal(result.index, 0);
  assert.equal(result.proof.assembly, original);
  assert.equal(hash(fs.readFileSync(result.file)), result.digest);
  assert.throws(() => open(dir, 0), /unadmitted/);
  s.close();
  await assert.rejects(s.export(ticket, a), /closed/);
});

test('recheck target and basis on rebind and never inherit the public identity', async (t) => {
  const { a, b, c, dir, session: s, clean, deny } = local(t);
  await s.validate(0, a);
  const old = await s.validate(1, b);
  const hit = await s.validate(2, c);
  assert.equal(hit.kind, 'rebind');
  assert.equal(hit.proof, undefined);
  s.seal();
  deny(b);
  await assert.rejects(s.export(hit, c), /access denied/);
  deny(c);
  await assert.rejects(s.export(hit, c), /access denied/);
  deny();
  clean();
  const one = await s.export(hit, c),
    two = await s.export(old, b);
  assert.notEqual(one.proof.snapshotId, two.proof.snapshotId);
  assert.notEqual(one.proof.assembly, two.proof.assembly);
  assert.notEqual(one.proof.excerpts, two.proof.excerpts);
  assert.equal(one.digest, (await s.export(hit, c)).digest);
  assert.throws(() => open(dir, 2), /unadmitted/);
});

test('discard staged bytes on late denial, cancellation, short write or corrupt readback', async (t) => {
  const { a, session: s, clean, acl } = local(t);
  const ticket = await s.validate(0, a);
  s.seal();
  let checks = 0;
  acl(() => ++checks < 2);
  await assert.rejects(s.export(ticket, a), /access denied/);
  assert.equal(checks, 2);
  clean();
  const controller = new AbortController();
  checks = 0;
  acl(() => {
    if (++checks === 2) controller.abort();
    return true;
  });
  await assert.rejects(s.export(ticket, a, controller.signal), /abort/i);
  clean();
  acl(() => true);
  const original = fs.writeSync;
  for (const corrupt of [false, true]) {
    let hit = false;
    fs.writeSync = function (fd, b, ...args) {
      if (!hit && Buffer.isBuffer(b) && b[0] === 123 && b[1] === 34) {
        hit = true;
        if (!corrupt) return 0;
        b = Buffer.from(b);
        b[0] ^= 1;
      }
      return original.call(this, fd, b, ...args);
    };
    try {
      await assert.rejects(s.export(ticket, a), corrupt ? /readback mismatch/ : /short export/);
      assert(hit);
    } finally {
      fs.writeSync = original;
    }
    clean();
  }
  const done = await s.export(ticket, a);
  assert.equal(done.readback, done.digest);
});
test('retire a generation on archive change or a failed verification', async (t) => {
  const { dir, a, b, session: s, clean } = local(t);
  const first = await s.validate(0, a);
  s.seal();
  change(dir, 1, (_db, n) => {
    n.m.types = hash('different');
  });
  await assert.rejects(s.export(first, a), /batch changed/);
  clean();
  const retry = fixture(t).gate();
  const checked = await retry.validate(0, a);
  await assert.rejects(retry.validate(1, b, AbortSignal.abort()), /abort/i);
  assert.throws(() => retry.seal(), /closed/);
  await assert.rejects(retry.export(checked, a), /closed/);
});
