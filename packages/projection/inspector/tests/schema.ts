import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { InspectorSchemaGate } from '../src/schema-gate.ts';
type Case = Readonly<{
  name: string;
  schema: 'request' | 'response';
  valid: boolean;
  value: unknown;
}>;
class SchemaCases {
  public static run(): void {
    const dir = fileURLToPath(new URL('../', import.meta.url));
    const read = (p: string) => JSON.parse(readFileSync(resolve(dir, p), 'utf8'));
    const fixtures = read('fixtures/inspector-cases.json');
    const cases: Case[] = [];
    for (const [name, value] of Object.entries(fixtures)) {
      const f = value as { request: unknown; response: unknown };
      cases.push(
        { name: `${name} request`, schema: 'request', valid: true, value: f.request },
        { name: `${name} response`, schema: 'response', valid: true, value: f.response },
      );
    }
    const a = fixtures['save-overview'],
      b = fixtures['claim-source'],
      p = fixtures['save-assertions'],
      s = fixtures['claim-support'],
      e = fixtures['continue-edge'];
    const reject = (name: string, schema: Case['schema'], value: unknown) =>
      cases.push({ name, schema, valid: false, value });
    reject('latest is not a snapshot identity', 'request', { ...a.request, snapshotId: 'latest' });
    reject('node selection cannot use a record identifier', 'request', {
      ...a.request,
      selection: { kind: 'node', id: a.response.data.primary.id },
    });
    reject('unknown inspector section', 'request', { ...a.request, section: 'all' });
    reject('reject caller supplied path', 'request', { ...b.request, path: '/etc/passwd' });
    reject('reject caller supplied revision', 'request', { ...b.request, revision: 'main' });
    reject('support citation needs assertion and support', 'request', {
      ...b.request,
      citation: { kind: 'support', supportId: b.request.citation.supportId },
    });
    reject('page is bounded', 'request', { ...p.request, page: { offset: 0, limit: 65 } });
    reject('negative page offset', 'request', { ...p.request, page: { offset: -1, limit: 1 } });
    reject('unregistered semantic status', 'response', {
      ...a.response,
      data: {
        ...a.response.data,
        roles: a.response.data.roles.map((r: Record<string, unknown>) => ({
          ...r,
          basis: 'proven',
        })),
      },
    });
    reject('unknown resolution', 'response', {
      ...a.response,
      data: { ...a.response.data, detail: { ...a.response.data.detail, resolution: 'guessed' } },
    });
    reject('unavailable source cannot carry excerpt', 'response', {
      ...b.response,
      data: { ...b.response.data, status: 'unavailable' },
    });
    reject('verified source requires excerpt', 'response', {
      ...b.response,
      data: { status: 'verified', location: b.response.data.location },
    });
    reject('excessive excerpt', 'response', {
      ...b.response,
      data: { ...b.response.data, excerpt: 'x'.repeat(4097) },
    });
    reject('unregistered support basis', 'response', {
      ...s.response,
      page: {
        ...s.response.page,
        entries: s.response.page.entries.map((r: Record<string, unknown>) => ({
          ...r,
          basis: 'verified-by-agent',
        })),
      },
    });
    reject('unsupported transition kind', 'response', {
      ...e.response,
      data: {
        ...e.response.data,
        detail: {
          ...e.response.data.detail,
          qualifier: { ...e.response.data.detail.qualifier, transitionKind: 'teleport' },
        },
      },
    });
    reject('geometry cannot enter inspector contract', 'response', {
      ...a.response,
      data: { ...a.response.data, position: { x: 1, y: 2 } },
    });
    if (process.argv.includes('--emit-cases')) {
      console.log(JSON.stringify(cases));
      return;
    }
    const gate = new InspectorSchemaGate();
    for (const c of cases) {
      const issues = c.schema === 'request' ? gate.request(c.value) : gate.response(c.value);
      assert.equal(issues.length === 0, c.valid, `${c.name}: ${JSON.stringify(issues)}`);
      console.log(`PASS ${c.name}`);
    }
    console.log(`PASS ${cases.length} shape cases`);
  }
}
SchemaCases.run();
