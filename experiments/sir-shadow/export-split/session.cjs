'use strict';
const { adapt } = require('../receipts/adapter.cjs');
const { check, Batch } = require('./native.cjs');
function exportDraft(...args) {
  return require('./export.cjs').exportDraft(...args);
}

// Extend only the pinned shadow Session. No keys, input bytes or caches
// cross the seal. A ticket is the actual returned object in this process,
// never an accepted digest, user-supplied receipt or persistent grant.
const handoff = `
  #tickets = new WeakMap();
  #sealed = false;
  seal() {
    assert(!this.#closed && !this.#busy && !this.#sealed, 'busy or closed');
    this.#sealed = true;
    this.#reset();
  }
  async export(ticket, input, signal) {
    assert(this.#sealed && !this.#busy && !this.#closed,'seal first or session busy or closed');
    const saved = this.#tickets.get(ticket);
    assert(saved,'unknown verification');
    this.#busy = true;
    try {
      const guard = async (copy) => {
        signal?.throwIfAborted();
        const env = await environment();
        assert.deepEqual(env, this.#env, 'release changed');
        const allow = (origin) => assert(this.#options.authorize(
          { ...origin }, { ...this.#policy }) === true, 'access denied');
        allow(saved.planned.target.origin);
        if (saved.previous) allow(saved.previous);
        if (saved.basis) allow(saved.basis);
        signal?.throwIfAborted();
        assert.equal(stamp(this.#file, this.#db), this.#stamp, 'batch changed');
        assert.deepEqual(plan(input,env,this.#policy),saved.planned,'different input');
        if (copy) assert.deepEqual(plan(copy,env,this.#policy),saved.planned,'copy changed');
      };
      return await exportDraft(this.#options, saved.result, input, guard);
    } finally {
      this.#busy = false;
    }
  }
`;
const { Session } = adapt(
  '../admission/session.cjs',
  [
    ["const { check } = require('./native.cjs');", ''],
    [
      "'./session',",
      "'./session', '../receipts/adapter','../receipts/receipts','../export-split/session','../export-split/export','../export-split/native','../export-split/witness','../qualification/reference/export','../qualification/reference/reduce',",
    ],
    ["validation: 'private-native/1'", "validation: 'private-native/2'"],
    ['this.#busy = true;', 'assert(!this.#sealed, "sealed"); this.#busy = true;'],
    ['  #options;', handoff + '  #options;'],
    ['let outcome;', 'let outcome, pending;'],
    ['const result = check(', 'pending=new Batch(state.receipts); const result = check('],
    ['          mark,\n        );', '          mark, pending,\n        );'],
    [
      'state.prior = native;',
      `
    const saved = { planned, previous: state.origin, basis:state.basis };
    if (pending) state.receipts = pending.next();
    state.prior=native;`,
    ],
    [
      'return { ...identity, ...outcome, marks, scratchBytes: size, reads: view.db.reads };',
      `
    const answer = { ...identity, ...outcome, marks, scratchBytes: size, reads: view.db.reads };
    this.#tickets.set(answer,{ ...saved,result: structuredClone({...identity,...outcome}) });
    return answer;`,
    ],
  ],
  { check, Batch, exportDraft },
);
module.exports = { Session };
