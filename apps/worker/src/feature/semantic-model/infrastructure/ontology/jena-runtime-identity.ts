import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, readdir, realpath } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';

// The standard 6.3.0 launchers installed by scripts/install-jena.sh use ../lib/*.
// An arbitrary wrapper can silently select a different classpath.
const launchers = {
  riot: 'f017b02e84ae0c0fb2781bf066905cad6d8226e31ebbbfbe04467640eef1b6a0',
  shacl: 'be5b114463caeb51d9835722255f904f98cc739bb28a346107deb96814074546',
  sparql: '940dda5c0758ed13494845bc7f5b97f2b07a2ed2abc0c71664215c1d18a26203',
};

/** Identity for the standard offline Jena distribution. A custom classpath or
 * unidentifiable runtime falls back to running the queries on every candidate. */
export class JenaRuntimeIdentity {
  private constructor() {}

  public static async digest(bin: string): Promise<string | undefined> {
    const env = process.env;
    if (
      env.LOGGING ||
      env.CLASSPATH ||
      env.JENA_HOME ||
      env.JAVA ||
      env.JAVA_TOOL_OPTIONS ||
      env.JDK_JAVA_OPTIONS ||
      env._JAVA_OPTIONS ||
      (env.JVM_ARGS && !/^-Xmx\d+[mMgG]$/.test(env.JVM_ARGS))
    )
      return undefined;
    try {
      const tools = await realpath(bin);
      if (resolve(bin) !== tools) return undefined;
      // The distribution scripts resolve their own location to find the jars.
      // Symlinked launchers can therefore load a different tree than the bin directory.
      for (const [name, digest] of Object.entries(launchers)) {
        const path = join(tools, name);
        if (
          (await realpath(path)) !== path ||
          createHash('sha256')
            .update(await readFile(path))
            .digest('hex') !== digest
        )
          return undefined;
      }
      const lib = join(tools, '..', 'lib');
      const jars = (await readdir(lib)).filter((path) => /\.jar$/i.test(path)).sort();
      if (!jars.length) return undefined;
      const java = env.JAVA_HOME ? join(env.JAVA_HOME, 'bin', 'java') : 'java';
      const version = await promisify(execFile)(java, ['-version'], { timeout: 10000 });
      const hash = createHash('sha256');
      hash.update(
        JSON.stringify([tools, launchers, java, version.stdout, version.stderr, env.JVM_ARGS]),
      );
      for (const jar of jars) {
        const path = join(lib, jar);
        const bytes = await readFile(path);
        hash.update(JSON.stringify([path, bytes.length]));
        hash.update(bytes);
      }
      return hash.digest('hex');
    } catch {
      return undefined;
    }
  }
}
