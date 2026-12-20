'use strict';
const { execFileSync } = require('node:child_process');
const { assert, dir, fs } = require('../publication/common.cjs');
const { checkSource } = require('../publication/citation.cjs');
const { digest } = require('../independent/journey.cjs');

// Test-only source transport. Scope one local blob to one authenticated
// historical inspector request, after first checking the offline response.
function pinned(id, revision) {
  const { repo, repository } = JSON.parse(
    fs.readFileSync(dir + '/worker/' + id + '/target.json', 'utf8'),
  );
  assert.match(revision, /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/);
  const git = (args, maxBuffer) =>
    execFileSync('git', ['--no-replace-objects', '--no-lazy-fetch', '-C', repo, ...args], {
      maxBuffer,
    });
  let selected, source;
  return {
    async read(input, maxBytes) {
      input.signal.throwIfAborted();
      if (!selected) return undefined;
      assert.equal(input.repositoryId, repository);
      assert.equal(input.revision, revision);
      assert.equal(input.path, selected?.path);
      const blob = revision + ':' + input.path;
      const size = Number(git(['cat-file', '-s', blob], 256));
      assert(Number.isSafeInteger(size) && size > 0 && size <= maxBytes);
      const bytes = git(['cat-file', 'blob', blob], size);
      assert.equal(bytes.length, size);
      input.signal.throwIfAborted();
      return bytes;
    },
    async check(first, retry) {
      assert.equal(first.location.repositoryIdentifier, repository);
      assert.equal(first.location.revisionIdentifier, revision);
      selected = first.location;
      try {
        const result = first.status === 'unavailable' ? await retry() : first;
        assert.deepEqual(result.location, first.location);
        // Independently read the cited range through the pinned object ID.
        const listing = git(
          ['--literal-pathspecs', 'ls-tree', '-z', revision, '--', selected.path],
          65536,
        );
        const match = /^100(?:644|755) blob ([a-f0-9]{40,64})\t/.exec(listing.toString());
        assert(match, 'expected a regular file');
        const bytes = git(['cat-file', 'blob', match[1]], 256 * 1024 * 1024);
        checkSource({ read: () => bytes }, result);
        source = { prior: first.status, status: result.status, digest: digest(result) };
      } finally {
        selected = undefined;
      }
    },
    result() {
      assert(source);
      return source;
    },
  };
}
module.exports = { pinned };
