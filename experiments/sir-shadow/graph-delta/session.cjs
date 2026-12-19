'use strict';
const { adapt } = require('../receipts/adapter.cjs');
const { check } = require('./check.cjs');
const { Counts: Batch } = require('./slice.cjs');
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
        for(let link=saved.history; link; link=link.prior)allow(link.origin);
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
      "'./session', '../receipts/adapter','../receipts/receipts','../assembly/compiler','../assembly/build','../assembly/compose','../graph-delta/session','../graph-delta/export','../graph-delta/check','../graph-delta/replay','../graph-delta/slice','../graph-delta/partition','../export-split/session','../export-split/export','../export-split/native','../export-split/witness','../qualification/reference/export','../qualification/reference/reduce',",
    ],
    ["validation: 'private-native/1'", "validation: 'private-graph-delta/1'"],
    ['this.#busy = true;', 'assert(!this.#sealed, "sealed"); this.#busy = true;'],
    ['  #options;', handoff + '  #options;'],
    ['      state.scratch.close();', '      state.replay?.close(); state.scratch.close();'],
    [
      '      if (state?.origin) allow(state.origin);',
      '      for(let link=state?.history;link;link=link.prior) allow(link.origin);',
    ],
    ['      if (state?.basis && state.basis !== state.origin) allow(state.basis);', ''],
    ['verify(...args, state)', 'verify(...args,{...state,cold:true,prior:undefined})'],
    // Never ask the incremental Jena engine to compare the slice against
    // an old whole graph (which would iterate every removed fingerprint).
    [
      '        const { ontology } = state.components.admission({',
      '        JenaSirOntology.release(state.scope); state.scope=Object.freeze({repository}); const { ontology } = state.components.admission({',
    ],
    ['let outcome;', 'let outcome, pending;'],
    ['const result = check(', 'pending=new Batch(state.receipts); const result = check('],
    ['          mark,\n        );', '          mark, pending,state,this.#options,env,\n        );'],
    [
      'state.prior = native;',
      `
    const saved = { planned,history:state.history };
    state.history={origin:x.origin,prior:state.history};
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
