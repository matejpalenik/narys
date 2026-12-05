import {readFileSync} from 'node:fs';
import {InputFiles} from './compiler.ts';

/** Fail on drift between reviewed inputs and the reproducible reference copies. */
export class RepositoryInputVerification {
  static run():void {
    const inputs=[['federation.json','../../../ontology/federation.json'],['ontology-mapping.json','../../ontology-mapping.json'],['extension-registry.json','../../extension-registry.json']] as const;
    for(const [name,path] of inputs){
      const authoritative=readFileSync(new URL(path,import.meta.url));
      if(!authoritative.equals(InputFiles.bytes(name)))throw Error(`Authoritative input differs from pinned copy: ${path}. Review the contract before regenerating.`);
      console.log(`${name}: ${InputFiles.sha(authoritative)}`);
    }
  }
}
RepositoryInputVerification.run();
