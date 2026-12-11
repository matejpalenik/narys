import { sirPins } from '../../src/domain/generated/sir-pins.ts';
import { InputFiles } from './compiler.ts';

/** Check the reviewed ontology inputs against the published SIR release pins. */
export class RepositoryInputVerification {
  public static run(): void {
    const inputs = [
      ['federation.json', sirPins.federationSha256],
      ['ontology-mapping.json', sirPins.coreMappingSha256],
      ['extension-registry.json', sirPins.extensionRegistrySha256],
    ] as const;
    for (const [name, expected] of inputs) {
      const actual = InputFiles.sha(InputFiles.bytes(name));
      if (actual !== expected) {
        throw Error(
          `Authoritative input differs from the SIR release pin: ${name}. Review the contract before regenerating.`,
        );
      }
      console.log(`${name}: ${actual}`);
    }
  }
}
RepositoryInputVerification.run();
