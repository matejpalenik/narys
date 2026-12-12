import type { ValidateFunction } from 'ajv';

type InvalidDocument = (path?: string) => Error;

/** Owns decoded JSON so callers cannot mutate a value after it has passed verification. */
export class WireDocument {
  static readonly #owned: WeakSet<object> = new WeakSet();

  private constructor() {}

  public static read<Value extends object>(
    check: ValidateFunction<Value>,
    value: unknown,
    invalid: InvalidDocument,
  ): Value {
    const copy = WireDocument.copy(value, invalid);
    if (!check(copy)) throw invalid(check.errors?.[0]?.instancePath);
    return WireDocument.freeze(copy);
  }

  /** Copies before validation so the checked values are the ones returned to consumers. */
  public static copy(value: unknown, invalid: InvalidDocument): unknown {
    if (typeof value === 'object' && value !== null && WireDocument.#owned.has(value)) {
      return value;
    }
    try {
      return structuredClone(value);
    } catch (error) {
      if (error instanceof DOMException && error.name === 'DataCloneError') throw invalid();
      throw error;
    }
  }

  /** Freezes a validated copy and recognizes it if another decoder checks it again. */
  public static freeze<Value extends object>(copy: Value): Value {
    WireDocument.#freezeTree(copy);
    WireDocument.#owned.add(copy);
    return copy;
  }

  static #freezeTree(value: unknown): void {
    if (typeof value !== 'object' || value === null || Object.isFrozen(value)) return;
    Object.freeze(value);
    for (const child of Object.values(value)) WireDocument.#freezeTree(child);
  }
}
