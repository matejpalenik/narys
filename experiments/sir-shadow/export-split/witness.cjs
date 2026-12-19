'use strict';
const { createHash } = require('node:crypto');
const { assert, hash, I } = require('../qualification/reference/baseline/env.cjs');

// The closed producer supplies one common support array per contiguous
// subject. Bind that array once, then every ordered predicate and object.
// No set sorting, normalized literals or digest substitution for draft.4.
class Witness {
  #stream = createHash('sha256').update('private:subject-terms:v1\0');
  #last;
  #support;
  #n = 0;
  add({ subjectId, predicateIri, object, supports }) {
    this.term(subjectId, predicateIri, object, supports);
  }
  term(subject, predicate, object, supports) {
    if (subject !== this.#last) {
      assert.equal(supports.length, 1);
      assert.equal(supports[0].basis, 'deterministic');
      this.#stream.update(JSON.stringify(['subject', subject, supports]) + '\n');
      this.#last = subject;
      this.#support = supports;
    } else if (supports !== this.#support) {
      assert.deepEqual(supports, this.#support, 'mixed support');
    }
    this.#stream.update(JSON.stringify(['term', predicate, object]) + '\n');
    this.#n++;
  }
  finish() {
    return { n: this.#n, witness: this.#stream.digest('hex') };
  }
}

function privateOrder(header, lanes) {
  return hash('private:ordered-terms:v1\0' + I.serialize([header, lanes], 'preserve'));
}
module.exports = { Witness, privateOrder };
