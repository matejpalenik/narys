import { spawn } from 'node:child_process';
import { mkdtemp, open, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, isAbsolute, join, relative, resolve } from 'node:path';
import type { Snapshot } from '@narys/semantic-model';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import mapping from '@narys/semantic-model/admission-mapping.json';
import {
  type SirRdfStatement,
  SirRdfStatements,
} from '@narys/semantic-model/domain/sir-rdf-statements';

/** An immutable asset from the locally authorized ontology release. */
export interface PinnedOntologyAsset {
  readonly path: string;
  readonly sha256: string;
}

/** The authored semantic and instance-validation assets for one selected ontology. */
export interface PinnedOntologyModule {
  readonly graph: PinnedOntologyAsset;
  readonly shapes: PinnedOntologyAsset;
  readonly integrity: readonly PinnedOntologyAsset[];
}

/** A required ontology check rejected the candidate or could not run. */
export class SirOntologyError extends Error {
  public constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'SirOntologyError';
  }
}

/** Runs pinned RDF, SHACL and SPARQL checks through the adopted offline Apache Jena toolchain. */
export class JenaSirOntology {
  readonly #modules: ReadonlyMap<string, PinnedOntologyModule>;
  readonly #tools: string;
  readonly #assets: string;
  readonly #signal: AbortSignal | undefined;

  public constructor(
    tools: string,
    assets: string,
    modules: Readonly<
      Partial<Record<Snapshot['ontology']['modules'][number], PinnedOntologyModule>>
    >,
    signal?: AbortSignal,
  ) {
    this.#tools = tools;
    this.#assets = assets;
    this.#signal = signal;

    this.#modules = new Map(Object.entries(structuredClone(modules)));
  }

  /** Checks each selected module and the foundation's mandatory relationship integrity query. */
  public async verify(
    ontology: Snapshot['ontology'],
    asserted: readonly SirRdfStatement[],
  ): Promise<void> {
    const root = await realpath(this.#assets);
    const workspace = await mkdtemp(join(tmpdir(), 'narys-sir-ontology-'));
    try {
      await this.#validate(workspace, root, ontology, asserted);
    } finally {
      await rm(workspace, { recursive: true, force: true });
    }
  }

  async #validate(
    workspace: string,
    root: string,
    ontology: Snapshot['ontology'],
    asserted: readonly SirRdfStatement[],
  ): Promise<void> {
    if (
      ontology.federationSha256 !== mapping.pins.federationSha256 ||
      ontology.coreMappingSha256 !== mapping.pins.coreMappingSha256 ||
      ontology.extensionRegistrySha256 !== mapping.pins.extensionRegistrySha256 ||
      !ontology.modules.includes('software')
    ) {
      throw new SirOntologyError('Snapshot does not identify the pinned ontology federation');
    }
    const canonical = SirRdfStatements.closure(asserted);
    const instance = join(workspace, 'snapshot.nt');
    await writeFile(instance, canonical.map((statement) => this.#serialize(statement)).join('\n'));
    const graphs: string[] = [instance];
    const shapes: string[] = [];
    const queries: string[] = [];
    for (const name of ontology.modules) {
      const inputs = this.#modules.get(name);
      if (inputs === undefined || (name === 'software' && inputs.integrity.length === 0)) {
        throw new SirOntologyError(`Missing validation pins for ontology ${name}`);
      }
      graphs.push(await this.#stage(root, workspace, name, inputs.graph));
      shapes.push(await this.#stage(root, workspace, name, inputs.shapes));
      for (const query of inputs.integrity)
        queries.push(await this.#stage(root, workspace, name, query));
    }
    const dataGraph = join(workspace, 'data.ttl');
    const shapeGraph = join(workspace, 'shapes.ttl');
    const report = join(workspace, 'report.ttl');
    await this.#run('riot', ['--output=TTL', ...graphs], dataGraph);
    await this.#run('riot', ['--output=TTL', ...shapes], shapeGraph);
    await this.#run('shacl', ['validate', '--shapes', shapeGraph, '--data', dataGraph], report);
    const conforms = join(workspace, 'conforms.rq');
    await writeFile(
      conforms,
      `PREFIX sh: <http://www.w3.org/ns/shacl#>
ASK {
  ?report a sh:ValidationReport ; sh:conforms true .
  FILTER NOT EXISTS { ?other a sh:ValidationReport ; sh:conforms false }
}
`,
    );
    const shacl = await this.#query(workspace, report, conforms);
    if (!('boolean' in shacl) || shacl.boolean !== true) {
      throw new SirOntologyError('SHACL rejected the canonical snapshot');
    }
    for (const query of queries) {
      const result = await this.#query(workspace, dataGraph, query);
      const results = 'results' in result ? result.results : undefined;
      if (
        typeof results !== 'object' ||
        results === null ||
        !('bindings' in results) ||
        !Array.isArray(results.bindings) ||
        results.bindings.length > 0
      ) {
        throw new SirOntologyError(
          `SPARQL integrity check rejected the canonical snapshot (${basename(query)})`,
        );
      }
    }
  }

  async #stage(
    root: string,
    workspace: string,
    module: string,
    asset: PinnedOntologyAsset,
  ): Promise<string> {
    const path = await realpath(resolve(root, asset.path)).catch((cause: unknown) => {
      throw new SirOntologyError(`Pinned ontology input is unavailable (${asset.path})`, { cause });
    });
    const within = relative(root, path);
    if (isAbsolute(within) || within.split(/[\\/]/)[0] === '..') {
      throw new SirOntologyError('Pinned ontology input is outside the release directory');
    }
    const contents = await readFile(path);
    if (CanonicalIdentity.sha256(contents) !== asset.sha256) {
      throw new SirOntologyError(`Ontology input digest mismatch (${asset.path})`);
    }
    const staged = join(workspace, `${module}-${basename(path)}`);
    await writeFile(staged, contents, { flag: 'wx' });
    return staged;
  }

  async #query(workspace: string, data: string, query: string): Promise<object> {
    const output = join(workspace, 'query.json');
    await this.#run('sparql', ['--data', data, '--query', query, '--results=JSON'], output);
    const parsed: unknown = JSON.parse(await readFile(output, 'utf8'));
    if (typeof parsed !== 'object' || parsed === null)
      throw new SirOntologyError('Invalid SPARQL result');
    return parsed;
  }

  async #run(
    tool: 'riot' | 'shacl' | 'sparql',
    args: readonly string[],
    output: string,
  ): Promise<void> {
    const file = await open(output, 'w');
    try {
      await new Promise<void>((complete, fail) => {
        const child = spawn(resolve(this.#tools, tool), args, {
          stdio: ['ignore', file.fd, 'ignore'],
          ...(this.#signal === undefined ? {} : { signal: this.#signal }),
        });
        child.once('error', (cause) =>
          fail(new SirOntologyError(`Pinned ontology tool ${tool} is unavailable`, { cause })),
        );
        child.once('close', (status) => {
          if (status === 0) complete();
          else
            fail(
              new SirOntologyError(`Pinned ontology tool ${tool} failed (${status ?? 'signal'})`),
            );
        });
      });
    } finally {
      await file.close();
    }
  }

  #serialize({ subject, predicate, object }: SirRdfStatement): string {
    const value =
      object.kind === 'iri'
        ? this.#iri(object.value)
        : `${JSON.stringify(String(object.value))}^^${this.#iri(object.datatype)}`;
    return `${this.#iri(subject)} ${this.#iri(predicate)} ${value} .`;
  }

  #iri(value: string): string {
    if (!/^[a-z][a-z0-9+.-]*:/i.test(value) || /[\s\p{Cc}<>"{}|^`\\]/u.test(value)) {
      throw new SirOntologyError('Invalid RDF identifier in the canonical snapshot');
    }
    return `<${value}>`;
  }
}
