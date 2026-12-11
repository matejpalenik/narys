import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Resolves the historical pin paths for workspace checks and standalone SIR bundles. */
export class SirReferenceFiles {
  static readonly executable = resolve(
    fileURLToPath(
      new URL('../', import.meta.resolve('@narys/semantic-model/snapshot.schema.json')),
    ),
  );

  /** Map the generator's pinned input paths to the authoritative workspace files. */
  static readonly workspaceInputs: ReadonlyMap<string, string> = new Map([
    ['inputs/ontology-mapping.json', '../ontology-mapping.json'],
    ['inputs/extension-registry.json', '../extension-registry.json'],
    ['inputs/federation.json', '../../ontology/federation.json'],
  ]);

  static path(name: string, executable = this.executable): string {
    const relative =
      executable === this.executable ? (this.workspaceInputs.get(name) ?? name) : name;
    return resolve(executable, relative);
  }

  /** Prepare the local fixture before a reference command reads it. */
  static async prepare(executable = this.executable): Promise<void> {
    if (executable === this.executable) {
      const { BankAccountFixture } =
        await import('@narys/semantic-model/reference/bank-account-fixture');
      BankAccountFixture.writeGeneratedFiles();
    }
  }
}
