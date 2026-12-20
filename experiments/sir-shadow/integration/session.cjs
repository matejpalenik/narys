'use strict';
// A test transport for the positive control. Never contact a provider or
// present the offline proposal as a real model result.
const { assert, hash } = require('../publication/common.cjs');
const version = 'narys-semantic-findings/v1';
function fingerprint({ identity, files }) {
  return hash(
    JSON.stringify([version, identity, [...files].map(([path, data]) => [path, hash(data)])]),
  );
}
function propose({ identity, files }) {
  const path = 'package.json';
  const bytes = files.get('source/' + path);
  assert(bytes, 'control requires an authorized root manifest');
  const source = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  const { name, description: purpose } = JSON.parse(source);
  const evidence = [];
  for (const [field, value] of [
    ['name', name],
    ['description', purpose],
  ]) {
    assert(typeof value === 'string' && value.trim());
    const lines = source.split('\n').flatMap((line, i) => {
      const text = line.trim().replace(/,$/, '');
      if (!text.startsWith(JSON.stringify(field))) return [];
      try {
        return JSON.parse('{' + text + '}')[field] === value ? [i + 1] : [];
      } catch {
        return [];
      }
    });
    assert.equal(lines.length, 1, 'control requires an unambiguous source line');
    evidence.push({ path, range: { kind: 'lines', startLine: lines[0], endLine: lines[0] } });
  }
  return Buffer.from(
    JSON.stringify({
      version,
      ...identity,
      ontologySelection: [{ module: 'software', applicability: 'applicable', evidence }],
      findings: [
        {
          id: 'manifest',
          kind: 'system-purpose',
          basis: 'source-supported',
          name,
          purpose,
          evidence,
        },
      ],
    }),
  );
}
function offline() {
  let saved, findings;
  return {
    async start(input, signal) {
      await input.authorize(signal);
      findings = propose(input);
      saved = {
        version,
        environmentId: 'offline',
        sessionId: 'test-' + input.identity.runId,
        fingerprint: fingerprint(input),
        stageBeforeTurn: false,
      };
      await input.rememberSubmission(saved.fingerprint);
      return saved;
    },
    async observe(receipt, authorize, signal) {
      await authorize(signal);
      assert.deepEqual(receipt, saved);
      return { kind: 'completed', findings, turnId: 'offline', usage: null, consumedCents: 0 };
    },
    async verifyInputs(receipt, input, signal) {
      await input.authorize(signal);
      assert.deepEqual(receipt, saved);
      assert.equal(fingerprint(input), receipt.fingerprint);
      assert.deepEqual(propose(input), findings);
    },
  };
}
module.exports = { offline, propose };
