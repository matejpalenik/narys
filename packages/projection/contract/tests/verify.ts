import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import type {
  ProjectionRequest,
  ProjectionScene,
  GraphScene,
  FlowEdge,
  MemberListScene,
} from '../generated/model.ts';
import { ProjectionReference } from '../src/reference.ts';
import { ProjectionIdentity as Identity } from '../src/identity.ts';
import { ReferenceInputs } from '../../reference-inputs.ts';
import { SirReferenceFiles } from '../../reference-sir-files.ts';

class Verification {
  public static run(): void {
    const dir = fileURLToPath(new URL('../', import.meta.url)),
      projection = resolve(dir, '..'),
      sir = fileURLToPath(
        new URL('../', import.meta.resolve('@narys/semantic-model/snapshot.schema.json')),
      );
    const pins = ReferenceInputs.policy(
      ReferenceInputs.json(resolve(dir, 'generated/policy-pins.json')),
    );
    const snapshot = new SirSnapshotSchema().decode(
      readFileSync(resolve(sir, 'generated/bank-account.sir.json'), 'utf8'),
    );
    const registry = ReferenceInputs.mapping(
      ReferenceInputs.json(resolve(projection, 'mapping-registry.json')),
    );
    const reference = new ProjectionReference(snapshot, registry, pins);
    const keys = new Map(snapshot.records.map((r) => [r.identity.key.split(':').at(-1)!, r.id]));
    const id = (key: string): string => {
      const value = keys.get(key);
      assert(value, key);
      return value;
    };
    const request = (
      root: string,
      detail: ProjectionRequest['detail'] = 'detailed',
      budget: ProjectionRequest['budget'] = { maxPrimary: 24, maxNodes: 48, maxEdges: 80 },
    ): ProjectionRequest => ({
      schemaVersion: pins.version,
      scope: {
        snapshotId: snapshot.snapshotId,
        anchor: { kind: 'record', recordId: id(root) },
        lens: 'behaviour',
        perspective: 'behaviour',
        context: { kind: 'contextless' },
        route: [],
        policyVersion: pins.version,
        policyDigest: pins.policyDigest,
      },
      detail,
      mode: 'control-flow',
      budget,
      expandedNodeIds: [],
    });
    const graph = (s: ProjectionScene): GraphScene => {
      assert(s.kind === 'graph');
      return s;
    };
    const list = (s: ProjectionScene): MemberListScene => {
      assert(s.kind === 'member-list');
      return s;
    };
    const edge = (g: GraphScene, key: string): FlowEdge => {
      const e = g.edges.find((e) => e.kind === 'control-flow' && e.transitionId === id(key));
      assert(e?.kind === 'control-flow', key);
      return e;
    };
    const skip = graph(reference.flow(request('skipBranch'))),
      collapsed = graph(reference.flow(request('skipBranch', 'overview'))),
      cleanup = graph(reference.flow(request('finally', 'overview'))),
      save = graph(reference.flow(request('awaitSave'))),
      body = graph(
        reference.flow(
          request('body', 'implementation', { maxPrimary: 256, maxNodes: 512, maxEdges: 1024 }),
        ),
      ),
      fallback = list(
        reference.flow(
          request('skipBranch', 'detailed', { maxPrimary: 24, maxNodes: 48, maxEdges: 0 }),
        ),
      );
    const archRequest: ProjectionRequest = {
      ...request('service', 'overview'),
      mode: 'architecture',
      scope: {
        ...request('service', 'overview').scope,
        lens: 'capabilities',
        perspective: 'architecture',
      },
    };
    const arch = reference.architecture(archRequest);
    const cases = {
      'service-capabilities': arch,
      'skip-expanded': skip,
      'skip-collapsed': collapsed,
      'cleanup-collapsed': cleanup,
      'save-await': save,
      'body-exact': body,
      'budget-fallback': fallback,
    };
    let passed = 0;
    const test = (name: string, fn: () => void): void => {
      fn();
      passed++;
      console.log(`PASS ${name}`);
    };
    test('exact mapping, navigation, relationship and SIR pins', () => {
      const files: Record<string, string> = {
        generator: resolve(dir, 'src/generate.ts'),
        mapping: resolve(projection, 'mapping-registry.json'),
        navigation: resolve(projection, 'navigation/README.md'),
        relationships: resolve(projection, 'relationships/edge-policy.json'),
        sirModel: resolve(sir, 'generated/model.ts'),
        sirSchema: resolve(sir, 'generated/snapshot.schema.json'),
      };
      for (const [k, file] of Object.entries(files))
        assert.equal(createHash('sha256').update(readFileSync(file)).digest('hex'), pins.pins[k]);
    });
    test('seven typed fixture scenes satisfy cross-record checks', () => {
      for (const scene of Object.values(cases)) reference.verify(scene);
    });
    test('deterministic output for identical requests', () => {
      for (const scene of Object.values(cases))
        assert.deepEqual(
          scene.request.mode === 'architecture'
            ? reference.architecture(scene.request)
            : reference.flow(scene.request),
          scene,
        );
    });
    test('stable scope identity across detail and budget changes', () => {
      assert.equal(skip.scopeId, collapsed.scopeId);
      assert.equal(skip.scopeId, fallback.scopeId);
      assert.notEqual(skip.sceneId, collapsed.sceneId);
      assert.notEqual(skip.sceneId, fallback.sceneId);
    });
    test('scope identity ignores support ordering but not route semantics', () => {
      const s = skip.request.scope;
      const step = {
        kind: 'behaviour' as const,
        fromId: id('iterationBody'),
        toId: id('skipBranch'),
        supportIds: [id('skipBranch'), id('iterationBody')],
      };
      assert.equal(
        Identity.scope({ ...s, route: [step] }),
        Identity.scope({ ...s, route: [{ ...step, supportIds: [...step.supportIds].reverse() }] }),
      );
      assert.notEqual(Identity.scope(s), Identity.scope({ ...s, route: [step] }));
    });
    test('scope identity distinguishes context selection', () => {
      assert.notEqual(
        Identity.scope(skip.request.scope),
        Identity.scope({ ...skip.request.scope, context: { kind: 'selected', ids: ['test'] } }),
      );
    });
    test('whole body retains all 89 original transitions', () => {
      assert.equal(body.edges.filter((e) => e.kind === 'control-flow').length, 89);
      assert.equal(body.flowInventory?.incident.kind, 'inline');
      assert.equal(body.ports.length, 178);
    });
    test('continue destination survives collapse with exact semantic ports', () => {
      const a = edge(skip, 'flow-20'),
        b = edge(collapsed, 'flow-20');
      assert.equal(a.qualifier.transitionKind, 'continue');
      assert.equal(a.transitionId, b.transitionId);
      assert.equal(
        collapsed.ports.find((p) => p.id === b.targetPortId)?.endpointId,
        id('iterationTest'),
      );
      assert.equal(
        collapsed.ports.find((p) => p.id === b.sourcePortId)?.endpointId,
        id('skipContinue'),
      );
      assert.equal(collapsed.ports.find((p) => p.id === b.sourcePortId)?.reason, 'collapsed');
    });
    test('opaque collapse retains original internal transition', () => {
      assert(collapsed.flowInventory?.hiddenInternal.kind === 'inline');
      assert(collapsed.flowInventory.hiddenInternal.ids.includes(id('flow-19')));
      assert(
        !collapsed.edges.some((e) => e.kind === 'control-flow' && e.transitionId === id('flow-19')),
      );
    });
    test('cleanup token lanes remain distinct', () => {
      const tokens = new Set(
        cleanup.edges.flatMap((e) =>
          e.kind === 'control-flow' && e.qualifier.cleanup ? [e.qualifier.cleanup.token] : [],
        ),
      );
      assert.deepEqual([...tokens].sort(), [
        'handler-exception',
        'next-attempt',
        'propagate-error',
        'return-result',
      ]);
    });
    test('unresolved save is annotated without a fabricated write edge', () => {
      const n = save.nodes.find((n) => n.identity === 'primary' && n.primaryId === id('save'));
      assert(n?.identity === 'primary');
      assert(n.roles.some((r) => r.basis === 'inferred'));
      assert(n.disclosures.some((d) => d.reason === 'unresolved-target'));
      assert(save.edges.every((e) => e.kind === 'control-flow'));
    });
    test('coverage remains partial and is not conflated with budget omissions', () => {
      assert(save.coverage.some((c) => c.subjectId === id('save') && c.status === 'partial'));
      assert(fallback.coverage.some((c) => c.status === 'partial'));
      assert(fallback.disclosures.some((d) => d.reason === 'budget-omission'));
    });
    test('list fallback contains labelled members and accounts for all omitted flow', () => {
      assert.equal(fallback.page.entries.length, 2);
      assert(fallback.page.entries.every((e) => e.label.length > 0));
      assert.equal(fallback.flowInventory?.omitted.kind, 'inline');
      assert.deepEqual(fallback.flowInventory?.omitted, fallback.flowInventory?.incident);
      assert(!('edges' in fallback));
    });
    test('capability and implementation edges retain distinct canonical witnesses', () => {
      assert.equal(arch.edges.length, 2);
      assert.deepEqual(arch.edges.map((e) => (e.kind === 'relation' ? e.family : '')).sort(), [
        'capability',
        'implementation',
      ]);
      assert(
        arch.edges.every(
          (e) => e.kind === 'relation' && e.contributions[0]?.witness.kind === 'association',
        ),
      );
    });
    const reject = (name: string, s: ProjectionScene) =>
      test(name, () => assert.throws(() => reference.verify(s)));
    reject('reject relabelled architectural edge', {
      ...arch,
      edges: arch.edges.map((e) => (e.kind === 'relation' ? { ...e, family: 'effect' } : e)),
    });
    reject('reject missing architecture witness', { ...arch, edges: arch.edges.slice(1) });
    reject('reject changed snapshot', {
      ...skip,
      request: {
        ...skip.request,
        scope: { ...skip.request.scope, snapshotId: 'urn:narys:sir:snapshot:' + 'a'.repeat(64) },
      },
    });
    reject('reject forged publication status', { ...skip, sourceStatus: 'admitted' });
    reject('reject forged scene identity', { ...skip, sceneId: 'scene:' + 'a'.repeat(64) });
    reject('reject missing mandatory edge', { ...skip, edges: skip.edges.slice(1) });
    reject('reject duplicate edge', { ...skip, edges: [...skip.edges, skip.edges[0]!] });
    reject('reject missing port', { ...skip, ports: skip.ports.slice(1) });
    reject('reject unknown endpoint', {
      ...skip,
      ports: skip.ports.map((p, i) => (i === 0 ? { ...p, endpointId: id('save') } : p)),
    });
    reject('reject incorrect guard/transfer kind', {
      ...skip,
      edges: skip.edges.map((e) =>
        e.kind === 'control-flow' && e.transitionId === id('flow-20')
          ? { ...e, qualifier: { ...e.qualifier, transitionKind: 'normal' } }
          : e,
      ),
    });
    reject('reject cleanup token substitution', {
      ...cleanup,
      edges: cleanup.edges.map((e) =>
        e.kind === 'control-flow' && e.qualifier.cleanup
          ? {
              ...e,
              qualifier: {
                ...e.qualifier,
                cleanup: { ...e.qualifier.cleanup, token: 'incorrect' },
              },
            }
          : e,
      ),
    });
    reject('reject promoted claim basis', {
      ...save,
      nodes: save.nodes.map((n) =>
        n.identity === 'primary' && n.primaryId === id('save')
          ? { ...n, roles: n.roles.map((r) => ({ ...r, basis: 'source-supported' })) }
          : n,
      ),
    });
    reject('reject removed uncertainty disclosure', {
      ...save,
      nodes: save.nodes.map((n) =>
        n.identity === 'primary' && n.primaryId === id('save') ? { ...n, disclosures: [] } : n,
      ),
    });
    reject('reject context selection in contextless reference', {
      ...skip,
      request: {
        ...skip.request,
        scope: { ...skip.request.scope, context: { kind: 'selected', ids: ['test'] } },
      },
    });
    reject(
      'reject changed budget with recomputed request key',
      (() => {
        const req = { ...skip.request, budget: { maxPrimary: 1, maxNodes: 1, maxEdges: 1 } };
        return { ...skip, request: req, sceneId: Identity.scene(req) };
      })(),
    );
    reject('reject unaccounted fallback omission', {
      ...fallback,
      flowInventory: { ...fallback.flowInventory!, omitted: { kind: 'inline', ids: [] } },
    });
    reject('reject hidden crossing transition', {
      ...collapsed,
      flowInventory: {
        ...collapsed.flowInventory!,
        hiddenInternal: { kind: 'inline', ids: [id('flow-20')] },
      },
    });
    reject('reject made-up coverage', {
      ...save,
      coverage: save.coverage.map((c) => ({ ...c, status: 'complete' })),
    });
    test('fixture files equal deterministic materialization', () => {
      for (const [name, scene] of Object.entries(cases)) {
        const path = resolve(dir, 'fixtures', `${name}.scene.json`);
        if (process.argv.includes('--write-fixtures'))
          writeFileSync(path, JSON.stringify(scene, null, 2) + '\n');
        assert.deepEqual(ReferenceInputs.json(path), scene);
      }
    });
    console.log(`PASS ${passed} checks; ${Object.keys(cases).length} fixture scenes`);
  }
}
await SirReferenceFiles.prepare();
Verification.run();
