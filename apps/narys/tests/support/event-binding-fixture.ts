import type { RecordId } from '@narys/semantic-model';
import { z } from 'zod';
import type { NamedSourceFixture } from './pinned-source-fixture';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { SirDraft } from '@narys/semantic-model/domain/sir-draft';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { BankAccountFixture } from '../../../../packages/semantic-model/executable/tests/fixture-source';

const root = new URL(
  '../../../../packages/ontology/frontend/fixtures/representative/',
  import.meta.url,
);
const scope = new Set([
  'frontend',
  'form',
  'button',
  'submit',
  'binding',
  'handler',
  'revision',
  'page-span',
  'button-span',
  'binding-span',
  'handler-span',
]);
const manifestSchema = z.object({
  sources: z.object({
    'native-dom': z.object({
      namespace: z.string(),
      repository: z.string(),
      revision: z.string(),
      files: z.record(z.string(), z.string()),
    }),
  }),
});

/** Imports only the registered event from the pinned native DOM fixture. */
export class EventBindingFixture {
  public static open(
    resolved: boolean,
    sourceContext?: string,
    contextualSpan: 'binding-span' | 'button-span' = 'binding-span',
  ): NamedSourceFixture {
    const manifest = manifestSchema.parse(
      JSON.parse(readFileSync(new URL('source-evidence.json', root), 'utf8')),
    );
    const { namespace, repository, revision, files } = manifest.sources['native-dom'];
    const primary = { repository, revision };
    const content = new Map(
      Object.entries(files).map(([path, digest]) => {
        const bytes = readFileSync(new URL(`source/native-dom/${path}`, root));
        assert.equal(CanonicalIdentity.sha256(bytes), digest, path);
        return [path, bytes];
      }),
    );
    const source = {
      read: (origin: typeof primary, path: string) =>
        origin.repository === repository && origin.revision === revision
          ? content.get(path)
          : undefined,
    };
    const raw = readFileSync(new URL('native-dom.ttl', root), 'utf8');
    const subjects = raw.split(/\n\s*\n/).flatMap((block) => {
      const name = /^ex:([\w-]+) a /.exec(block)?.[1];
      if (name === undefined || !scope.has(name)) return [];
      return [
        block
          .replace(/^    rdfs:label .* ;\n/gm, '')
          .replace(/^    <urn:uuid:b854a426-9a9e-407e-9ca8-ef141c3c51b9> .* ;\n/gm, ''),
      ];
    });
    assert.equal(subjects.length, scope.size);
    const rdf = [`@prefix ex: <${namespace}> .`, ...subjects].join('\n\n');
    const { snapshot, mapping } = BankAccountFixture.importFixture(
      Buffer.from(
        resolved
          ? rdf
          : rdf.replace(
              /^    <urn:uuid:c0c8ae05-672b-4d86-a8ec-2e9cd02cabb9> ex:handler ;\n/gm,
              '',
            ),
      ),
      { read: (repository, revision, path) => source.read({ repository, revision }, path) },
      primary,
      ['software', 'frontend'],
      'native-dom-event-binding-fixture',
    );
    const id = (name: string): RecordId => {
      const value = mapping[namespace + name];
      assert(value, name);
      return CanonicalIdentity.decodeRecordId(value);
    };
    const { snapshotId, ...original } = snapshot;
    const body =
      sourceContext === undefined
        ? original
        : {
            ...original,
            contexts: [
              {
                kind: 'application-resolution' as const,
                id: sourceContext,
                evidenceIds: [id('page-span')],
              },
            ],
            records: snapshot.records.map((record) =>
              record.id === id(contextualSpan) ? { ...record, contextId: sourceContext } : record,
            ),
          };
    const draft = SirDraft.reconstruct(
      new SirSnapshotSchema().payload({
        ...body,
        snapshotId: sourceContext === undefined ? snapshotId : CanonicalIdentity.snapshotId(body),
      }),
    );
    draft.verifyEvidence(source, primary, []);
    return {
      draft,
      primary,
      source,
      id,
    };
  }
}
