'use strict';
const assert = require('node:assert/strict');
const schema = require('../../../packages/projection/inspector/schemas/inspector-response.schema.json');
const { createHash } = require('node:crypto');
const limit = schema.$defs.SourceResult.oneOf.find((s) => s.properties.status.const === 'verified')
  .properties.excerpt.maxLength;
assert(Number.isSafeInteger(limit) && limit > 0);

// Independent oracle. Never pass these bytes to either application reader.
function checkSource(source, { status, location, excerpt }) {
  assert(['verified', 'unavailable', 'too-large'].includes(status), 'unexpected citation status');
  if (status !== 'verified') assert.equal(excerpt, undefined);
  const bytes = source.read(
    { repository: location.repositoryIdentifier, revision: location.revisionIdentifier },
    location.path,
  );
  assert.equal(createHash('sha256').update(bytes).digest('hex'), location.fileSha256);
  const { startByte, endByteExclusive } = location;
  assert(0 <= startByte && startByte <= endByteExclusive && endByteExclusive <= bytes.length);
  const selected = bytes.subarray(startByte, endByteExclusive);
  if (status === 'verified') assert(Buffer.from(excerpt).equals(selected));
  if (status === 'too-large') {
    const decoded = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(selected);
    assert([...decoded].length > limit, 'source within the wire limit');
  }
  return status;
}
module.exports = { checkSource, limit };
