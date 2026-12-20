'use strict';
const { fingerprint } = require('../qualification/reference/identity.cjs');
function inventory(s) {
  return Object.fromEntries(
    Object.entries({
      records: s.records,
      associations: s.associations,
      coverage: s.coverage,
      contexts: s.contexts,
      runs: s.provenance.runs,
      facts: s.provenance.facts,
      links: s.provenance.associations,
    }).map(([name, v]) => [name, fingerprint(v)]),
  );
}
module.exports = { inventory };
