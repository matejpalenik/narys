import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { SirDraft } from '@narys/semantic-model/domain/sir-draft';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { BankAccountFixture } from '../../../../packages/semantic-model/executable/tests/fixture-source';

const root = new URL(
  '../../../../packages/ontology/backend_sql_bridge/fixtures/representative/',
  import.meta.url,
);
const modules = ['software', 'backend', 'sql_database', 'backend_sql_bridge'];

type Graph = 'fastify' | 'fastify-unresolved-implementation' | 'flask' | 'flask-unresolved';
type Framework = 'fastify' | 'flask';
interface SourceManifest {
  readonly repository: string;
  readonly revision: string;
  readonly files: Readonly<Record<string, string>>;
}

/** Imports the existing ontology cases and verifies the canonical payload against their pinned source. */
export class BackendSqlFixture {
  static open(graph: Graph, fixtureVariant: (rdf: string) => string = (rdf) => rdf) {
    const manifest = JSON.parse(readFileSync(new URL('source-evidence.json', root), 'utf8')) as {
      readonly graphs: Readonly<Record<Graph, { readonly framework: Framework }>>;
      readonly sources: Readonly<Record<Framework, SourceManifest>>;
    };
    const { framework } = manifest.graphs[graph];
    const { repository, revision, files } = manifest.sources[framework];
    const primary = { repository, revision };
    const bytes = new Map(
      Object.entries(files).map(([path, digest]) => {
        const content = readFileSync(new URL(`source/${framework}/${path}`, root));
        assert.equal(CanonicalIdentity.sha256(content), digest, path);
        return [path, content];
      }),
    );
    const source = {
      read: (origin: typeof primary, path: string) =>
        origin.repository === repository && origin.revision === revision
          ? bytes.get(path)
          : undefined,
    };
    const { snapshot, mapping } = BankAccountFixture.importFixture(
      Buffer.from(fixtureVariant(readFileSync(new URL(`${graph}.ttl`, root), 'utf8'))),
      { read: (repository, revision, path) => source.read({ repository, revision }, path) },
      primary,
      modules,
      'backend-sql-representative-fixture',
    );
    const draft = SirDraft.reconstruct(new SirSnapshotSchema().payload(snapshot));
    draft.verifyEvidence(source, primary, []);
    return {
      draft,
      primary,
      source,
      id(this: void, name: string) {
        const id = mapping[`urn:narys:backend-sql-bridge:representative:${framework}:${name}`];
        assert(id, name);
        return CanonicalIdentity.decodeRecordId(id);
      },
    };
  }
}
