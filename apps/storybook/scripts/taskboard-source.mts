import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';

const root = fileURLToPath(new URL('../fixtures/taskboard/src/', import.meta.url));
export const source: ReadonlyMap<string, Buffer> = new Map(
  readdirSync(root, { recursive: true, encoding: 'utf8' })
    .filter((path) => /\.tsx?$/u.test(path))
    .sort()
    .map((path) => [`src/${path}`, readFileSync(join(root, path))]),
);
export const revision = CanonicalIdentity.sha256(
  CanonicalIdentity.serialize(
    [...source].map(([path, bytes]) => [path, CanonicalIdentity.sha256(bytes)]),
  ),
);
export const origin = { repository: 'fixture/taskboard', revision: `sha256:${revision}` };
