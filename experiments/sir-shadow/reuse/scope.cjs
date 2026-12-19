'use strict';
const { fs, worker, assert, hash } = require('../qualification/reference/baseline/env.cjs');
const { implementation } = require('../qualification/reference/trust.cjs');
const { trusted, validationPolicy } = require('../qualification/reference/binding.cjs');
const { PinnedOntologyRelease } = worker(
  './src/feature/semantic-model/infrastructure/ontology/pinned-ontology-release.ts',
);

// One immutable installation and trust directory per process. A changed
// installation must establish a new release before any receipt can be read.
async function release() {
  const code = await implementation();
  const { key, implementation: expected } = trusted();
  assert.equal(code, expected, 'untrusted implementation');
  const ontology = await PinnedOntologyRelease.load(process.env.NARYS_SIR_ONTOLOGY_DIR);
  const assets = [...(await ontology.inputs())].map(([path, bytes]) => [path, hash(bytes)]);
  return Object.freeze({
    code,
    validationPolicy,
    issuer: hash(key.export({ format: 'der', type: 'spki' })),
    ontology: hash(JSON.stringify(assets)),
    schema: hash(fs.readFileSync(worker.resolve('@narys/semantic-model/snapshot.schema.json'))),
    compiler: hash(fs.readFileSync(worker.resolve('typescript'))),
    adapter: hash(
      JSON.stringify(
        ['scope', 'reuse', 'overlay'].map((name) =>
          hash(fs.readFileSync(__dirname + '/' + name + '.cjs')),
        ),
      ),
    ),
  });
}
function shape(object, fields) {
  return (
    object &&
    Object.getPrototypeOf(object) === Object.prototype &&
    Reflect.ownKeys(object).length === fields.length &&
    fields.every((k) => Object.hasOwn(object, k))
  );
}
const text = (s) => typeof s === 'string' && s.length > 0;
function names(list) {
  assert(Array.isArray(list));
  for (const p of list) assert(text(p));
  assert.equal(new Set(list).size, list.length, 'duplicate input name');
}

// Keep selection order even though the current run digest sorts its paths.
// An absent entry and a selected empty file are distinct dependencies.
function plan(x, env, policy) {
  if (
    !shape(x, ['origin', 'startedAt', 'files', 'inventoryPaths', 'workspaceRoots']) ||
    !shape(x.origin, ['repository', 'revision']) ||
    !shape(policy, ['workspace', 'generation', 'resolution', 'producer', 'validation']) ||
    !shape(env, ['code', 'validationPolicy', 'issuer', 'ontology', 'schema', 'compiler', 'adapter'])
  )
    return null;
  assert(Object.values(policy).every(text));
  for (const v of Object.values(env)) assert.match(v, /^[a-f0-9]{64}$/);
  assert(text(x.origin.repository));
  assert.match(x.origin.revision, /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/);
  assert.equal(new Date(x.startedAt).toISOString(), x.startedAt, 'invalid clock');
  names(x.inventoryPaths);
  names(x.workspaceRoots);
  const known = new Set(x.inventoryPaths),
    files = [],
    paths = new Set();
  for (const file of x.files) {
    if (!shape(file, ['path', 'bytes'])) return null;
    assert(known.has(file.path) && !paths.has(file.path), 'missing or repeated selected path');
    assert(file.bytes instanceof Uint8Array);
    paths.add(file.path);
    files.push([file.path, hash(file.bytes)]);
  }
  const problem = hash(
    JSON.stringify([
      'deterministic-typescript/1',
      x.origin.repository,
      env,
      policy,
      x.workspaceRoots,
      x.inventoryPaths,
      files,
    ]),
  );
  const target = { origin: { ...x.origin }, startedAt: x.startedAt };
  return { problem, target };
}

// The codec can replace typed origin slots. It cannot change a choice of
// resolution context or reorder evidence that was sorted by public ID.
function portable(snapshot) {
  const runs = snapshot.provenance.runs;
  return (
    snapshot.analysisMode === 'repository-static' &&
    runs.length === 1 &&
    runs[0].producer === 'typescript' &&
    snapshot.contexts.length === 0 &&
    !snapshot.records.some(
      (r) =>
        r.kind.startsWith('frontend.') || r.facets?.some((f) => f.kind.startsWith('frontend.')),
    )
  );
}
module.exports = { plan, portable, release };
