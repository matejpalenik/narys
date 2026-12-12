import ts from 'typescript';
import type {
  RecordId,
  Record_ModuleReferenceResolution,
  Record_WrittenModuleReference,
} from '@narys/semantic-model';
import {
  CanonicalIdentity,
  type SourceOrigin,
} from '@narys/semantic-model/domain/canonical-identity';
import { RecordKinds } from '@narys/semantic-model/vocabulary';
import type { StructuralKnowledge } from '../../domain/structural-knowledge';

interface ModuleReference {
  readonly record: Record_WrittenModuleReference;
  readonly locatedModuleId: RecordId<typeof RecordKinds.SourceModule> | undefined;
}

/** Records written import and re-export names with checked local module resolution. */
export class TypeScriptModuleReferences {
  readonly #origin: SourceOrigin;
  readonly #checker: ts.TypeChecker;
  readonly #knowledge: StructuralKnowledge;
  readonly #moduleId: (
    source: ts.SourceFile,
  ) => RecordId<typeof RecordKinds.SourceModule> | undefined;
  readonly #span: (node: ts.Node) => RecordId<typeof RecordKinds.SourceSpan>;

  public constructor(
    origin: SourceOrigin,
    checker: ts.TypeChecker,
    knowledge: StructuralKnowledge,
    moduleId: (source: ts.SourceFile) => RecordId<typeof RecordKinds.SourceModule> | undefined,
    span: (node: ts.Node) => RecordId<typeof RecordKinds.SourceSpan>,
  ) {
    this.#origin = origin;
    this.#checker = checker;
    this.#knowledge = knowledge;
    this.#moduleId = moduleId;
    this.#span = span;
  }

  public establish(sources: readonly ts.SourceFile[]): void {
    const references = sources.flatMap((source) => this.#references(source));
    const reexports = new Map<string, ModuleReference[]>();
    for (const reference of references) {
      this.#knowledge.establish(reference.record);
      if (reference.record.moduleReferenceKind !== 're-export') continue;
      const key = CanonicalIdentity.tuple([
        reference.record.moduleId,
        reference.record.writtenLocalName,
      ]);
      const alternatives = reexports.get(key) ?? [];
      alternatives.push(reference);
      reexports.set(key, alternatives);
    }
    const resolutions = new Map<string, Record_ModuleReferenceResolution>();
    for (const reference of references) this.#resolve(reference, reexports, resolutions);
    for (const resolution of resolutions.values()) this.#knowledge.establish(resolution);
  }

  #references(source: ts.SourceFile): readonly ModuleReference[] {
    const moduleId = this.#moduleId(source);
    if (moduleId === undefined) return [];
    return source.statements.flatMap((statement): readonly ModuleReference[] => {
      if (!ts.isImportDeclaration(statement) && !ts.isExportDeclaration(statement)) return [];
      const { moduleSpecifier } = statement;
      if (moduleSpecifier === undefined || !ts.isStringLiteralLike(moduleSpecifier)) return [];
      const symbol =
        moduleSpecifier.text.startsWith('./') || moduleSpecifier.text.startsWith('../')
          ? this.#checker.getSymbolAtLocation(moduleSpecifier)
          : undefined;
      const declaration = symbol?.declarations?.find(ts.isSourceFile);
      const locatedModuleId = declaration === undefined ? undefined : this.#moduleId(declaration);
      const names = new Set(
        symbol === undefined || declaration === undefined
          ? []
          : this.#checker.getExportsOfModule(symbol).flatMap(({ name, declarations }) =>
              // The checker can enumerate names contributed by ambiguous wildcard exports.
              declarations?.some((entry) => entry.getSourceFile() === declaration) === true
                ? [name]
                : [],
            ),
      );
      const kind = ts.isImportDeclaration(statement) ? 'import' : 're-export';
      return this.#names(statement).map(({ node, local, exported, typeOnly }) => {
        const evidenceIds = [this.#span(node)];
        const identity = {
          policy: 'source-occurrence' as const,
          key: CanonicalIdentity.tuple([
            moduleId,
            node.getStart(),
            node.getEnd(),
            kind,
            local,
            exported,
          ]),
        };
        return {
          record: {
            id: CanonicalIdentity.recordId<typeof RecordKinds.WrittenModuleReference>(
              this.#origin,
              identity,
            ),
            kind: RecordKinds.WrittenModuleReference,
            identity,
            moduleId,
            evidenceIds,
            moduleSpecifier: moduleSpecifier.text,
            writtenLocalName: local,
            referencedExportName: exported,
            moduleReferenceKind: kind,
            ...(typeOnly ? { moduleReferenceUsage: 'type-only' as const } : {}),
          },
          locatedModuleId: exported === '*' || names.has(exported) ? locatedModuleId : undefined,
        };
      });
    });
  }

  #names(statement: ts.ImportDeclaration | ts.ExportDeclaration): readonly {
    readonly node: ts.Node;
    readonly local: string;
    readonly exported: string;
    readonly typeOnly: boolean;
  }[] {
    if (ts.isExportDeclaration(statement)) {
      const clause = statement.exportClause;
      if (clause === undefined)
        return [{ node: statement, local: '*', exported: '*', typeOnly: statement.isTypeOnly }];
      if (ts.isNamespaceExport(clause))
        return [
          { node: clause, local: clause.name.text, exported: '*', typeOnly: statement.isTypeOnly },
        ];
      return clause.elements.map((node) => ({
        node,
        local: node.name.text,
        exported: node.propertyName?.text ?? node.name.text,
        typeOnly: statement.isTypeOnly || node.isTypeOnly,
      }));
    }
    const clause = statement.importClause;
    if (clause === undefined) return [];
    const defaults =
      clause.name === undefined
        ? []
        : [
            {
              node: clause.name,
              local: clause.name.text,
              exported: 'default',
              typeOnly: clause.isTypeOnly,
            },
          ];
    const group = clause.namedBindings;
    if (group === undefined) return defaults;
    if (ts.isNamespaceImport(group))
      return [
        ...defaults,
        { node: group, local: group.name.text, exported: '*', typeOnly: clause.isTypeOnly },
      ];
    return [
      ...defaults,
      ...group.elements.map((node) => ({
        node,
        local: node.name.text,
        exported: node.propertyName?.text ?? node.name.text,
        typeOnly: clause.isTypeOnly || node.isTypeOnly,
      })),
    ];
  }

  #resolve(
    initial: ModuleReference,
    reexports: ReadonlyMap<string, readonly ModuleReference[]>,
    resolutions: Map<string, Record_ModuleReferenceResolution>,
  ): void {
    const active = new Set<string>();
    const path: ModuleReference[] = [];
    let current = initial;
    let continuation: Record_ModuleReferenceResolution | undefined;
    let resolved = false;
    for (;;) {
      const { record, locatedModuleId } = current;
      continuation = resolutions.get(record.id);
      if (continuation !== undefined) {
        resolved = continuation.outcome === 'resolved';
        break;
      }
      if (active.has(record.id)) break;
      active.add(record.id);
      path.push(current);
      if (locatedModuleId === undefined) break;
      const matching = reexports.get(
        CanonicalIdentity.tuple([locatedModuleId, record.referencedExportName]),
      );
      if (record.referencedExportName === '*' || matching === undefined) {
        resolved = true;
        break;
      }
      const [next] = matching;
      if (matching.length !== 1 || next === undefined) break;
      current = next;
    }
    for (const { record, locatedModuleId } of path.reverse()) {
      const identity = {
        policy: 'contextual-finding' as const,
        key: CanonicalIdentity.tuple([record.id, 'module-resolution']),
      };
      const base = {
        id: CanonicalIdentity.recordId<typeof RecordKinds.ModuleReferenceResolution>(
          this.#origin,
          identity,
        ),
        kind: RecordKinds.ModuleReferenceResolution,
        identity,
        referenceId: record.id,
        evidenceIds: record.evidenceIds,
      };
      const resolution: Record_ModuleReferenceResolution =
        resolved && locatedModuleId !== undefined
          ? {
              ...base,
              outcome: 'resolved',
              locatedModuleId,
              ...(continuation === undefined ? {} : { nextResolutionId: continuation.id }),
            }
          : { ...base, outcome: 'unresolved' };
      resolutions.set(record.id, resolution);
      continuation = resolution;
    }
  }
}
