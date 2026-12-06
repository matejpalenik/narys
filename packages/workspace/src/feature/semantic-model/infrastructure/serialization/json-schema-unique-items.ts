import type Ajv2020 from 'ajv/dist/2020.js';

/** Evaluates JSON Schema array uniqueness without pairwise comparison of objects. */
export class JsonSchemaUniqueItems {
  private constructor() {}

  /** Uses JSON value equality, including ordered arrays and unordered object properties. */
  static register(ajv: Ajv2020): void {
    ajv.removeKeyword('uniqueItems');
    ajv.addKeyword({
      keyword: 'uniqueItems',
      type: 'array',
      schemaType: 'boolean',
      errors: false,
      validate: (enabled: boolean, value: readonly unknown[]): boolean => {
        if (!enabled) return true;
        const values = new Set<string>();
        for (const item of value) {
          const key = this.key(item);
          if (values.has(key)) return false;
          values.add(key);
        }
        return true;
      },
    });
  }

  private static key(value: unknown): string {
    if (typeof value === 'number') return String(value);
    if (Array.isArray(value)) {
      return `[${value.map((item: unknown) => this.key(item)).join(',')}]`;
    }
    if (value !== null && typeof value === 'object') {
      const properties = Object.keys(value).sort();
      const data = value as Readonly<Record<string, unknown>>;
      return `{${properties.map((key) => `${JSON.stringify(key)}:${this.key(data[key])}`).join(',')}}`;
    }
    return JSON.stringify(value);
  }
}
