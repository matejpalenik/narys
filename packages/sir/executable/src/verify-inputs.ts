import { readFileSync } from 'node:fs';
import { InputFiles } from './compiler.ts';

/** Fail on drift between reviewed inputs and the reproducible reference copies. */
export class RepositoryInputVerification {
  static run(): void {
    const inputs = [
      ['federation.json', new URL(import.meta.resolve('@narys/ontology/federation.json'))],
      ['ontology-mapping.json', new URL('../../ontology-mapping.json', import.meta.url)],
      ['extension-registry.json', new URL('../../extension-registry.json', import.meta.url)],
    ] as const;
    for (const [name, path] of inputs) {
      const authoritative = readFileSync(path);
      if (!authoritative.equals(InputFiles.bytes(name))) {
        throw Error(`Authoritative input differs from pinned copy: ${path}. Review the contract before regenerating.`);
      }
      console.log(`${name}: ${InputFiles.sha(authoritative)}`);
    }
  }
}
RepositoryInputVerification.run();
