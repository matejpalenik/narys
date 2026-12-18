const sh = 'http://www.w3.org/ns/shacl#';
const rdfType = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
const subclass = 'http://www.w3.org/2000/01/rdf-schema#subClassOf';
const selectors = new Set([sh + 'targetClass', sh + 'targetSubjectsOf', sh + 'targetObjectsOf']);
const comparisons = new Set([
  sh + 'equals',
  sh + 'disjoint',
  sh + 'lessThan',
  sh + 'lessThanOrEquals',
]);
const lexical = new Set([
  sh + 'pattern',
  sh + 'minLength',
  sh + 'minInclusive',
  sh + 'maxInclusive',
]);
const local = new Set([sh + 'class', sh + 'nodeKind', sh + 'name', sh + 'message']);
const simple = new Set([
  ...local,
  ...lexical,
  sh + 'datatype',
  sh + 'in',
  sh + 'minCount',
  sh + 'maxCount',
  sh + 'hasValue',
]);

type Triple = { subject: string; predicate: string; object: string; text: string };
type Graph = Map<string, Triple[]>;
type Path = { predicate: string; inverse: boolean; lexical: boolean };

/**
 * Compiles the reviewed SHACL Core subset from RIOT's normalized N-Triples.
 * Only target declarations can be removed. Jena owns every constraint and
 * the complete data graph, including for unsupported and nested shapes.
 */
export class JenaShapePlan {
  public static readonly type = rdfType;
  public static readonly subclass = subclass;
  readonly #targets = new Map<string, Set<string>>();
  readonly #reads = new Set<string>();
  readonly #lexical = new Set<string>();
  readonly #declarations = new Map<string, string[]>();
  readonly #retained: string[] = [];
  #global = 0;

  private constructor() {}

  public static compile(shapes: string, ontology: string): JenaShapePlan | undefined {
    // The audited rules never inspect their own target declarations or name a record.
    if (
      [shapes, ontology].some((text) => text.includes('urn:narys:sir:record:')) ||
      shapes.includes('$shapesGraph')
    )
      return undefined;
    const graph = this.#rows(shapes);
    const schema = this.#rows(ontology);
    if (!graph || !schema) return undefined;
    const plan = new JenaShapePlan();
    for (const [name, rows] of graph) {
      const targets = rows.filter((t) => selectors.has(t.predicate));
      if (targets.length && plan.#install(name, rows, targets, graph)) {
        plan.#declarations.set(
          name,
          targets.map((t) => t.text),
        );
        for (const row of rows) if (!selectors.has(row.predicate)) plan.#retained.push(row.text);
      } else {
        if (targets.length) plan.#global++;
        for (const row of rows) plan.#retained.push(row.text);
      }
    }
    if (!plan.#declarations.size || !plan.#includeSubclasses(schema)) return undefined;
    return plan;
  }

  public get selectors(): ReadonlyMap<string, ReadonlySet<string>> {
    return this.#targets;
  }
  public get reads(): ReadonlySet<string> {
    return this.#reads;
  }
  public get lexical(): ReadonlySet<string> {
    return this.#lexical;
  }
  public get globalShapes(): number {
    return this.#global;
  }

  /** Without a complete replacement set a shape always keeps its original selectors. */
  public retarget(replacements: ReadonlyMap<string, readonly string[]>): string {
    const lines = [...this.#retained];
    for (const [name, declarations] of this.#declarations) {
      const dirty = replacements.get(name);
      if (!dirty) lines.push(...declarations);
      else
        for (const subject of dirty)
          lines.push(name + ' <' + sh + 'targetNode> <' + subject + '> .');
    }
    return lines.join('\n') + '\n';
  }

  // RIOT has already parsed the pinned Turtle. Keep literals and blank nodes
  // verbatim. Any unfamiliar statement layout disables the whole optimization.
  static #rows(text: string): Graph | undefined {
    const rows: Graph = new Map();
    for (const line of text.split(/\r?\n/)) {
      if (!line) continue;
      const match = /^(\S+) <([^ >]+)> (.+) \.$/.exec(line);
      const [, subject, predicate, object] = match ?? [];
      if (!subject || !predicate || !object) return undefined;
      const list = rows.get(subject) ?? [];
      list.push({ subject, predicate, object, text: line });
      rows.set(subject, list);
    }
    return rows;
  }

  #install(name: string, rows: Triple[], targets: Triple[], graph: Graph): boolean {
    if (
      !name.startsWith('<') ||
      !rows.some((t) => t.predicate === rdfType && t.object === '<' + sh + 'NodeShape>')
    )
      return false;
    if (!targets.every((t) => /^<urn:uuid:[a-zA-Z0-9-]+>$/.test(t.object))) return false;
    const reads: Path[] = [];
    for (const { predicate, object } of rows) {
      if (predicate === rdfType || selectors.has(predicate) || local.has(predicate)) continue;
      if (predicate !== sh + 'property') return false;
      const property = graph.get(object);
      if (!property || !JenaShapePlan.#property(property, graph, reads)) return false;
    }
    for (const { predicate, object } of targets) {
      // Type keys keep angle brackets. Property keys never have them.
      const key =
        predicate === sh + 'targetClass'
          ? object
          : (predicate === sh + 'targetObjectsOf' ? '^' : '') + object.slice(1, -1);
      const rules = this.#targets.get(key) ?? new Set<string>();
      rules.add(name);
      this.#targets.set(key, rules);
      if (predicate !== sh + 'targetClass') this.#reads.add(key);
    }
    for (const path of reads) {
      const key = (path.inverse ? '^' : '') + path.predicate;
      this.#reads.add(key);
      if (path.lexical) this.#lexical.add(key);
    }
    return true;
  }

  static #property(rows: Triple[], graph: Graph, reads: Path[]): boolean {
    const paths = rows.filter((t) => t.predicate === sh + 'path');
    let iri = paths[0]?.object;
    if (paths.length !== 1 || !iri) return false;
    const inverse = iri.startsWith('_:');
    if (inverse) {
      const path = graph.get(iri);
      if (path?.length !== 1 || path[0]?.predicate !== sh + 'inversePath') return false;
      iri = path[0].object;
    }
    if (!/^<urn:uuid:[a-zA-Z0-9-]+>$/.test(iri)) return false;
    let exact = false;
    for (const { predicate, object } of rows) {
      if (predicate === rdfType || predicate === sh + 'path') continue;
      if (comparisons.has(predicate)) {
        if (!/^<urn:uuid:[a-zA-Z0-9-]+>$/.test(object)) return false;
        reads.push({ predicate: object.slice(1, -1), inverse: false, lexical: true });
        exact = true;
      } else if (!simple.has(predicate)) return false;
      if (lexical.has(predicate)) exact = true;
    }
    reads.push({ predicate: iri.slice(1, -1), inverse, lexical: exact });
    return true;
  }

  // targetClass includes indirect instances. The ontology is immutable in this
  // scope. If it has focus nodes of its own, retain the original graph instead.
  #includeSubclasses(schema: Graph): boolean {
    const children = new Map<string, string[]>();
    for (const rows of schema.values())
      for (const t of rows) {
        if (t.predicate !== subclass) continue;
        if (!t.subject.startsWith('<') || !t.object.startsWith('<')) return false;
        const list = children.get(t.object) ?? [];
        list.push(t.subject);
        children.set(t.object, list);
      }
    const queue = [...this.#targets.keys()];
    for (const parent of queue) {
      for (const child of children.get(parent) ?? []) {
        const set = this.#targets.get(child) ?? new Set<string>();
        const size = set.size;
        for (const name of this.#targets.get(parent) ?? []) set.add(name);
        if (size !== set.size) {
          this.#targets.set(child, set);
          queue.push(child);
        }
      }
    }
    for (const rows of schema.values())
      for (const t of rows) {
        if (
          (t.predicate === rdfType && this.#targets.has(t.object)) ||
          this.#targets.has(t.predicate) ||
          this.#targets.has('^' + t.predicate)
        )
          return false;
      }
    return true;
  }
}
