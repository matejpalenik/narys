import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { RecordId, Snapshot, SirRecord } from '@narys/semantic-model';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import type {
  ProjectionRequest,
  ProjectionScene,
  GraphScene,
  Node,
} from '../../contract/generated/model.ts';
import type { InspectorRequest, InspectorResponse } from '../../inspector/src/model.ts';
import { ProjectionReference, type PolicyPins } from '../../contract/src/reference.ts';
import { InspectorReference } from '../../inspector/src/reference.ts';
import { ReferenceInputs } from '../../reference-inputs.ts';
import { Draft202012SchemaGate } from '../../contract/src/schema-gate.ts';
import { SirReferenceFiles } from '../../reference-sir-files.ts';

// A fixture-only journey. Navigation expectations are separate from transport DTOs.
// This does not implement route validation or mutate the approved projection contract.
type Step = {
  readonly from: string;
  readonly to: string;
  readonly kind: 'implementation-body' | 'open-focus' | 'detail-change' | 'budget-change';
  readonly selectedNodeId?: string;
  readonly canonicalSupportIds: readonly string[];
  readonly implementation: 'target' | 'reference-focus' | 'reference-reprojection';
};
type Frame = Readonly<{
  sceneId: string;
  selectionId: string;
  expandedNodeIds: readonly string[];
  viewport: Readonly<{ x: number; y: number; zoom: number }>;
  inspectorSection: string;
}>;
class ReturnFrames {
  readonly #stack: Frame[] = [];
  public push(frame: Frame): void {
    this.#stack.push(structuredClone(frame));
  }
  public back(): Frame {
    const f = this.#stack.pop();
    assert(f, 'no return frame');
    return structuredClone(f);
  }
}
class Journey {
  readonly #dir: string = fileURLToPath(new URL('../', import.meta.url));
  readonly #sceneSchema: Draft202012SchemaGate = new Draft202012SchemaGate();
  readonly #snapshot: Snapshot = new SirSnapshotSchema().decode(
    readFileSync(this.#file('@narys/semantic-model/fixtures/bank-account.sir.json'), 'utf8'),
  );
  readonly #pins: PolicyPins = ReferenceInputs.policy(
    this.#read('../contract/generated/policy-pins.json'),
  );
  readonly #registry: ConstructorParameters<typeof ProjectionReference>[1] =
    ReferenceInputs.mapping(this.#read('../mapping-registry.json'));
  readonly #projector: ProjectionReference = new ProjectionReference(
    this.#snapshot,
    this.#registry,
    this.#pins,
  );
  readonly #keys: ReadonlyMap<string, RecordId> = new Map(
    this.#snapshot.records.map((r) => {
      const key = r.identity.key.split(':').at(-1);
      assert(key !== undefined);
      return [key, r.id];
    }),
  );
  readonly #scenes: Record<string, ProjectionScene> = {};
  readonly #inspections: Record<
    string,
    { request: InspectorRequest; response: InspectorResponse }
  > = {};
  readonly #steps: Step[] = [];
  #count: number = 0;
  #file(path: string): string | URL {
    return path.startsWith('@narys/semantic-model/')
      ? new URL(import.meta.resolve(path))
      : resolve(this.#dir, path);
  }
  #read(path: string): unknown {
    return ReferenceInputs.json(this.#file(path));
  }
  #digest(path: string): string {
    return createHash('sha256')
      .update(readFileSync(this.#file(path)))
      .digest('hex');
  }
  #id(key: string): string {
    const id = this.#keys.get(key);
    assert(id, `Missing ${key}`);
    return id;
  }
  #record(key: string): SirRecord {
    return this.#projector.record(this.#id(key));
  }
  #scene(name: string): ProjectionScene {
    const s = this.#scenes[name];
    assert(s, name);
    return s;
  }
  #graph(name: string): GraphScene {
    const s = this.#scene(name);
    assert(s.kind === 'graph', name);
    return s;
  }
  #node(name: string, key: string): Node {
    const n = this.#graph(name).nodes.find(
      (n) => (n.identity === 'primary' ? n.primaryId : n.canonicalId) === this.#id(key),
    );
    assert(n, `${name} missing ${key}`);
    return n;
  }
  #anchor(name: string): string {
    const a = this.#scene(name).request.scope.anchor;
    assert(a.kind === 'record');
    return a.recordId;
  }
  #test(name: string, fn: () => void): void {
    fn();
    this.#count++;
    console.log(`PASS ${name}`);
  }
  #add(name: string, key: string, detail: ProjectionRequest['detail'] = 'detailed'): void {
    const base = this.#scene('skip-expanded').request;
    const request: ProjectionRequest = {
      ...base,
      scope: { ...base.scope, anchor: { kind: 'record', recordId: this.#id(key) } },
      detail,
    };
    const scene = this.#projector.flow(request);
    this.#projector.verify(scene);
    this.#scenes[name] = scene;
  }
  #focus(from: string, to: string, key: string): void {
    const node = this.#node(from, key);
    assert(node.identity === 'primary');
    assert.equal(this.#anchor(to), node.primaryId);
    assert(
      node.navigation.some(
        (a) =>
          a.kind === 'open-focus' &&
          a.anchorId === node.primaryId &&
          a.lens === 'behaviour' &&
          a.detail === this.#scene(to).request.detail,
      ),
    );
    this.#steps.push({
      from,
      to,
      kind: 'open-focus',
      selectedNodeId: node.id,
      canonicalSupportIds: [node.primaryId],
      implementation: 'reference-focus',
    });
  }
  #inspector(scene: ProjectionScene): InspectorReference {
    const revision = this.#snapshot.records.find((r) => r.id === this.#snapshot.sourceRevisionId);
    assert(revision?.kind === 'SourceRevision');
    const bytes = readFileSync(this.#file('@narys/semantic-model/fixtures/bank-account.ts'));
    return new InspectorReference(
      this.#snapshot,
      scene,
      {
        read: (repo, rev, path) => {
          assert.equal(repo, revision.repositoryIdentifier);
          assert.equal(rev, revision.revisionIdentifier);
          assert.equal(path, 'fixtures/bank-account.ts');
          return bytes;
        },
      },
      { canRead: (r) => r.id === revision.id },
    );
  }
  #overview(
    name: string,
    sceneName: string,
    selection: InspectorRequest['selection'],
  ): InspectorResponse {
    const scene = this.#scene(sceneName);
    const service = this.#inspector(scene);
    const request: InspectorRequest = {
      schemaVersion: scene.schemaVersion,
      snapshotId: this.#snapshot.snapshotId,
      sceneId: scene.sceneId,
      selection,
      section: 'overview',
    };
    const response = service.inspect(request);
    this.#inspections[name] = { request, response };
    return response;
  }
  public run(): void {
    const originals = [
      'service-capabilities',
      'skip-expanded',
      'skip-collapsed',
      'cleanup-collapsed',
      'save-await',
      'body-exact',
      'budget-fallback',
    ];
    for (const n of originals)
      this.#scenes[n] = this.#sceneSchema.readScene(
        this.#read(`../contract/fixtures/${n}.scene.json`),
      );
    this.#test('seven existing scenes verify against pinned SIR', () => {
      for (const s of Object.values(this.#scenes)) this.#projector.verify(s);
    });
    for (const [name, key] of [
      ['body-detailed', 'body'],
      ['retry-detailed', 'retry'],
      ['retry-body', 'retryBody'],
      ['exception-detailed', 'exception'],
      ['protected-processing', 'try'],
      ['operations-detailed', 'operations'],
      ['iteration-body', 'iterationBody'],
      ['skip-decision', 'skip'],
      ['switch-detailed', 'switch'],
      ['withdraw-case', 'case-WITHDRAW'],
      ['persistence-decision', 'persistence'],
      ['processed-branch', 'someOps'],
      ['dry-run-decision', 'dry'],
      ['save-branch', 'dryNo'],
    ] as const)
      this.#add(name, key);
    this.#test('all generated scenes deterministic and valid at default budget', () => {
      for (const [n, s] of Object.entries(this.#scenes)) {
        this.#projector.verify(s);
        assert.deepEqual(
          s.request.mode === 'architecture'
            ? this.#projector.architecture(s.request)
            : this.#projector.flow(s.request),
          s,
        );
        if (!originals.includes(n)) {
          assert.deepEqual(s.request.budget, { maxPrimary: 24, maxNodes: 48, maxEdges: 80 });
          assert.equal(s.kind, 'graph', n);
        }
      }
    });
    this.#test(
      'callable body is linked by actual operation implementation and root placement',
      () => {
        const op = this.#node('service-capabilities', 'process'),
          call = this.#node('service-capabilities', 'execute');
        assert(op.identity === 'primary');
        assert(call.identity === 'alias');
        const impl = this.#snapshot.associations.find(
          (a) =>
            a.kind === 'ImplementedBy' &&
            a.sourceId === op.primaryId &&
            a.targetId === call.canonicalId,
        );
        assert(impl);
        const body = this.#record('body');
        assert(
          'placement' in body &&
            body.placement?.kind === 'root' &&
            body.ownerId === call.canonicalId,
        );
        assert.equal(this.#anchor('body-detailed'), body.id);
        const detail = this.#overview('execute-contract', 'service-capabilities', {
          kind: 'node',
          id: call.id,
        });
        assert(
          detail.section === 'overview' &&
            detail.data.detail.kind === 'contract' &&
            detail.data.detail.bodyId === body.id,
        );
        this.#steps.push({
          from: 'service-capabilities',
          to: 'body-detailed',
          kind: 'implementation-body',
          selectedNodeId: call.id,
          canonicalSupportIds: [impl.id, body.id, call.canonicalId],
          implementation: 'target',
        });
      },
    );
    const routes = [
      ['body-detailed', 'retry-detailed', 'retry'],
      ['retry-detailed', 'retry-body', 'retryBody'],
      ['retry-body', 'exception-detailed', 'exception'],
      ['exception-detailed', 'protected-processing', 'try'],
      ['protected-processing', 'operations-detailed', 'operations'],
      ['operations-detailed', 'iteration-body', 'iterationBody'],
      ['iteration-body', 'skip-decision', 'skip'],
      ['skip-decision', 'skip-expanded', 'skipBranch'],
      ['iteration-body', 'switch-detailed', 'switch'],
      ['switch-detailed', 'withdraw-case', 'case-WITHDRAW'],
      ['protected-processing', 'persistence-decision', 'persistence'],
      ['persistence-decision', 'processed-branch', 'someOps'],
      ['processed-branch', 'dry-run-decision', 'dry'],
      ['dry-run-decision', 'save-branch', 'dryNo'],
      ['save-branch', 'save-await', 'awaitSave'],
    ] as const;
    for (const [from, to, key] of routes)
      this.#test(`focus ${from} → ${to}`, () => this.#focus(from, to, key));
    // Finally is shown collapsed in a separate focused view; the exact navigation action
    // opens detailed view. The extra overview change is intentional.
    this.#add('cleanup-detailed', 'finally');
    this.#test('focus cleanup then change detail', () => {
      this.#focus('exception-detailed', 'cleanup-detailed', 'finally');
      assert.equal(
        this.#scene('cleanup-detailed').scopeId,
        this.#scene('cleanup-collapsed').scopeId,
      );
      this.#steps.push({
        from: 'cleanup-detailed',
        to: 'cleanup-collapsed',
        kind: 'detail-change',
        canonicalSupportIds: [this.#id('finally')],
        implementation: 'reference-reprojection',
      });
    });
    this.#test('same scope for expanded, collapsed and budget fallback', () => {
      const a = this.#scene('skip-expanded'),
        b = this.#scene('skip-collapsed'),
        c = this.#scene('budget-fallback');
      assert.equal(a.scopeId, b.scopeId);
      assert.equal(a.scopeId, c.scopeId);
      assert.notEqual(a.sceneId, b.sceneId);
      assert.notEqual(a.sceneId, c.sceneId);
      this.#steps.push(
        {
          from: 'skip-expanded',
          to: 'skip-collapsed',
          kind: 'detail-change',
          canonicalSupportIds: [this.#id('skipBranch')],
          implementation: 'reference-reprojection',
        },
        {
          from: 'skip-expanded',
          to: 'budget-fallback',
          kind: 'budget-change',
          canonicalSupportIds: [this.#id('skipBranch')],
          implementation: 'reference-reprojection',
        },
      );
    });
    this.#test('return frames restore selection, viewport and inspector section exactly', () => {
      const a: Frame = {
        sceneId: this.#scene('protected-processing').sceneId,
        selectionId: this.#node('protected-processing', 'operations').id,
        expandedNodeIds: [],
        viewport: { x: 120, y: -82, zoom: 1.25 },
        inspectorSection: 'overview',
      };
      const b: Frame = {
        sceneId: this.#scene('operations-detailed').sceneId,
        selectionId: this.#node('operations-detailed', 'iterationBody').id,
        expandedNodeIds: [],
        viewport: { x: 9, y: 22, zoom: 0.9 },
        inspectorSection: 'subjects',
      };
      const stack = new ReturnFrames();
      stack.push(a);
      stack.push(b);
      assert.deepEqual(stack.back(), b);
      assert.deepEqual(stack.back(), a);
      assert.throws(() => stack.back());
    });
    this.#test('branch continue keeps exact transition across collapse', () => {
      const get = (n: string) => {
        const s = this.#graph(n),
          e = s.edges.find(
            (e) => e.kind === 'control-flow' && e.qualifier.transitionKind === 'continue',
          );
        assert(e?.kind === 'control-flow');
        const p = s.ports.find((p) => p.id === e.targetPortId);
        assert(p);
        return [e.transitionId, p.endpointId];
      };
      assert.deepEqual(get('skip-expanded'), get('skip-collapsed'));
      assert.equal(get('skip-expanded')[1], this.#id('iterationTest'));
    });
    this.#test('all four cleanup tokens and independent cleanup error preserved', () => {
      const g = this.#graph('cleanup-collapsed');
      const tokens = g.edges
        .flatMap((e) =>
          e.kind === 'control-flow' &&
          e.qualifier.transitionKind === 'finally-resume' &&
          e.qualifier.cleanup
            ? [e.qualifier.cleanup.token]
            : [],
        )
        .sort();
      assert.deepEqual(tokens, [
        'handler-exception',
        'next-attempt',
        'propagate-error',
        'return-result',
      ]);
      assert(
        g.edges.some(
          (e) => e.kind === 'control-flow' && e.qualifier.transitionKind === 'exception',
        ),
      );
    });
    this.#test('save inspector remains unresolved without effect edge', () => {
      const s = this.#graph('save-await'),
        n = this.#node('save-await', 'save');
      const view = this.#overview('save-overview', 'save-await', { kind: 'node', id: n.id });
      assert(view.section === 'overview' && view.data.detail.kind === 'invocation');
      assert.equal(view.data.detail.resolution, 'unresolved');
      assert(view.data.roles.some((r) => r.basis === 'inferred'));
      assert(s.edges.every((e) => e.kind === 'control-flow'));
    });
    this.#test(
      'all 18 original inspector cases reproduce exactly against their pinned scenes',
      () => {
        const cases = ReferenceInputs.inspections(
          this.#read('../inspector/fixtures/inspector-cases.json'),
        );
        for (const [key, c] of Object.entries(cases)) {
          const s = Object.values(this.#scenes).find((s) => s.sceneId === c.request.sceneId);
          assert(s, key);
          assert.equal(c.request.snapshotId, this.#snapshot.snapshotId);
          assert.equal(c.response.sceneId, s.sceneId);
          assert.deepEqual(c.request.selection, c.response.selection);
          assert.deepEqual(
            this.#inspector(s).inspect(c.request),
            c.response,
            `inspector regression: ${key}`,
          );
        }
        const source = cases['claim-source']?.response;
        assert(source?.section === 'source' && source.data.status === 'verified');
        assert.match(source.data.excerpt, /await this\.repository\.save\(account\)/);
      },
    );
    const inputPaths = [
      '@narys/semantic-model/fixtures/bank-account.sir.json',
      '@narys/semantic-model/fixtures/bank-account.ts',
      '../mapping-registry.json',
      '../contract/generated/policy-pins.json',
      '../contract/generated/projection-scene.schema.json',
      '../contract/generated/projection-request.schema.json',
      '../inspector/schemas/inspector-request.schema.json',
      '../inspector/schemas/inspector-response.schema.json',
      '../inspector/fixtures/inspector-cases.json',
      '../contract/src/reference.ts',
      '../inspector/src/reference.ts',
      ...originals.map((n) => `../contract/fixtures/${n}.scene.json`),
    ];
    const manifest = {
      version: this.#scene('service-capabilities').schemaVersion,
      snapshotId: this.#snapshot.snapshotId,
      sourceStatus: 'fixture',
      routePolicy: 'direct-anchor-reference; production route and inline expansion pending',
      inputs: Object.fromEntries(inputPaths.map((p) => [p, this.#digest(p)])),
      scenes: Object.fromEntries(
        Object.entries(this.#scenes).map(([name, s]) => [
          name,
          {
            file: originals.includes(name)
              ? `../contract/fixtures/${name}.scene.json`
              : `fixtures/${name}.scene.json`,
            sceneId: s.sceneId,
            scopeId: s.scopeId,
            kind: s.kind,
            ...(s.kind === 'graph'
              ? { nodes: s.nodes.length, edges: s.edges.length }
              : { members: s.page.totalKnown }),
          },
        ]),
      ),
      steps: this.#steps,
      inspections: this.#inspections,
    };
    const generate = process.argv.includes('--generate');
    for (const [name, s] of Object.entries(this.#scenes))
      if (!originals.includes(name)) {
        const path = `fixtures/${name}.scene.json`;
        if (generate) writeFileSync(resolve(this.#dir, path), JSON.stringify(s, null, 2) + '\n');
        else assert.deepEqual(this.#read(path), s);
      }
    if (generate)
      writeFileSync(resolve(this.#dir, 'journey.json'), JSON.stringify(manifest, null, 2) + '\n');
    else assert.deepEqual(this.#read('journey.json'), manifest);
    console.log(
      `PASS ${this.#count} checks; ${Object.keys(this.#scenes).length} scenes; ${this.#steps.length} journey transitions; ${Object.keys(this.#inspections).length} regenerated inspector views`,
    );
  }
}
await SirReferenceFiles.prepare();
new Journey().run();
