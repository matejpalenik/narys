import type { Node } from 'web-tree-sitter';
import { SourceLanguage, SourceSyntax } from './source-syntax';

/** An unambiguous import name candidate within a Python module. */
export interface PythonImport {
  readonly module: string;
  readonly imported: string;
  readonly local: string;
  readonly typeOnly: boolean;
}

/** An assignment with an optional annotation and a direct call value. */
export interface PythonAssignment {
  readonly name: string;
  readonly value: string | undefined;
  readonly annotation: string | undefined;
  readonly factory: string | undefined;
  readonly constructorArgument: string | undefined;
  readonly startLine: number;
  readonly endLine: number;
}

/** Explicit functions and assignments from a top-level Python class. */
export interface PythonClass {
  readonly name: string;
  readonly methods: readonly string[];
  readonly assignments: readonly PythonAssignment[];
  readonly initializations: readonly PythonAssignment[];
  readonly initializerReceiver: string | undefined;
}

/** The Python module facts needed to follow a configured default method. */
export interface PythonModule {
  readonly imports: readonly PythonImport[];
  readonly classes: readonly PythonClass[];
  readonly ambiguousBindings: ReadonlySet<string>;
  readonly assignments: readonly PythonAssignment[];
}

const bindingSyntax = [
  'assignment',
  'augmented_assignment',
  'named_expression',
  'import_statement',
  'import_from_statement',
  'function_definition',
  'class_definition',
  'for_statement',
  'as_pattern',
];

const identifier = /^[\p{ID_Start}_][\p{ID_Continue}]*$/u;

/** Reads the small, explicit Python syntax subset used by provider binding checks. */
export class PythonSyntax {
  private constructor() {}

  /** Collects direct module and class declarations, including explicit type-only imports. */
  static read(root: Node): PythonModule {
    const explicitImports = new Map<Node, boolean>();
    for (const node of root.namedChildren) {
      if (node.type === 'import_statement' || node.type === 'import_from_statement') {
        explicitImports.set(node, false);
      } else if (
        node.type === 'if_statement' &&
        ['TYPE_CHECKING', 't.TYPE_CHECKING', 'typing.TYPE_CHECKING'].includes(
          node.childForFieldName('condition')?.text ?? '',
        )
      ) {
        for (const child of node.childForFieldName('consequence')?.namedChildren ?? []) {
          if (child.type === 'import_statement' || child.type === 'import_from_statement') {
            explicitImports.set(child, true);
          }
        }
      }
    }
    const directImportIds = new Set([...explicitImports.keys()].map(({ id }) => id));
    const assignments = this.assignments(root);
    const ambiguousBindings = new Set(
      root.descendantsOfType(bindingSyntax).flatMap((node) => {
        if (directImportIds.has(node.id) || SourceSyntax.owner(node, SourceLanguage.python))
          return [];
        if (node.type === 'assignment' && node.parent?.parent?.id === root.id) return [];
        return this.bindingNames(node);
      }),
    );
    return {
      imports: [...explicitImports].flatMap(([node, typeOnly]) => this.imports(node, typeOnly)),
      classes: root.namedChildren.flatMap((node) => {
        const declaration = this.classFacts(node);
        return declaration === undefined ? [] : [declaration];
      }),
      assignments,
      ambiguousBindings,
    };
  }

  /** Requires that an imported receiver has no parameter, local assignment or import of the same name. */
  static unshadowed(owner: Node, name: string): boolean {
    const parameters = owner.childForFieldName('parameters');
    if (
      parameters?.namedChildren.some(
        (parameter) =>
          parameter.text === name ||
          parameter.childForFieldName('name')?.text === name ||
          parameter.descendantsOfType('identifier').some((item) => item.text === name),
      )
    )
      return false;
    const body = owner.childForFieldName('body');
    if (!body) return false;
    return !body
      .descendantsOfType(bindingSyntax)
      .some((node) => this.bindingNames(node).includes(name));
  }

  private static bindingNames(node: Node): readonly string[] {
    if (node.type === 'import_statement' || node.type === 'import_from_statement') {
      return this.imports(node, false).map(({ local }) => local);
    }
    const binding =
      node.childForFieldName('left') ??
      node.childForFieldName('name') ??
      node.childForFieldName('alias');
    if (binding?.type === 'pattern_list') {
      return binding.descendantsOfType('identifier').map(({ text }) => text);
    }
    return binding === null ? [] : [binding.text];
  }

  private static imports(node: Node, typeOnly: boolean): PythonImport[] {
    if (node.type !== 'import_statement' && node.type !== 'import_from_statement') return [];
    const from = node.childForFieldName('module_name')?.text;
    return node.childrenForFieldName('name').flatMap((name) => {
      const symbol = name.childForFieldName('name')?.text ?? name.text;
      const local = name.childForFieldName('alias')?.text ?? symbol;
      if (!identifier.test(local)) return [];
      return [
        { module: from ?? symbol, imported: from === undefined ? '' : symbol, local, typeOnly },
      ];
    });
  }

  private static classFacts(node: Node): PythonClass | undefined {
    if (node.type !== 'class_definition') return undefined;
    const name = node.childForFieldName('name')?.text;
    const body = node.childForFieldName('body');
    if (!name || !body) return undefined;
    const functions = body.namedChildren.filter((child) => child.type === 'function_definition');
    const initializers = functions.filter(
      (child) => child.childForFieldName('name')?.text === '__init__',
    );
    const initializer = initializers.length === 1 ? initializers[0] : undefined;
    const initializationBody = initializer?.childForFieldName('body');
    return {
      name,
      methods: functions.flatMap((child) => child.childForFieldName('name')?.text ?? []),
      assignments: this.assignments(body),
      initializations: initializationBody ? this.assignments(initializationBody) : [],
      initializerReceiver: initializer?.childForFieldName('parameters')?.namedChild(0)?.text,
    };
  }

  private static assignments(body: Node): PythonAssignment[] {
    return body.namedChildren.flatMap((statement) => {
      if (statement.type !== 'expression_statement' || statement.namedChildCount !== 1) return [];
      const node = statement.namedChild(0);
      if (!node || node.type !== 'assignment') return [];
      const name = node.childForFieldName('left')?.text;
      if (!name) return [];
      const right = node.childForFieldName('right');
      const type = node.childForFieldName('type');
      const annotation = type?.namedChild(0);
      const argument = right?.childForFieldName('arguments');
      return [
        {
          name,
          value: right?.text,
          annotation:
            annotation?.type === 'string'
              ? annotation.descendantsOfType('string_content')[0]?.text
              : annotation?.text,
          factory: right?.type === 'call' ? right.childForFieldName('function')?.text : undefined,
          constructorArgument:
            argument?.namedChildCount === 1 ? argument.namedChild(0)?.text : undefined,
          startLine: node.startPosition.row + 1,
          endLine: Math.max(
            node.startPosition.row + 1,
            node.endPosition.row + Number(node.endPosition.column > 0),
          ),
        },
      ];
    });
  }
}
