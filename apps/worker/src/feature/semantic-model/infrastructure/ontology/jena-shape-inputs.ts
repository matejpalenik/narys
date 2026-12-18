import { hash } from 'node:crypto';
import { JenaShapePlan } from './jena-shape-plan';

type Focus = { types: string[]; edges: string[] };
type Selection = { hits: number; misses: number; dirty: string[] };
type ShapeChecks = {
  readonly evaluated: number;
  readonly reused: number;
  readonly retargetedShapes: number;
  readonly globalShapes: number;
};
export type ShapeResult = {
  readonly graph?: string;
  readonly receipts: ReadonlySet<string>;
  readonly checks: ShapeChecks;
};

// Bounds limit the optimization only. On exhaustion use the original targets.
const maxReceipts = 262144;
const maxExplicitTargets = 65536;
const record = /^urn:narys:sir:record:[0-9a-f]{64}$/;

/** One transient index over the same closed statements streamed into RIOT. */
export class JenaShapeInputs {
  readonly #plan: JenaShapePlan;
  readonly #focus = new Map<string, Focus>();
  #disabled = false;
  #edges = 0;

  public constructor(plan: JenaShapePlan) {
    this.#plan = plan;
  }

  public add(subject: string, predicate: string, term: string): void {
    if (this.#disabled) return;
    const type = predicate === JenaShapePlan.type;
    const direct = this.#plan.reads.has(predicate);
    const inverse = this.#plan.reads.has('^' + predicate);
    if (
      predicate === JenaShapePlan.subclass ||
      this.#focus.size > 1_048_576 ||
      this.#edges > 8_388_608
    ) {
      this.#disable();
      return;
    }
    if (!type && !direct && !inverse) return;
    if (!record.test(subject) || (type && !term.startsWith('<urn:uuid:'))) {
      this.#disable();
      return;
    }
    if (type) this.#get(subject).types.push(term);
    if (direct) this.#get(subject).edges.push(predicate, term);
    if (inverse) {
      const target = term.slice(1, -1);
      if (!term.startsWith('<') || !record.test(target)) {
        this.#disable();
        return;
      }
      this.#get(target).edges.push('^' + predicate, '<' + subject + '>');
    }
    this.#edges++;
  }

  public finish(previous?: ReadonlySet<string>): ShapeResult | undefined {
    if (this.#disabled) return undefined;
    const receipts = new Set<string>();
    const selections = new Map<string, Selection>();
    let pending = 0;
    for (const [id, focus] of this.#focus) {
      const shapes = new Set<string>();
      for (const type of focus.types) this.#collect(type, shapes);
      for (let i = 0; i < focus.edges.length; i += 2) {
        const key = focus.edges[i];
        if (key !== undefined) this.#collect(key, shapes);
      }
      if (!shapes.size) continue;
      const key = this.#key(id, focus);
      const hit = key !== undefined && previous?.has(key);
      if (key !== undefined && receipts.size < maxReceipts) receipts.add(key);
      for (const name of shapes) {
        let s = selections.get(name);
        if (!s) {
          s = { hits: 0, misses: 0, dirty: [] };
          selections.set(name, s);
        }
        if (hit) s.hits++;
        else {
          s.misses++;
          if (previous && pending < maxExplicitTargets) {
            s.dirty.push(id);
            pending++;
          }
        }
      }
    }
    this.#focus.clear();
    const replacements = new Map<string, string[]>();
    let evaluated = 0,
      reused = 0;
    for (const [name, s] of selections) {
      if (s.hits > 0 && s.dirty.length === s.misses) {
        replacements.set(name, s.dirty);
        reused += s.hits;
        evaluated += s.misses;
      } else evaluated += s.hits + s.misses;
    }
    return {
      receipts,
      checks: {
        evaluated,
        reused,
        retargetedShapes: replacements.size,
        globalShapes: this.#plan.globalShapes,
      },
      ...(replacements.size ? { graph: this.#plan.retarget(replacements) } : {}),
    };
  }

  #get(iri: string): Focus {
    let focus = this.#focus.get(iri);
    if (!focus) {
      focus = { types: [], edges: [] };
      this.#focus.set(iri, focus);
    }
    return focus;
  }

  #disable(): void {
    this.#disabled = true;
    this.#focus.clear();
  }

  #collect(key: string, shapes: Set<string>): void {
    const targets = this.#plan.selectors.get(key);
    if (targets) for (const name of targets) shapes.add(name);
  }

  /**
   * All applicable selectors and all values of every read property are bound
   * together. Local names preserve aliasing, including self links. A linked
   * record contributes its complete type set, even if it is now missing.
   */
  #key(id: string, focus: Focus): string | undefined {
    if (focus.edges.length > 256 || focus.types.length > 256) return undefined;
    const terms: (string | string[] | number)[] = [focus.types];
    const names = ['<' + id + '>'];
    for (let i = 0; i < focus.edges.length; i += 2) {
      const predicate = focus.edges[i];
      const term = focus.edges[i + 1];
      if (predicate === undefined || term === undefined) return undefined;
      terms.push(predicate);
      if (!term.startsWith('<urn:narys:sir:record:')) {
        terms.push(term);
        continue;
      }
      const target = term.slice(1, -1);
      if (!record.test(target) || this.#plan.lexical.has(predicate)) return undefined;
      let index = names.indexOf(term);
      if (index === -1) index = names.push(term) - 1;
      const types = this.#focus.get(target)?.types ?? [];
      if (types.length > 256) return undefined;
      terms.push(index, types);
    }
    return hash('sha256', JSON.stringify(terms), 'base64');
  }
}
