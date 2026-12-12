import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RecordKinds } from '@narys/semantic-model/vocabulary';
import { Draft202012SchemaGate } from '../src/schema-gate.ts';

type Case = Readonly<{ name: string; schema: 'request' | 'scene'; valid: boolean; value: unknown }>;
class SchemaCases {
  public static run(): void {
    const dir = fileURLToPath(new URL('../', import.meta.url));
    const read = (file: string) => JSON.parse(readFileSync(resolve(dir, file), 'utf8'));
    const cases: Case[] = [];
    for (const file of readdirSync(resolve(dir, 'fixtures'))
      .filter((f) => f.endsWith('.scene.json'))
      .sort()) {
      const scene = read(`fixtures/${file}`);
      cases.push(
        { name: `${file} response`, schema: 'scene', valid: true, value: scene },
        { name: `${file} request`, schema: 'request', valid: true, value: scene.request },
      );
    }
    const scene = read('fixtures/skip-expanded.scene.json'),
      fallback = read('fixtures/budget-fallback.scene.json'),
      arch = read('fixtures/service-capabilities.scene.json');
    const primary = scene.nodes.find((n: { identity: string }) => n.identity === 'primary');
    assert(primary);
    const negative = (name: string, schema: Case['schema'], value: unknown) =>
      cases.push({ name, schema, valid: false, value });
    negative('unknown schema version', 'request', {
      ...scene.request,
      schemaVersion: 'unregistered',
    });
    negative('bad snapshot identifier', 'request', {
      ...scene.request,
      scope: { ...scene.request.scope, snapshotId: 'latest' },
    });
    negative('unregistered lens', 'request', {
      ...scene.request,
      scope: { ...scene.request.scope, lens: 'random' },
    });
    negative('viewport in domain request', 'request', {
      ...scene.request,
      viewport: { x: 1, y: 2 },
    });
    negative('unbounded graph budget', 'request', {
      ...scene.request,
      budget: { ...scene.request.budget, maxNodes: 513 },
    });
    negative('unregistered component kind', 'scene', {
      ...scene,
      nodes: [{ ...primary, kind: 'Unknown' }],
    });
    negative('computational kind mismatch', 'scene', {
      ...scene,
      nodes: [{ ...primary, kind: RecordKinds.Resource }],
    });
    negative('unregistered variant', 'scene', {
      ...scene,
      nodes: [{ ...primary, variant: 'invented' }],
    });
    negative('unregistered facet', 'scene', {
      ...scene,
      nodes: [{ ...primary, facets: ['invented.Facet'] }],
    });
    negative('geometry in projection node', 'scene', {
      ...scene,
      nodes: [{ ...primary, position: { x: 1, y: 2 } }],
    });
    negative('inspector-only type as primary', 'scene', {
      ...scene,
      nodes: [{ ...primary, recordKind: RecordKinds.SourceSpan }],
    });
    negative('missing canonical port endpoint', 'scene', {
      ...scene,
      ports: [
        Object.fromEntries(Object.entries(scene.ports[0]).filter(([k]) => k !== 'endpointId')),
      ],
    });
    negative('unknown transition kind', 'scene', {
      ...scene,
      edges: [
        { ...scene.edges[0], qualifier: { ...scene.edges[0].qualifier, transitionKind: 'jump' } },
      ],
    });
    negative('future transitive control-flow derivation', 'scene', {
      ...scene,
      edges: [{ ...scene.edges[0], derivation: 'derived' }],
    });
    negative('fallback claims graph edges', 'scene', { ...fallback, edges: [] });
    negative('unregistered association predicate', 'scene', {
      ...arch,
      edges: [
        {
          ...arch.edges[0],
          contributions: [
            {
              ...arch.edges[0].contributions[0],
              witness: { ...arch.edges[0].contributions[0].witness, associationKind: 'arbitrary' },
            },
          ],
        },
      ],
    });
    negative('unbounded inline set', 'scene', {
      ...scene,
      scopeMembers: {
        kind: 'inline',
        ids: Array.from(
          { length: 257 },
          (_, i) => 'urn:narys:sir:record:' + i.toString(16).padStart(64, '0'),
        ),
      },
    });
    if (process.argv.includes('--emit-cases')) {
      console.log(JSON.stringify(cases));
      return;
    }
    const gate = new Draft202012SchemaGate();
    for (const c of cases) {
      const issues =
        c.schema === 'request' ? gate.validateRequest(c.value) : gate.validateScene(c.value);
      assert.equal(issues.length === 0, c.valid, `${c.name}: ${JSON.stringify(issues)}`);
      console.log(`PASS ${c.name}`);
    }
    console.log(`PASS ${cases.length} shape cases`);
  }
}
SchemaCases.run();
