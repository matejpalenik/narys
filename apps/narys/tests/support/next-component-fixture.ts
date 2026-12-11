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
  '../../../../packages/ontology/nextjs_app_router/fixtures/representative/',
  import.meta.url,
);
const manifestSchema = z.object({
  sources: z.object({
    'control-value': z.object({
      repository: z.string(),
      revision: z.string(),
      files: z.record(z.string(), z.object({ file: z.string(), sha256: z.string() })),
    }),
  }),
});

/** Supplies a checked use, with or without the explicit client entry resolution. */
export class NextComponentFixture {
  public static open(resolved: boolean): NamedSourceFixture {
    const manifest = manifestSchema.parse(
      JSON.parse(readFileSync(new URL('source-evidence.json', root), 'utf8')),
    );
    const { repository, revision, files } = manifest.sources['control-value'];
    const primary = { repository, revision };
    const bytes = new Map(
      Object.entries(files).map(([path, descriptor]) => {
        const content = readFileSync(new URL(descriptor.file, root));
        assert.equal(CanonicalIdentity.sha256(content), descriptor.sha256, path);
        return [path, content];
      }),
    );
    const source = {
      read: (origin: typeof primary, path: string) =>
        origin.repository === repository && origin.revision === revision
          ? bytes.get(path)
          : undefined,
    };
    const base = readFileSync(new URL('control-value.ttl', root), 'utf8');
    const use = readFileSync(
      new URL('../fixtures/next-component-use.ttl', import.meta.url),
      'utf8',
    );
    const resolve = resolved
      ? 'cv:panel-use <urn:uuid:b63027ed-0df4-4583-a54a-ba3cd2ed452e> cv:panel-entry .'
      : '';
    const { snapshot, mapping } = BankAccountFixture.importFixture(
      Buffer.from([base.replace(/^    rdfs:label .* ;$/gm, ''), use, resolve].join('\n')),
      { read: (repository, revision, path) => source.read({ repository, revision }, path) },
      primary,
      ['software', 'backend', 'frontend', 'nextjs_app_router'],
      'next-component-use-fixture',
    );
    const draft = SirDraft.reconstruct(new SirSnapshotSchema().payload(snapshot));
    draft.verifyEvidence(source, primary, []);
    return {
      draft,
      primary,
      source,
      id(this: void, name: string): RecordId {
        const id = mapping[`urn:narys:next-app-router:example:control-value:${name}`];
        assert(id, name);
        return CanonicalIdentity.decodeRecordId(id);
      },
    };
  }
}
