import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { Json } from './model';

/** Hashes JSON configuration by effective values, including fractional policy thresholds. */
export class Fingerprint {
  public static json(value: unknown): string {
    const document: unknown = JSON.parse(JSON.stringify(value));
    return this.bytes(JSON.stringify(Fingerprint.#order(z.json().parse(document))));
  }

  public static bytes(value: string | Uint8Array): string {
    return createHash('sha256').update(value).digest('hex');
  }

  static #order(value: Json): Json {
    if (value === null || typeof value !== 'object') return value;
    if (Array.isArray(value)) return value.map((child) => Fingerprint.#order(child));
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .flatMap((key) => {
          const entry = value[key];
          return entry === undefined ? [] : [[key, Fingerprint.#order(entry)]];
        }),
    );
  }
}
