import { execFile, spawn, type ChildProcessByStdio } from 'node:child_process';
import { createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { readFile, writeFile } from 'node:fs/promises';
import { Socket } from 'node:net';
import { basename, join } from 'node:path';
import type { Readable, Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import type { JenaGraphDelta } from './jena-graph-delta';

export type GraphChecks = {
  readonly subjects: number;
  readonly triples: number;
  readonly retained: number;
  readonly written: number;
  readonly loadMs: number;
  readonly shaclMs: number;
  readonly queryMs: number;
  readonly queries: number;
  readonly warm: boolean;
};

const helper = fileURLToPath(new URL('./ValidationGraph.java', import.meta.url));

/** One idle graph per process. A busy graph cannot be handed to another admission. */
export class JenaGraphProcess {
  static #idle: JenaGraphProcess | undefined;
  readonly #child: ChildProcessByStdio<Writable, Readable, null>;
  readonly #scope: object;
  readonly #policy: string;
  #timer?: NodeJS.Timeout;
  #previous: ReadonlyMap<string, string> = new Map();

  private constructor(tools: string, scope: object, policy: string) {
    this.#scope = scope;
    this.#policy = policy;
    const { JAVA_HOME, JVM_ARGS } = process.env;
    const java = JAVA_HOME ? join(JAVA_HOME, 'bin', 'java') : 'java';
    this.#child = spawn(
      java,
      [...(JVM_ARGS ? [JVM_ARGS] : []), '-cp', join(tools, '..', 'lib', '*'), helper],
      { stdio: ['pipe', 'pipe', 'ignore'] },
    );
    this.#child.on('error', () => this.close());
    this.#child.stdin.on('error', () => this.close());
    this.#child.stdout.on('error', () => this.close());
    this.#child.once('close', () => this.#forget());
  }

  /** Source-file launch needs a JDK. Keep the CLI path available on a JRE. */
  public static async identity(): Promise<string | undefined> {
    const java = process.env.JAVA_HOME ? join(process.env.JAVA_HOME, 'bin', 'java') : 'java';
    try {
      const { stdout } = await promisify(execFile)(java, ['--list-modules'], { timeout: 10000 });
      if (!/^jdk\.compiler@/m.test(stdout)) return undefined;
      return createHash('sha256')
        .update(await readFile(helper))
        .digest('hex');
    } catch {
      return undefined;
    }
  }

  public static acquire(tools: string, scope: object, policy: string): JenaGraphProcess {
    const idle = this.#idle;
    if (idle) {
      idle.#forget();
      if (
        idle.#scope === scope &&
        idle.#policy === policy &&
        !idle.#child.killed &&
        idle.#child.exitCode === null &&
        !idle.#child.signalCode
      ) {
        idle.#child.ref();
        return idle;
      }
      idle.close();
    }
    return new JenaGraphProcess(tools, scope, policy);
  }

  public static release(scope: object): void {
    if (this.#idle && this.#idle.#scope === scope) this.#idle.close();
  }

  public get fingerprints(): ReadonlyMap<string, string> {
    return this.#previous;
  }

  /** Only a fully validated graph is eligible for the next update. */
  public park(delta: JenaGraphDelta): void {
    if (delta.counts.subjects > 1_048_576 || delta.counts.triples > 8_388_608) {
      this.close();
      return;
    }
    this.#previous = delta.fingerprints;
    JenaGraphProcess.#idle?.close();
    JenaGraphProcess.#idle = this;
    this.#timer = setTimeout(() => this.close(), 600_000).unref();
    // Closing the parent closes the request pipe. The helper exits on EOF.
    this.#child.unref();
    for (const stream of [this.#child.stdin, this.#child.stdout])
      if (stream instanceof Socket) stream.unref();
  }

  #forget(): void {
    clearTimeout(this.#timer);
    if (JenaGraphProcess.#idle === this) JenaGraphProcess.#idle = undefined;
  }

  public close(): void {
    this.#forget();
    this.#child.kill('SIGKILL');
  }

  public async validate(
    directory: string,
    delta: JenaGraphDelta,
    schema: readonly string[],
    queries: readonly string[],
    signal?: AbortSignal,
  ): Promise<GraphChecks> {
    const counts = delta.counts;
    const roster = (paths: readonly string[]) => paths.map((p) => basename(p)).join('\n');
    await writeFile(join(directory, 'counts'), counts.triples + ' ' + counts.retained);
    await writeFile(join(directory, 'schema'), roster(schema));
    await writeFile(join(directory, 'queries'), roster(queries));
    const reply = await this.#request(directory, signal);
    const ok = /^OK (\d+) (\d+) (\d+) (\d+) (\d+)$/.exec(reply);
    if (!ok || Number(ok[1]) !== counts.subjects || Number(ok[2]) !== queries.length) {
      if (reply === 'SHACL') throw new Error('SHACL rejected the canonical snapshot');
      const failed = /^SPARQL (\d+)$/.exec(reply);
      const query = failed && queries[Number(failed[1])];
      if (query)
        throw new Error(
          'SPARQL integrity check rejected the canonical snapshot (' + basename(query) + ')',
        );
      throw new Error('Incomplete Jena validation report');
    }
    return {
      ...counts,
      warm: this.#previous.size > 0,
      queries: queries.length,
      loadMs: Number(ok[3]) / 1e6,
      shaclMs: Number(ok[4]) / 1e6,
      queryMs: Number(ok[5]) / 1e6,
    };
  }

  async #request(directory: string, signal?: AbortSignal): Promise<string> {
    signal?.throwIfAborted();
    const child = this.#child;
    if (child.killed || child.exitCode !== null || child.signalCode)
      throw new Error('Jena graph process is unavailable');
    return await new Promise<string>((resolve, reject) => {
      let response = '';
      const finish = () => {
        child.off('close', failed);
        child.stdout.off('data', read);
        signal?.removeEventListener('abort', failed);
      };
      const failed = () => {
        finish();
        reject(new Error('Jena graph validation did not complete'));
      };
      const read = (part: Buffer) => {
        response += part.toString('utf8');
        if (response.length > 256) return failed();
        if (response.endsWith('\n')) {
          finish();
          resolve(response.trimEnd());
        }
      };
      child.once('close', failed);
      child.stdout.on('data', read);
      signal?.addEventListener('abort', failed, { once: true });
      child.stdin.write(Buffer.from(directory).toString('base64') + '\n');
    });
  }
}
