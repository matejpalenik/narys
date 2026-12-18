import { isProxy } from 'node:util/types';
import type { FactProvenance } from '@narys/semantic-model';
import type Ajv2020 from 'ajv/dist/2020.js';

/** Evaluates JSON Schema array uniqueness without pairwise comparison of objects. */
export class JsonSchemaUniqueItems {
  private constructor() {}

  /** Uses JSON value equality, including ordered arrays and unordered object properties. */
  public static register(ajv: Ajv2020): void {
    ajv.removeKeyword('uniqueItems');
    ajv.addKeyword({
      keyword: 'uniqueItems',
      type: 'array',
      schemaType: 'boolean',
      errors: false,
      validate: (enabled: boolean, value: readonly unknown[]): boolean => {
        if (!enabled) return true;
        // Equal objects must share the same subject. Partition before computing full keys
        // so the uniqueness check need not retain the serialized graph.
        if (value.length < 16_384) return JsonSchemaUniqueItems.#unique(value);
        const groups = new Map<unknown, unknown[]>();
        for (const item of value) {
          let key: unknown;
          if (item !== null && typeof item === 'object' && !Array.isArray(item)) {
            // A Proxy can disagree about its own keys, descriptors and property values.
            if (isProxy(item)) return JsonSchemaUniqueItems.#unique(value);
            for (const field of ['subjectId', 'id']) {
              const descriptor = Object.getOwnPropertyDescriptor(item, field);
              if (!descriptor?.enumerable) continue;
              if (!('value' in descriptor)) return JsonSchemaUniqueItems.#unique(value);
              key = descriptor.value;
              break;
            }
          }
          const partition = typeof key === 'string' ? key : undefined;
          const group = groups.get(partition) ?? [];
          group.push(item);
          groups.set(partition, group);
        }
        for (const group of groups.values())
          if (group.length > 1 && !JsonSchemaUniqueItems.#unique(group)) return false;
        return true;
      },
    });
  }

  /** Equal facts must have the same subject, predicate and primitive value. Only a
   * collision needs the complete JSON key, including datatype and support. */
  public static uniqueFacts(facts: readonly FactProvenance[]): boolean {
    const groups = new Map<string, FactProvenance[]>();
    for (const fact of facts) {
      if (!fact || !fact.object) return false;
      const group = groups.get(fact.subjectId);
      if (group) group.push(fact);
      else groups.set(fact.subjectId, [fact]);
    }
    for (const group of groups.values()) {
      if (group.length > 32) {
        if (!this.#unique(group)) return false;
        continue;
      }
      for (const [i, a] of group.entries()) {
        for (let j = 0; j < i; j++) {
          const b = group[j];
          if (
            b &&
            b.predicateIri === a.predicateIri &&
            b.object.value === a.object.value &&
            this.#key(b) === this.#key(a)
          )
            return false;
        }
      }
    }
    return true;
  }

  static #unique(items: readonly unknown[]): boolean {
    const values = new Set<string>();
    for (const item of items) {
      const key = this.#key(item);
      if (values.has(key)) return false;
      values.add(key);
    }
    return true;
  }

  static #key(value: unknown): string {
    if (typeof value === 'number') return String(value);
    if (Array.isArray(value)) {
      return `[${value.map((item: unknown) => JsonSchemaUniqueItems.#key(item)).join(',')}]`;
    }
    if (value !== null && typeof value === 'object') {
      const properties = Object.keys(value).sort();
      const data = value as Readonly<Record<string, unknown>>;
      return `{${properties.map((key) => `${JSON.stringify(key)}:${JsonSchemaUniqueItems.#key(data[key])}`).join(',')}}`;
    }
    return JSON.stringify(value);
  }
}
