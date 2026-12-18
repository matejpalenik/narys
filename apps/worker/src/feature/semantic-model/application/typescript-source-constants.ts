import ts from 'typescript';

export type SourceConstant =
  { readonly kind: 'undefined' } | { readonly kind: 'initializer'; readonly value: ts.Expression };

/** Resolves immutable names in one pinned file, without reading imports or library files. */
export class TypeScriptSourceConstants {
  readonly #source: ts.SourceFile;
  #checker: Pick<ts.TypeChecker, 'getSymbolAtLocation'> | undefined;

  public constructor(source: ts.SourceFile, checker?: Pick<ts.TypeChecker, 'getSymbolAtLocation'>) {
    this.#source = source;
    this.#checker = checker;
  }

  public resolve(reference: ts.Identifier): SourceConstant | undefined {
    const checker = (this.#checker ??= this.#bind());
    const symbol = checker.getSymbolAtLocation(reference);
    if (reference.text === 'undefined' && !symbol?.declarations?.length)
      return { kind: 'undefined' };
    const declaration = symbol?.valueDeclaration;
    if (
      declaration === undefined ||
      declaration.getSourceFile() !== this.#source ||
      !ts.isVariableDeclaration(declaration) ||
      !ts.isIdentifier(declaration.name) ||
      declaration.initializer === undefined ||
      declaration.end > reference.getStart(this.#source) ||
      !ts.isVariableDeclarationList(declaration.parent) ||
      (declaration.parent.flags & ts.NodeFlags.Const) === 0
    )
      return undefined;
    return { kind: 'initializer', value: declaration.initializer };
  }

  #bind(): ts.TypeChecker {
    const source = this.#source;
    const file = source.fileName.startsWith('/') ? source.fileName : `/${source.fileName}`;
    const host: ts.CompilerHost = {
      getSourceFile: (name) => (name === file ? source : undefined),
      fileExists: (name) => name === file,
      readFile: (name) => (name === file ? source.text : undefined),
      getDefaultLibFileName: () => '',
      getCurrentDirectory: () => '/',
      getCanonicalFileName: (name) => name,
      useCaseSensitiveFileNames: () => true,
      getNewLine: () => '\n',
      writeFile: () => undefined,
    };
    return ts
      .createProgram(
        [file],
        {
          noLib: true,
          noResolve: true,
          noEmit: true,
          types: [],
          allowJs: true,
          target: ts.ScriptTarget.Latest,
        },
        host,
      )
      .getTypeChecker();
  }
}
