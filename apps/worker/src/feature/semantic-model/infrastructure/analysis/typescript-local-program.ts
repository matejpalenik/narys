import ts from 'typescript';

/** A sealed, single-file program with no imports, libraries or host access. */
export class TypeScriptLocalProgram {
  private constructor() {}

  public static open(
    file: string,
    text: string,
  ): { source: ts.SourceFile; program: ts.Program } | undefined {
    if (!/\.[cm]?tsx?$/u.test(file)) return;
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const program = ts.createProgram(
      [file],
      {
        noResolve: true,
        strictNullChecks: true,
        noLib: true,
        types: [],
        allowNonTsExtensions: true,
      },
      {
        getSourceFile: (name) => (name === file ? source : undefined),
        fileExists: (name) => name === file,
        readFile: (name) => (name === file ? text : undefined),
        writeFile: () => {
          throw new Error('Analysis is read-only');
        },
        getDefaultLibFileName: () => '',
        getCurrentDirectory: () => '',
        getCanonicalFileName: (name) => name,
        useCaseSensitiveFileNames: () => true,
        getNewLine: () => '\n',
      },
    );
    if (program.getSyntacticDiagnostics(source).length) return;
    return { source, program };
  }
}
