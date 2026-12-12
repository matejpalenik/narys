import ts from 'typescript';

/** Locates references to one parameter, including uses captured by a nested callable. */
export class TypeScriptParameterReferences {
  public static find(
    checker: ts.TypeChecker,
    body: ts.Block,
    parameter: ts.ParameterDeclaration,
  ): { node: ts.Identifier; captured: boolean }[] {
    const references: { node: ts.Identifier; captured: boolean }[] = [];
    if (!ts.isIdentifier(parameter.name)) return references;
    const name = parameter.name.text;
    const enter = (node: ts.Node, captured: boolean): void => {
      const nested = captured || ts.isFunctionLike(node) || ts.isClassLike(node);
      if (ts.isIdentifier(node) && node.text === name) {
        const parent = node.parent;
        const symbol = ts.isShorthandPropertyAssignment(parent)
          ? checker.getShorthandAssignmentValueSymbol(parent)
          : checker.getSymbolAtLocation(node);
        if (symbol?.valueDeclaration === parameter) references.push({ node, captured: nested });
      }
      node.forEachChild((child) => enter(child, nested));
    };
    enter(body, false);
    return references;
  }
}
