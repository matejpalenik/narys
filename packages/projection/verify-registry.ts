import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SirReferenceFiles } from './reference-sir-files.ts';

type Json = Record<string, any>;

class ProjectionRegistryVerifier {
  public static json(path: string): Json {
    return JSON.parse(readFileSync(path, 'utf8')) as Json;
  }
  public static equalSet(
    actual: Iterable<string>,
    expected: Iterable<string>,
    label: string,
  ): void {
    assert.deepEqual([...new Set(actual)].sort(), [...new Set(expected)].sort(), label);
  }
  public static verify(directory: string, executable: string): void {
    const registry = this.json(resolve(directory, 'mapping-registry.json'));
    for (const [path, expected] of Object.entries(registry.sourcePins)) {
      assert.equal(
        createHash('sha256')
          .update(readFileSync(SirReferenceFiles.path(path, executable)))
          .digest('hex'),
        expected,
        `source pin: ${path}`,
      );
    }
    const model = readFileSync(resolve(executable, 'generated/model.ts'), 'utf8');
    const mapping = this.json(SirReferenceFiles.path('inputs/ontology-mapping.json', executable));
    const extensions = this.json(
      SirReferenceFiles.path('inputs/extension-registry.json', executable),
    );
    const snapshot = this.json(resolve(executable, 'generated/bank-account.sir.json'));
    assert.equal(registry.sirSchemaVersion, snapshot.schemaVersion);
    const lines = model.split('\n');
    const literalKinds = (text: string): string[] =>
      (text.match(/"[^"]+"/g) ?? []).map((literal) => literal.slice(1, -1));
    const recordKinds = lines.find((line) => line.startsWith('export type RecordKind = '));
    assert(recordKinds, 'missing RecordKind declaration');
    const kinds = literalKinds(recordKinds);
    const discriminators = (prefix: string): Map<string, string> =>
      new Map(
        lines
          .filter((line) => line.startsWith(prefix))
          .map((line) => {
            const kind = line.match(/"kind": "([^"]+)"/)?.[1];
            assert(kind, `missing kind for ${prefix}`);
            return [kind, line];
          }),
      );
    const facets = discriminators('export type Facet_');
    const associations = discriminators('export type Association_');
    this.equalSet(Object.keys(registry.recordKinds), kinds, 'record kinds');
    this.equalSet(Object.keys(registry.facets), facets.keys(), 'facet kinds');
    this.equalSet(Object.keys(registry.associations), associations.keys(), 'association kinds');
    const classes = new Map<string, Json>(mapping.classes.map((c: Json) => [c.kind, c]));
    const props = new Map<string, Json>(
      mapping.properties
        .filter((p: Json) => p.representation === 'association')
        .map((p: Json) => [p.logicalMapping.split('(')[0], p]),
    );
    for (const module of Object.values(extensions.modules) as Json[]) {
      for (const c of module.classes) classes.set(c.kind, c);
      for (const p of module.properties)
        if (p.representation === 'typed-association') props.set(p.kind, p);
    }
    const roles = new Map<string, Json>(mapping.semanticRoleRegistry.map((r: Json) => [r.iri, r]));
    this.equalSet(Object.keys(registry.semanticRoles), roles.keys(), 'role registry');
    const icons = new Set(
      readdirSync(resolve(directory, 'assets/icons'))
        .filter((file) => file.endsWith('.svg'))
        .map((file) => file.slice(0, -4)),
    );
    const icon = (name: string): void => {
      assert(icons.has(name), `missing SVG: ${name}`);
    };
    for (const p of Object.values(registry.projectionKinds) as Json[]) icon(p.icon);
    for (const [kind, p] of Object.entries(registry.recordKinds) as [string, Json][]) {
      assert.equal(p.ontologyIri, classes.get(kind)!.iri, kind);
      assert(
        ['component', 'conditional', 'contributor', 'relationship', 'inspector'].includes(
          p.disposition,
        ),
        kind,
      );
      if (['component', 'conditional'].includes(p.disposition)) {
        assert(Object.hasOwn(registry.projectionKinds, p.projectionKind), kind);
        assert.equal(p.primaryIdentity, 'record-id');
        icon(p.icon);
      } else {
        assert.equal(p.projectionKind, null, kind);
        assert.equal(p.primaryIdentity, null, kind);
      }
      if (p.sourceMode === 'source-described-scenario-or-external-observation-only')
        assert.equal(p.disposition, 'inspector', kind);
    }
    for (const [kind, f] of Object.entries(registry.facets) as [string, Json][]) {
      assert.equal(f.ontologyIri, classes.get(kind)!.iri, kind);
      assert.equal(f.identity, 'same-primary-record', kind);
      this.equalSet(f.allowedPrimaryCoreKinds, classes.get(kind)!.allowedPrimaryCoreKinds, kind);
      for (const primary of f.allowedPrimaryCoreKinds) assert(kinds.includes(primary), kind);
      if (f.iconOverride) icon(f.iconOverride);
    }
    for (const [kind, p] of Object.entries(registry.associations) as [string, Json][]) {
      assert.equal(p.ontologyIri, props.get(kind)!.iri, kind);
      assert(
        ['containment', 'edge-candidate', 'contributor', 'inspector'].includes(p.disposition),
        kind,
      );
      const line = associations.get(kind)!;
      for (const field of ['sourceId', 'targetId']) {
        const label = `${kind}:${field}`;
        const endpoint = line.match(new RegExp(`"${field}": RecordId<([^>]+)>`))?.[1];
        assert(endpoint, label);
        this.equalSet(p[`${field}Kinds`], literalKinds(endpoint), label);
      }
    }
    for (const [iri, role] of Object.entries(registry.semanticRoles) as [string, Json][]) {
      assert.equal(role.label, roles.get(iri)!.label);
      icon(role.icon);
    }
    const manifest = this.json(resolve(directory, 'diagram-index.json'));
    assert.equal(manifest.snapshotId, snapshot.snapshotId);
    const records = new Map<string, Json>(snapshot.records.map((r: Json) => [r.id, r]));
    const fixtureKey = (id: string): string => records.get(id)!.identity.key.split(':').at(-1);
    const fixtureAssociations = new Set(snapshot.associations.map((a: Json) => a.id));
    let recordRefs = 0,
      flowRefs = 0,
      associationRefs = 0;
    for (const d of manifest.diagrams) {
      const svg = readFileSync(resolve(directory, d.path), 'utf8');
      assert(svg.includes('<svg') && svg.includes('</svg>'), d.path);
      for (const r of d.records) {
        assert.equal(records.get(r.recordId)?.kind, r.kind, d.path);
        assert.equal(fixtureKey(r.recordId), r.fixtureKey, d.path);
        recordRefs++;
      }
      for (const t of d.representedTransitions) {
        const r = records.get(t.id)!;
        assert.equal(r.kind, 'ControlFlowTransition', d.path);
        assert.equal(fixtureKey(t.id), t.fixtureKey);
        assert.equal(fixtureKey(r.sourceId), t.from);
        assert.equal(fixtureKey(r.targetId), t.to);
        assert.equal(r.transitionKind, t.transitionKind);
        assert.deepEqual(r.guardId ?? null, t.guardId ?? null);
        assert.deepEqual(r.cleanup ?? null, t.cleanup ?? null);
        flowRefs++;
      }
      for (const id of d.associationIds) {
        assert(fixtureAssociations.has(id), d.path);
        associationRefs++;
      }
    }
    console.log(
      JSON.stringify(
        {
          result: 'pass',
          recordKinds: kinds.length,
          facets: facets.size,
          associationKinds: associations.size,
          semanticRoles: roles.size,
          projectionKinds: Object.keys(registry.projectionKinds).length,
          icons: icons.size,
          diagrams: manifest.diagrams.length,
          fixtureRecordReferences: recordRefs,
          fixtureTransitionReferences: flowRefs,
          fixtureAssociationReferences: associationRefs,
        },
        null,
        2,
      ),
    );
  }
}
const directory = dirname(fileURLToPath(import.meta.url));
const executable = process.argv[2] ? resolve(process.argv[2]) : SirReferenceFiles.executable;
await SirReferenceFiles.prepare(executable);
ProjectionRegistryVerifier.verify(directory, executable);
