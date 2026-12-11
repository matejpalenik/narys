import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { GraphScene, ProjectionScene, Node } from '../../contract/generated/model.ts';
import type { InspectorRequest, InspectorResponse } from '../../inspector/src/model.ts';
import { RenderAdapter, ReturnHistory, RequestFence } from './render-reference.ts';

type Step = {
  from: string;
  to: string;
  kind: string;
  selectedNodeId?: string;
  implementation: string;
};
type Manifest = {
  pins: Record<string, string>;
  stories: readonly {
    id: string;
    sceneFile: string;
    sceneId: string;
    kind: string;
    counts: Record<string, number>;
  }[];
  interactionTransitions: readonly Step[];
  inspectorCases: readonly string[];
};
type Pair = { request: InspectorRequest; response: InspectorResponse };
class SpecVerifier {
  readonly #dir = fileURLToPath(new URL('../', import.meta.url));
  readonly #scenes: Map<string, ProjectionScene> = new Map<string, ProjectionScene>();
  readonly #manifest: Manifest = this.#read<Manifest>('story-manifest.json');
  readonly #cases: Record<string, Pair> = this.#read<Record<string, Pair>>(
    '../inspector/fixtures/inspector-cases.json',
  );
  #checks: number = 0;
  #read<T>(path: string): T {
    return JSON.parse(readFileSync(resolve(this.#dir, path), 'utf8')) as T;
  }
  #test(name: string, fn: () => void): void {
    fn();
    this.#checks++;
    console.log(`PASS ${name}`);
  }
  #scene(name: string): ProjectionScene {
    const scene = this.#scenes.get(name);
    assert(scene, name);
    return scene;
  }
  #graph(name: string): GraphScene {
    const scene = this.#scene(name);
    assert(scene.kind === 'graph');
    return scene;
  }
  #pair(name: string): Pair {
    const pair = this.#cases[name];
    assert(pair, name);
    return pair;
  }
  public run(): void {
    this.#test('all manifest pins verified', () => {
      for (const [path, digest] of Object.entries(this.#manifest.pins)) {
        assert.equal(
          createHash('sha256')
            .update(readFileSync(resolve(this.#dir, path)))
            .digest('hex'),
          digest,
          path,
        );
      }
    });
    this.#test('manifest exactly matches golden story and transition coverage', () => {
      const j = this.#read<{ scenes: Record<string, unknown>; steps: Step[] }>(
        '../golden/journey.json',
      );
      assert.deepEqual(
        this.#manifest.stories.map((s) => s.id).sort(),
        Object.keys(j.scenes).sort(),
      );
      assert.deepEqual(this.#manifest.interactionTransitions, j.steps);
      assert.deepEqual(this.#manifest.inspectorCases, Object.keys(this.#cases));
    });
    let totalNodes = 0,
      totalEdges = 0,
      totalPorts = 0;
    for (const entry of this.#manifest.stories) {
      const s = this.#read<ProjectionScene>(entry.sceneFile);
      this.#scenes.set(entry.id, s);
      this.#test(`renderer mapping: ${entry.id}`, () => {
        assert.equal(s.sourceStatus, 'fixture');
        assert.equal(s.sceneId, entry.sceneId);
        assert.equal(s.kind, entry.kind);
        if (s.kind === 'member-list') {
          assert.equal(s.page.totalKnown, entry.counts['members']);
          assert.equal(s.reason, 'budget');
          return;
        }
        const rendered = RenderAdapter.graph(s);
        assert.equal(rendered.nodes.length, entry.counts['nodes']);
        assert.equal(rendered.edges.length, entry.counts['edges']);
        assert.equal(rendered.nodes.flatMap((n) => n.handles).length, s.ports.length);
        assert.deepEqual(
          rendered.nodes.map((n) => n.data),
          s.nodes,
        );
        assert.deepEqual(
          rendered.edges.map((e) => e.data),
          s.edges,
        );
        for (const n of rendered.nodes) {
          assert.equal(n.id, n.data.id);
          assert.equal(n.renderer, n.data.kind);
          assert.equal(n.variant, n.data.variant);
          assert(n.handles.every((h) => h.nodeId === n.id));
        }
        for (const e of rendered.edges) {
          assert.equal(e.id, e.data.id);
          if (e.data.kind === 'control-flow') {
            assert.equal(e.sourceHandle, e.data.sourcePortId);
            assert.equal(e.targetHandle, e.data.targetPortId);
            assert.equal(e.source, s.ports.find((p) => p.id === e.sourceHandle)?.nodeId);
            assert.equal(e.target, s.ports.find((p) => p.id === e.targetHandle)?.nodeId);
          } else {
            assert.equal(e.source, e.data.sourceNodeId);
            assert.equal(e.target, e.data.targetNodeId);
          }
        }
        assert.deepEqual(RenderAdapter.graph(s), rendered);
        totalNodes += rendered.nodes.length;
        totalEdges += rendered.edges.length;
        totalPorts += s.ports.length;
      });
    }
    this.#test('registry-based icon resolution covers all mapped assets and fixture nodes', () => {
      const registry = this.#read<{
        projectionKinds: Record<string, { icon: string }>;
        recordKinds: Record<string, { icon: string | null; variant: string }>;
        facets: Record<string, { iconOverride: string | null; variant: string }>;
        semanticRoles: Record<string, { icon: string }>;
      }>('../mapping-registry.json');
      assert.equal(Object.keys(registry.projectionKinds).length, 15);
      const verify = (icon: string) =>
        assert.match(
          readFileSync(resolve(this.#dir, `../assets/icons/${icon}.svg`), 'utf8'),
          /viewBox="0 0 24 24"/,
        );
      for (const n of Object.values(registry.projectionKinds)) verify(n.icon);
      for (const n of Object.values(registry.recordKinds)) if (n.icon) verify(n.icon);
      for (const f of Object.values(registry.facets)) if (f.iconOverride) verify(f.iconOverride);
      for (const r of Object.values(registry.semanticRoles)) verify(r.icon);
      for (const s of this.#scenes.values())
        if (s.kind === 'graph')
          for (const n of s.nodes) {
            const base = registry.recordKinds[n.recordKind];
            const icon =
              n.identity === 'alias'
                ? registry.projectionKinds['BoundaryReference']?.icon
                : base?.variant === n.variant
                  ? base.icon
                  : n.facets.map((f) => registry.facets[f]).find((f) => f?.variant === n.variant)
                      ?.iconOverride;
            assert(icon, `unmapped icon ${n.recordKind}/${n.variant}`);
            verify(icon);
          }
    });
    this.#test('parallel cleanup edges remain individually selectable', () => {
      const s = this.#graph('cleanup-collapsed'),
        r = RenderAdapter.graph(s);
      const tokens = r.edges
        .flatMap((e) =>
          e.data.kind === 'control-flow' &&
          e.data.qualifier.transitionKind === 'finally-resume' &&
          e.data.qualifier.cleanup
            ? [e.data.qualifier.cleanup.token]
            : [],
        )
        .sort();
      assert.deepEqual(tokens, [
        'handler-exception',
        'next-attempt',
        'propagate-error',
        'return-result',
      ]);
      const groups = new Map<string, number>();
      for (const e of r.edges) {
        const k = `${e.source}/${e.target}`;
        groups.set(k, (groups.get(k) ?? 0) + 1);
        assert(RenderAdapter.selectionExists(s, { kind: 'edge', id: e.id }));
      }
      assert([...groups.values()].some((n) => n > 1));
      assert.equal(r.edges.length, 11);
    });
    this.#test('full-body graph preserves all 89 edges and 178 handles', () => {
      const r = RenderAdapter.graph(this.#graph('body-exact'));
      assert.equal(r.edges.length, 89);
      assert.equal(r.nodes.flatMap((n) => n.handles).length, 178);
    });
    this.#test('all 18 inspector selections match scene and request binding', () => {
      for (const pair of Object.values(this.#cases)) {
        const s = [...this.#scenes.values()].find((s) => s.sceneId === pair.request.sceneId);
        assert(s);
        const fence = new RequestFence();
        assert(fence.acceptsInspector(fence.begin(), s, pair.request, pair.response));
      }
    });
    this.#test('target-only callable body step remains explicitly unimplemented', () => {
      const targets = this.#manifest.interactionTransitions.filter(
        (t) => t.implementation === 'target',
      );
      assert.equal(targets.length, 1);
      const t = targets[0];
      assert(t);
      assert.equal(t.kind, 'implementation-body');
      const n = this.#graph(t.from).nodes.find((n) => n.id === t.selectedNodeId);
      assert(n?.identity === 'alias' && n.recordKind === 'Callable');
      assert.equal(n.navigation.length, 0);
    });
    this.#test(
      'history restores exact request, selection, viewport, section and local offsets',
      () => {
        const s = this.#graph('skip-expanded');
        const node = s.nodes[0];
        assert(node);
        const frame = {
          scene: s,
          viewport: { x: 12, y: -7, zoom: 1.2 },
          selection: { kind: 'node' as const, id: node.id },
          section: 'overview' as const,
          localOffsets: { [node.id]: { x: 2, y: 3 } },
        };
        const history = new ReturnHistory();
        history.push(frame);
        const expected = structuredClone(frame);
        frame.viewport.x = 99;
        const peek = history.peek();
        assert.deepEqual(peek, expected);
        assert.deepEqual(history.pop(), expected);
        assert.equal(history.pop(), undefined);
      },
    );
    this.#test('late projection response rejected after newer request', () => {
      const fence = new RequestFence();
      const old = fence.begin(),
        latest = fence.begin();
      const a = this.#scene('skip-expanded'),
        b = this.#scene('skip-collapsed');
      assert(!fence.acceptsProjection(old, a, b));
      assert(fence.acceptsProjection(latest, a, b));
      fence.invalidate();
      assert(!fence.acceptsProjection(latest, a, b));
    });
    this.#test('wrong snapshot projection rejected', () => {
      const fence = new RequestFence();
      const a = this.#scene('skip-expanded'),
        b = this.#scene('skip-collapsed');
      assert(
        !fence.acceptsProjection(fence.begin(), a, {
          ...b,
          request: { ...b.request, scope: { ...b.request.scope, snapshotId: 'different' } },
        }),
      );
    });
    this.#test('late and mismatched inspector responses rejected', () => {
      const pair = this.#pair('save-overview');
      const s = this.#scene('save-await');
      const f = new RequestFence();
      const old = f.begin(),
        latest = f.begin();
      assert(!f.acceptsInspector(old, s, pair.request, pair.response));
      assert(
        !f.acceptsInspector(latest, this.#scene('skip-expanded'), pair.request, pair.response),
      );
      assert(
        !f.acceptsInspector(latest, s, pair.request, {
          ...pair.response,
          selection: { kind: 'edge', id: 'other' },
        }),
      );
    });
    this.#test('reject duplicate placement', () => {
      const s = this.#graph('skip-expanded');
      const n = s.nodes[0];
      assert(n);
      assert.throws(
        () => RenderAdapter.graph({ ...s, nodes: [...s.nodes, n] }),
        /Duplicate placement/,
      );
    });
    this.#test('reject duplicate edge', () => {
      const s = this.#graph('skip-expanded');
      const e = s.edges[0];
      assert(e);
      assert.throws(() => RenderAdapter.graph({ ...s, edges: [...s.edges, e] }), /Duplicate edge/);
    });
    this.#test('reject missing flow port', () => {
      const s = this.#graph('skip-expanded');
      assert.throws(
        () => RenderAdapter.graph({ ...s, ports: s.ports.slice(1) }),
        /Invalid flow ports/,
      );
    });
    this.#test('reject wrong flow port direction', () => {
      const s = this.#graph('skip-expanded');
      const p = s.ports[0];
      assert(p);
      assert.throws(
        () =>
          RenderAdapter.graph({
            ...s,
            ports: [{ ...p, direction: p.direction === 'out' ? 'in' : 'out' }, ...s.ports.slice(1)],
          }),
        /Invalid flow ports/,
      );
    });
    this.#test('reject orphaned relation endpoint', () => {
      const s = this.#graph('service-capabilities');
      const e = s.edges[0];
      assert(e?.kind === 'relation');
      assert.throws(
        () =>
          RenderAdapter.graph({
            ...s,
            edges: [{ ...e, targetNodeId: 'missing' }, ...s.edges.slice(1)],
          }),
        /Missing relationship endpoint/,
      );
    });
    this.#test('reject cyclic visual parent', () => {
      const s = this.#graph('skip-expanded');
      const n = s.nodes.find((n) => n.identity === 'primary');
      assert(n?.identity === 'primary');
      const nodes: Node[] = s.nodes.map((x) =>
        x.id === n.id ? { ...n, mode: 'expanded', parentNodeId: n.id } : x,
      );
      assert.throws(() => RenderAdapter.graph({ ...s, nodes }), /Cyclic placement/);
    });
    console.log(
      `PASS ${this.#checks} checks; ${this.#scenes.size} scenes; ${totalNodes} node occurrences; ${totalEdges} edge occurrences; ${totalPorts} exact ports`,
    );
  }
}
new SpecVerifier().run();
