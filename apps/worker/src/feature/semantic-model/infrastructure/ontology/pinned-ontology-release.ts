import { readFile, realpath } from 'node:fs/promises';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { z } from 'zod';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { sirPins } from '@narys/semantic-model/domain/generated/sir-pins';
import type { InvestigationOntology } from '../../application/investigation-ontology';
import { OntologySelection, type OntologyModule } from '../../domain/ontology-selection';
import {
  type PinnedOntologyAsset,
  type PinnedOntologyModule,
  SirOntologyError,
} from './jena-sir-ontology';

const digest = z.string().regex(/^[a-f0-9]{64}$/);
const manifestSchema = z.object({
  modules: z.record(
    z.string(),
    z.object({
      authoredSchema: z.string(),
      authoredSha256: digest,
      shapes: z.string(),
      shapesSha256: digest.optional(),
    }),
  ),
});

// These shape and SELECT query pins identify the authored files in the approved federation archive.
// The manifest supplies the later Software and Next.js shape pins where those were revised.
const additionalShapes: Partial<Record<OntologyModule, string>> = {
  backend: '8837a96cc5a4e226dfe47c7e12c01a8fd66d5f7ee996e72dd22d504bb7c8127b',
  frontend: 'd1fd3437566b80d50f94b0d10069ab580b85f4dae5438371c3a37153cbfe6ab9',
  sql_database: 'e58d70b0243d9f51d47697558affbf5d40ee6bc2d0ec045f15f0dd03738b4b7a',
  auth: 'f18c5b334b9e5df4564d85766bd485ef0a3053636dd14a7b286feccf9987b1cd',
  backend_sql_bridge: '17a710702365abf6c36197c6320ad42cc8f742c7a8175ba72acc25ebe7544412',
  frontend_backend_bridge: 'ac9ab99217fb0eafb0c32b60c7683e3cf8900fd5fdc42749be14d70cce950d63',
  auth_backend_bridge: '0e4d1fdbc6dca44ceddee93e0408721f703ab90cdc8ab7b50db08455fb51d10e',
};
const integrity: Partial<Record<OntologyModule, readonly PinnedOntologyAsset[]>> = {
  software: [
    {
      path: 'software/queries/relationship-integrity-violations.rq',
      sha256: 'beca4111bb02ed22b9a483d5da7bc79d742083176ae0c98c9f4cc7e75629295c',
    },
    {
      path: 'software/queries/workflow-integrity-violations.rq',
      sha256: '102e103344d1ae0eae287938f3af9eafaee9d931fa14bb5c1081c9d5d7adedea',
    },
  ],
  background_work_and_events: [
    {
      path: 'background_work_and_events/queries/static-handoff-integrity-violations.rq',
      sha256: '070064fa1e741278d488a11e7c23c3d6508470c482dd5c4eec7c0e4ddc1c2c39',
    },
  ],
  backend: [
    {
      path: 'backend/queries/relationship-integrity-violations.rq',
      sha256: 'd6b821fe489962d7b1aee3c12499078138cb2417d1e52f2cdce95152a339cb21',
    },
  ],
  sql_database: [
    {
      path: 'sql_database/queries/key-integrity-violations.rq',
      sha256: '2e8f3f0d08573488765d9aab531d1e9d1fa8cf4a507ca16118fd00fc8cef4af6',
    },
  ],
  backend_sql_bridge: [
    {
      path: 'backend_sql_bridge/queries/relationship-integrity-violations.rq',
      sha256: '4d3eb2c1ee61c15cf21efec412798fd4dd8ec1ad84806eea0e3c4ba5f6b19b44',
    },
  ],
  auth_backend_bridge: [
    {
      path: 'auth_backend_bridge/queries/relationship-integrity-violations.rq',
      sha256: 'babb89c061549eff8d6ba663b8fa7e1be5b9218f5ea06965e48c9148341c6f51',
    },
  ],
};

/** Provides one authored release to artifact assembly and mandatory ontology admission. */
export class PinnedOntologyRelease implements InvestigationOntology {
  readonly #root: string;

  private constructor(
    root: string,
    readonly investigation: readonly OntologyModule[],
    readonly admission: Readonly<Partial<Record<OntologyModule, PinnedOntologyModule>>>,
  ) {
    this.#root = root;
  }

  public static async load(directory: string): Promise<PinnedOntologyRelease> {
    const root = await realpath(directory);
    const manifest = await PinnedOntologyRelease.#read(root, {
      path: 'federation.json',
      sha256: sirPins.federationSha256,
    });
    const { modules } = manifestSchema.parse(JSON.parse(manifest.toString('utf8')));
    const investigation = OntologySelection.registeredModules();
    const admission: Partial<Record<OntologyModule, PinnedOntologyModule>> = {};
    for (const id of investigation) {
      const profile = modules[id];
      const shapeDigest = profile?.shapesSha256 ?? additionalShapes[id];
      if (profile === undefined || shapeDigest === undefined)
        throw new SirOntologyError(`The ontology release is missing admission pins for ${id}`);
      admission[id] = {
        graph: { path: profile.authoredSchema, sha256: profile.authoredSha256 },
        shapes: { path: profile.shapes, sha256: shapeDigest },
        integrity: integrity[id] ?? [],
      };
    }
    return new PinnedOntologyRelease(root, investigation, admission);
  }

  /** Includes every investigable authored ontology in the one semantic session. */
  public async inputs(): Promise<ReadonlyMap<string, Uint8Array>> {
    const result = new Map<string, Uint8Array>();
    for (const profile of Object.values(this.admission))
      for (const asset of [profile.graph, profile.shapes, ...profile.integrity])
        result.set(asset.path, await PinnedOntologyRelease.#read(this.#root, asset));
    return result;
  }

  static async #read(root: string, asset: PinnedOntologyAsset): Promise<Buffer> {
    const path = await realpath(resolve(root, asset.path));
    const scoped = relative(root, path);
    if (isAbsolute(scoped) || scoped.split(sep)[0] === '..')
      throw new SirOntologyError('Ontology release asset is outside the authorized directory');
    const contents = await readFile(path);
    if (CanonicalIdentity.sha256(contents) !== asset.sha256)
      throw new SirOntologyError(`Ontology input digest mismatch (${asset.path})`);
    return contents;
  }
}
