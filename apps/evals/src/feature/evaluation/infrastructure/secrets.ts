import { z } from 'zod';
import type { Json } from '../domain/model';

const credential =
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----|\b(?:sk-(?:proj-)?[A-Za-z0-9_-]{16,}|(?:gh[pousr]_|github_pat_)[A-Za-z0-9_]{12,})\b/gu;

/** Filters configured credentials and common credential formats at local I/O boundaries. */
export class Secrets {
  private readonly values: readonly string[];

  constructor(environment: NodeJS.ProcessEnv) {
    this.values = [
      ...new Set(
        Object.entries(environment).flatMap(([name, value]) =>
          /(?:KEY|TOKEN|PASSWORD|SECRET|CREDENTIAL)$/iu.test(name) &&
          value !== undefined &&
          value.length >= 6
            ? [value]
            : [],
        ),
      ),
    ].sort((a, b) => b.length - a.length);
  }

  text(value: string): string {
    for (const secret of this.values) value = value.replaceAll(secret, '[REDACTED]');
    return value.replace(credential, '[REDACTED]');
  }

  document(text: string): string {
    try {
      const decoded: unknown = JSON.parse(text);
      const redacted = this.json(decoded);
      if (JSON.stringify(decoded) !== JSON.stringify(redacted)) return JSON.stringify(redacted);
    } catch {
      return this.text(text);
    }
    return this.text(text);
  }

  json(value: unknown): Json {
    const document: unknown = JSON.parse(JSON.stringify(value));
    return this.redact(z.json().parse(document));
  }

  private redact(value: Json): Json {
    if (typeof value === 'string') return this.text(value);
    if (Array.isArray(value)) return value.map((entry) => this.redact(entry));
    if (value !== null && typeof value === 'object')
      return Object.fromEntries(
        Object.entries(value).map(([key, member]) => [this.text(key), this.redact(member)]),
      );
    return value;
  }
}
