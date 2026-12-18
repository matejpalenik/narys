import federation from '@narys/ontology/federation.json' with { type: 'json' };
import { additionalShapes } from './pinned-ontology-shapes';
import { JenaGraphDelta, type OntologyGraph } from './jena-graph-delta';
import { JenaGraphProcess, type GraphChecks } from './jena-graph-process';
import { JenaShapePlan } from './jena-shape-plan';
import { JenaShapeInputs, type ShapeResult } from './jena-shape-inputs';
import { JenaQueryInputs } from './jena-query-inputs';
import { JenaRuntimeIdentity } from './jena-runtime-identity';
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

/** Allocate a separate key per authorized workspace and repository. It contains no result. */
export interface JenaValidationScope {
  readonly repository: string;
}

type ValidationReceipts = {
  readonly policy: string;
  readonly inputs: ReadonlyMap<string, string>;
  readonly plan: JenaShapePlan | undefined;
  readonly local: ReadonlySet<string> | undefined;
};

/** Runs pinned RDF, SHACL and SPARQL checks through the adopted offline Apache Jena toolchain. */
export class JenaSirOntology {
  static readonly #receipts = new WeakMap<JenaValidationScope, ValidationReceipts>();
  readonly #scope: JenaValidationScope | undefined;
  #graphChecks: GraphChecks | undefined;

  public get graphChecks() {
    return this.#graphChecks;
  }

  public static release(scope: JenaValidationScope): void {
    JenaGraphProcess.release(scope);
  }

  #checks: { readonly executed: readonly string[]; readonly reused: readonly string[] } | undefined;
  #shapeChecks:
    { readonly local?: ShapeResult['checks']; readonly validationMs: number } | undefined;
  public get shapeChecks() {
    return this.#shapeChecks;
  }

  public get checks() {
    return this.#checks;
  }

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
    scope?: JenaValidationScope,
  ) {
    this.#tools = tools;
    this.#assets = assets;
    this.#signal = signal;
    this.#scope = scope;

    this.#modules = new Map(Object.entries(structuredClone(modules)));
  }

  /** Consume the checked snapshot without retaining a second array of every assertion. */
  public async verifyGraph(graph: OntologyGraph): Promise<void> {
    await this.#verify(graph.ontology, graph);
  }

  /** Checks each selected module and the foundation's mandatory relationship integrity query. */
  public async verify(
    ontology: Snapshot['ontology'],
    asserted: readonly SirRdfStatement[],
  ): Promise<void> {
    await this.#verify(ontology, asserted);
  }

  async #verify(
    ontology: Snapshot['ontology'],
    input: readonly SirRdfStatement[] | OntologyGraph,
  ): Promise<void> {
    this.#graphChecks = undefined;
    this.#checks = undefined;
    this.#shapeChecks = undefined;
    this.#signal?.throwIfAborted();
    const root = await realpath(this.#assets);
    const workspace = await mkdtemp(join(tmpdir(), 'narys-sir-ontology-'));
    try {
      await this.#validate(workspace, root, ontology, input);
    } finally {
      await rm(workspace, { recursive: true, force: true });
    }
  }

  async #validate(
    workspace: string,
    root: string,
    ontology: Snapshot['ontology'],
    input: readonly SirRdfStatement[] | OntologyGraph,
  ): Promise<void> {
    if (
      ontology.federationSha256 !== mapping.pins.federationSha256 ||
      ontology.coreMappingSha256 !== mapping.pins.coreMappingSha256 ||
      ontology.extensionRegistrySha256 !== mapping.pins.extensionRegistrySha256 ||
      !ontology.modules.includes('software')
    ) {
      throw new SirOntologyError('Snapshot does not identify the pinned ontology federation');
    }
    const instance = join(workspace, 'snapshot.nt');

    const graphs: string[] = [instance];
    const shapes: string[] = [];
    const queries: { path: string; asset: PinnedOntologyAsset }[] = [];
    // Only the audited federation is known to have no named instance records.
    // A new release must qualify that premise again before applying the bijection.
    let reviewed: boolean =
      ontology.federationSha256 ===
      'cdb4075d0544fffdde0bcd83f6e0dc895059b194a909f17608ee581bc8b3700f';
    for (const name of ontology.modules) {
      const inputs = this.#modules.get(name);
      if (inputs === undefined || (name === 'software' && inputs.integrity.length === 0)) {
        throw new SirOntologyError(`Missing validation pins for ontology ${name}`);
      }
      const profile = federation.modules[name];
      const digest = 'shapesSha256' in profile ? profile.shapesSha256 : additionalShapes[name];
      if (inputs.graph.sha256 !== profile.authoredSha256 || inputs.shapes.sha256 !== digest)
        reviewed = false;
      graphs.push(await this.#stage(root, workspace, name, inputs.graph));
      shapes.push(await this.#stage(root, workspace, name, inputs.shapes));
      for (const query of inputs.integrity)
        queries.push({ path: await this.#stage(root, workspace, name, query), asset: query });
    }
    const scope = this.#scope;
    const runtime = scope && reviewed ? await JenaRuntimeIdentity.digest(this.#tools) : undefined;
    const helper = runtime && 'records' in input ? await JenaGraphProcess.identity() : undefined;
    const policy =
      runtime && scope
        ? CanonicalIdentity.sha256(
            CanonicalIdentity.serialize(
              [
                'jena-selection-v3-graph',
                helper ?? null,
                scope.repository,
                runtime,
                ontology,
                ontology.modules.map((name) => this.#modules.get(name)),
              ],
              'preserve',
            ),
          )
        : undefined;
    const prior = scope && JenaSirOntology.#receipts.get(scope);
    const plans = new Map<string, JenaQueryInputs>();
    if (policy) {
      for (const { path, asset } of queries) {
        const plan = JenaQueryInputs.compile(await readFile(path, 'utf8'));
        if (plan) plans.set(asset.sha256, plan);
      }
    }
    const matching = policy && prior?.policy === policy ? prior : undefined;
    const plan = matching
      ? matching.plan
      : policy
        ? await this.#compileShapes(workspace, shapes, graphs.slice(1))
        : undefined;
    const dependencies = plan ? new JenaShapeInputs(plan) : undefined;
    const observers: Pick<JenaQueryInputs, 'add'>[] = [...plans.values()];
    if (dependencies) observers.push(dependencies);
    const graph = 'records' in input ? input : undefined;
    const engine =
      graph && helper && policy && scope && plan
        ? JenaGraphProcess.acquire(this.#tools, scope, policy)
        : undefined;
    let parked = false;
    try {
      const delta = engine && graph ? new JenaGraphDelta(graph, engine.fingerprints) : undefined;
      if (delta && graph) {
        await delta.write(
          workspace,
          graph,
          (s) => JenaSirOntology.#term(s, observers),
          this.#signal,
        );
      } else {
        const statements =
          'records' in input ? JenaSirOntology.#subjects(input) : JenaSirOntology.#closure(input);
        await writeFile(instance, JenaSirOntology.nTriples(statements, observers));
      }
      const local = dependencies?.finish(matching?.local);
      const inputs = new Map<string, string>();
      for (const [id, plan] of plans) inputs.set(id, plan.digest());
      const executed: string[] = [],
        reused: string[] = [];
      const run: string[] = [];
      for (const { path: query, asset } of queries) {
        const current = inputs.get(asset.sha256);
        if (policy && matching && current && matching.inputs.get(asset.sha256) === current) {
          reused.push(asset.path);
          continue;
        }

        run.push(query);
        executed.push(asset.path);
      }

      const shapeGraph = join(workspace, 'shapes.ttl');
      if (local?.graph) await writeFile(shapeGraph, local.graph);
      else await this.#run('riot', ['--output=TTL', ...shapes], shapeGraph);
      let validationMs: number;
      let checks: GraphChecks | undefined;
      if (engine && delta) {
        try {
          checks = await engine.validate(workspace, delta, graphs.slice(1), run, this.#signal);
        } catch (cause) {
          this.#signal?.throwIfAborted();
          throw new SirOntologyError(
            cause instanceof Error ? cause.message : 'Jena graph failure',
            { cause },
          );
        }
        validationMs = checks.shaclMs;
      } else validationMs = await this.#cli(workspace, graphs, shapeGraph, run, !!plan);
      this.#signal?.throwIfAborted();
      // Never install a partial roster, including on failure after an earlier query passed.
      if (scope && policy)
        JenaSirOntology.#receipts.set(scope, { policy, inputs, plan, local: local?.receipts });
      this.#shapeChecks = { ...(local ? { local: local.checks } : {}), validationMs };
      this.#checks = { executed, reused };
      this.#graphChecks = checks;
      if (engine && delta) {
        engine.park(delta);
        parked = true;
      }
    } finally {
      if (!parked) engine?.close();
    }
  }

  async #cli(
    workspace: string,
    graphs: string[],
    shapeGraph: string,
    run: string[],
    binary: boolean,
  ): Promise<number> {
    const dataGraph = join(workspace, binary ? 'data.rt' : 'data.ttl');
    const report = join(workspace, 'report.ttl');
    await this.#run('riot', [binary ? '--output=RDFTHRIFT' : '--output=TTL', ...graphs], dataGraph);
    const started = performance.now();
    await this.#run('shacl', ['validate', '--shapes', shapeGraph, '--data', dataGraph], report);
    const validationMs = performance.now() - started;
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
    for (const query of run) {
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
    return validationMs;
  }

  static *#subjects(graph: OntologyGraph): Generator<SirRdfStatement> {
    for (const { statements } of SirRdfStatements.bySubject(graph))
      yield* SirRdfStatements.closure(statements);
  }

  async #compileShapes(
    workspace: string,
    shapes: string[],
    graphs: string[],
  ): Promise<JenaShapePlan | undefined> {
    const rules = join(workspace, 'rules.nt');
    const schema = join(workspace, 'classes.nt');
    await this.#run('riot', ['--output=NT', ...shapes], rules);
    await this.#run('riot', ['--output=NT', ...graphs], schema);
    return JenaShapePlan.compile(await readFile(rules, 'utf8'), await readFile(schema, 'utf8'));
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

  // Type and subproperty closure are subject-preserving. Jena validates the entire graph.
  static *#closure(asserted: readonly SirRdfStatement[]): Generator<SirRdfStatement> {
    let group: SirRdfStatement[] = [];
    for (const statement of asserted) {
      if (group.length > 0 && statement.subject !== group[0]?.subject) {
        yield* SirRdfStatements.closure(group);
        group = [];
      }
      group.push(statement);
    }
    yield* SirRdfStatements.closure(group);
  }

  /** Encodes complete statements in order. A repository graph can exceed the JS string limit. */
  public static *nTriples(
    statements: Iterable<SirRdfStatement>,
    plans: readonly Pick<JenaQueryInputs, 'add'>[] = [],
  ): Generator<string> {
    let chunk = '';
    let separator = '';
    for (const statement of statements) {
      const value = JenaSirOntology.#term(statement, plans);
      chunk +=
        separator +
        this.#iri(statement.subject) +
        ' ' +
        this.#iri(statement.predicate) +
        ' ' +
        value +
        ' .';
      separator = '\n';
      if (chunk.length >= 65_536) {
        yield chunk;
        chunk = '';
      }
    }
    if (chunk) yield chunk;
  }

  static #term(
    { subject, predicate, object }: SirRdfStatement,
    plans: readonly Pick<JenaQueryInputs, 'add'>[],
  ): string {
    const value =
      object.kind === 'iri'
        ? this.#iri(object.value)
        : `${JSON.stringify(String(object.value))}^^${this.#iri(object.datatype)}`;
    for (const plan of plans) plan.add(subject, predicate, value);
    return value;
  }

  static #iri(value: string): string {
    if (!/^[a-z][a-z0-9+.-]*:/i.test(value) || /[\s\p{Cc}<>"{}|^`\\]/u.test(value)) {
      throw new SirOntologyError('Invalid RDF identifier in the canonical snapshot');
    }
    return `<${value}>`;
  }
}
