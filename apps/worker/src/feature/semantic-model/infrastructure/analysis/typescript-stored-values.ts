import ts from 'typescript';
import { TypeScriptExpressionValue } from '../../application/typescript-expression-value';
import { TypeScriptRuntimeExpression } from '../../application/typescript-runtime-expression';
import type { TypeScriptValueReferences } from './typescript-value-references';

type Key = string | undefined;
type Alternatives = readonly (ts.Expression | undefined)[];
interface Read {
  readonly value: ts.Expression | undefined;
  readonly path: readonly Key[];
}

interface StoredValues {
  readonly values: ReadonlySet<ts.Expression>;
  readonly traversed: ReadonlySet<ts.Expression>;
  readonly incomplete: boolean;
}

/** Follows possible values through supported bindings and aggregate storage. */
export class TypeScriptStoredValues {
  static readonly #maxReads = 64;
  readonly #references: TypeScriptValueReferences;
  readonly #isTracked: (storage: ts.ArrayLiteralExpression | ts.ObjectLiteralExpression) => boolean;
  readonly #declaredValues: (expression: ts.Expression) => Alternatives;
  readonly #stores = new Map<
    ts.ArrayLiteralExpression | ts.ObjectLiteralExpression,
    Map<Key, Alternatives>
  >();
  #storesMayBeIncomplete = false;

  public constructor(
    references: TypeScriptValueReferences,
    declaredValues: (expression: ts.Expression) => Alternatives,
    isTracked: (storage: ts.ArrayLiteralExpression | ts.ObjectLiteralExpression) => boolean,
  ) {
    this.#references = references;
    this.#declaredValues = declaredValues;
    this.#isTracked = isTracked;
  }

  public write(
    storage: ts.ArrayLiteralExpression | ts.ObjectLiteralExpression,
    key: Key,
    value: ts.Expression | undefined,
  ): boolean {
    const slots = this.#stores.get(storage) ?? new Map<Key, Alternatives>();
    const previous = slots.get(key) ?? [];
    if (previous.includes(value)) return false;
    slots.set(key, [...previous, value]);
    this.#stores.set(storage, slots);
    return true;
  }

  public markIncomplete(): void {
    this.#storesMayBeIncomplete = true;
  }

  public read(expression: ts.Expression, path: readonly Key[] = []): StoredValues {
    const pending: Read[] = [{ value: expression, path }];
    const visited = new Map<ts.Expression, Set<string>>();
    const traversed = new Set<ts.Expression>();
    const values = new Set<ts.Expression>();
    let incomplete = false;
    for (let index = 0; index < pending.length; index += 1) {
      if (index >= TypeScriptStoredValues.#maxReads) return { values, traversed, incomplete: true };
      const read = pending[index];
      if (read?.value === undefined) {
        incomplete = true;
        continue;
      }
      const { path } = read;
      const node = TypeScriptRuntimeExpression.unwrap(read.value);
      const paths = visited.get(node) ?? new Set<string>();
      const fingerprint = JSON.stringify(path);
      if (paths.has(fingerprint)) continue;
      paths.add(fingerprint);
      visited.set(node, paths);
      traversed.add(node);
      const enqueue = (value: ts.Expression | undefined, rest = path): void => {
        if (pending.length <= TypeScriptStoredValues.#maxReads) pending.push({ value, path: rest });
      };
      if (ts.isConditionalExpression(node)) {
        const truth = TypeScriptExpressionValue.of(node.condition).truth;
        if (truth !== false) enqueue(node.whenTrue);
        if (truth !== true) enqueue(node.whenFalse);
      } else if (ts.isObjectLiteralExpression(node) || ts.isArrayLiteralExpression(node)) {
        if (path.length === 0) values.add(node);
        else {
          const found = this.#readSlots(node, path, enqueue);
          if (!found || this.#storesMayBeIncomplete || !this.#isTracked(node)) incomplete = true;
        }
      } else if (ts.isNewExpression(node) && path.length === 0) {
        values.add(node);
      } else {
        const declared = this.#declaredValues(node);
        for (const value of declared) enqueue(value);
        const declaration = this.#references.symbol(node)?.valueDeclaration;
        if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
          const guaranteedSource =
            declaration !== undefined &&
            declared.length > 0 &&
            (ts.isPropertyDeclaration(declaration) || ts.isParameter(declaration));
          if (!guaranteedSource)
            enqueue(node.expression, [this.#references.accessKey(node), ...path]);
        } else if (declaration !== undefined && ts.isBindingElement(declaration)) {
          const alias = this.#bindingRead(declaration, path);
          enqueue(alias?.value, alias?.path);
        } else if (declared.length === 0) {
          incomplete = true;
        }
      }
    }
    return { values, traversed, incomplete };
  }

  #bindingRead(binding: ts.BindingElement, rest: readonly Key[]): Read | undefined {
    const path = [...rest];
    let current = binding;
    while (path.length < TypeScriptStoredValues.#maxReads) {
      if (current.dotDotDotToken !== undefined || current.initializer !== undefined)
        return undefined;
      const pattern = current.parent;
      const key = ts.isArrayBindingPattern(pattern)
        ? String(pattern.elements.indexOf(current))
        : this.#references.propertyKey(current.propertyName ?? current.name);
      path.unshift(key);
      const declaration = pattern.parent;
      if (ts.isVariableDeclaration(declaration)) return { value: declaration.initializer, path };
      if (!ts.isBindingElement(declaration)) return undefined;
      current = declaration;
    }
    return undefined;
  }

  #readSlots(
    storage: ts.ObjectLiteralExpression | ts.ArrayLiteralExpression,
    path: readonly Key[],
    enqueue: (value: ts.Expression | undefined, path: readonly Key[]) => void,
  ): boolean {
    const [key, ...rest] = path;
    let found = false;
    for (const [written, alternatives] of this.#stores.get(storage) ?? []) {
      if (key === undefined || written === undefined || key === written) {
        for (const value of alternatives) enqueue(value, rest);
        found = true;
      }
    }
    if (ts.isArrayLiteralExpression(storage)) {
      const index = key === undefined ? undefined : Number(key);
      if (
        index !== undefined &&
        (!Number.isSafeInteger(index) || index < 0 || String(index) !== key)
      )
        return found;
      let position = 0;
      let spread = false;
      for (const element of storage.elements) {
        if (index !== undefined && index < position) break;
        if (ts.isSpreadElement(element)) {
          spread = true;
          enqueue(element.expression, [undefined, ...rest]);
          found = true;
        } else {
          if (
            !ts.isOmittedExpression(element) &&
            (index === undefined || spread || index === position)
          ) {
            enqueue(element, rest);
            found = true;
          }
          position += 1;
        }
      }
      return found;
    }
    // Later ordinary properties hide earlier values. A spread or a computed
    // name may supply the property, so retain the other possible origins.
    for (let index = storage.properties.length - 1; index >= 0; index -= 1) {
      const property = storage.properties[index];
      if (property === undefined) continue;
      if (ts.isSpreadAssignment(property)) {
        enqueue(property.expression, path);
        found = true;
        continue;
      }
      const name = this.#references.propertyKey(property.name);
      if (key !== undefined && name !== undefined && name !== key) continue;
      found = true;
      if (ts.isPropertyAssignment(property)) enqueue(property.initializer, rest);
      else if (ts.isShorthandPropertyAssignment(property)) enqueue(property.name, rest);
      else enqueue(undefined, rest);
      if (key !== undefined && key === name) break;
    }
    return found;
  }
}
