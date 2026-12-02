// Regenerate from the pinned GitHub tarball and recursive Git tree JSON:
// node scripts/generate-zipline-source-index.mjs <extracted archive> <git tree JSON>
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import ts from "typescript";

const revision = "7f2b2d0c355810a5159ee53c6fd4facbf6043988";
const [archive, gitTree] = process.argv.slice(2);
if (!archive || !gitTree) throw new Error("Provide the pinned Zipline archive directory and recursive Git tree JSON.");
const root = resolve(archive);
const tree = JSON.parse(readFileSync(gitTree, "utf8"));
if (tree.sha !== revision || tree.truncated) throw new Error("Expected the complete tree at " + revision);
const tracked = JSON.parse(readFileSync(new URL("../src/zipline-repository-files.json", import.meta.url), "utf8"));
const blobs = new Map(tree.tree.filter(entry => entry.type === "blob").map(entry => [entry.path, entry.sha]));
if (JSON.stringify([...blobs.keys()].sort()) !== JSON.stringify(tracked)) throw new Error("Repository inventory differs from Git.");
const content = new Map(tracked.map(path => {
  const bytes = readFileSync(join(root, path));
  const hash = createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
  if (hash !== blobs.get(path)) throw new Error("Source does not match pinned Git blob: " + path);
  return [path, bytes.includes(0) ? null : bytes.toString("utf8")];
}));

const executable = tracked.filter(path => /\.[cm]?[jt]sx?$/.test(path));
const configPath = join(root, "tsconfig.json");
const options = ts.parseJsonConfigFileContent(ts.readConfigFile(configPath, ts.sys.readFile).config, ts.sys, root).options;
const program = ts.createProgram(executable.map(path => join(root, path)), { ...options, incremental: false, noLib: true });
const checker = program.getTypeChecker();
const indexed = new Map();
const sourcePosition = node => {
  const file = node.getSourceFile();
  return `${relative(root, file.fileName)}:${node.getStart(file)}`;
};
const compact = text => text.replace(/\s+/g, " ").trim();
const short = text => compact(text).length > 118 ? compact(text).slice(0, 115) + "…" : compact(text);

function isRoutine(node) {
  return ts.isFunctionLike(node) && Boolean(node.body);
}

function statementLabel(expression) {
  const text = compact(expression.getText());
  if (text.length <= 76) return text;
  if (ts.isNewExpression(expression) || ts.isCallExpression(expression)) {
    const prefix = ts.isNewExpression(expression) ? "new " : "";
    return short(`${prefix}${expression.expression.getText()}(…)`);
  }
  if (ts.isAwaitExpression(expression)) return `await ${statementLabel(expression.expression)}`;
  if (ts.isBinaryExpression(expression) && expression.operatorToken.kind === ts.SyntaxKind.EqualsToken)
    return short(`${expression.left.getText()} = ${statementLabel(expression.right)}`);
  return short(text);
}

function describe(node) {
  if (isRoutine(node)) {
    if (node.name) return ["routine", node.name.getText()];
    if (ts.isConstructorDeclaration(node)) return ["routine", "constructor"];
    if (node.parent && (ts.isVariableDeclaration(node.parent) || ts.isPropertyAssignment(node.parent)))
      return ["routine", node.parent.name.getText()];
    if (node.parent && ts.isCallExpression(node.parent)) {
      const callee = node.parent.expression.getText();
      return ["routine", `${short(callee)} callback`];
    }
    return ["routine", "Function body"];
  }
  if (ts.isClassLike(node) || ts.isModuleDeclaration(node)) return ["container", node.name?.getText() ?? "Anonymous class"];
  if (ts.isIfStatement(node)) return ["decision", `If ${short(node.expression.getText())}`];
  if (ts.isConditionalExpression(node)) return ["decision", short(node.condition.getText()) + " ?"];
  if (ts.isTryStatement(node)) return ["try", "Try / catch"];
  if (ts.isCatchClause(node)) return ["branch", "Catch " + (node.variableDeclaration?.name.getText() ?? "error")];
  if (ts.isIterationStatement(node, false)) return ["loop", short(node.getText().split("\n")[0].replace(/\s*\{\s*$/, ""))];
  if (ts.isSwitchStatement(node)) return ["decision", "Switch " + short(node.expression.getText())];
  if (ts.isCaseClause(node)) return ["branch", "Case " + short(node.expression.getText())];
  if (ts.isDefaultClause(node)) return ["branch", "Default case"];
  if (ts.isReturnStatement(node)) {
    const value = node.expression;
    const label = !value ? "Return" : isRoutine(value) ? "Return function"
      : ts.isObjectLiteralExpression(value) ? "Return object" : "Return " + statementLabel(value);
    return ["return", label];
  }
  if (ts.isThrowStatement(node)) return ["throw", "Throw " + short(node.expression.getText())];
  if (ts.isBreakStatement(node) || ts.isContinueStatement(node)) return ["jump", compact(node.getText())];
  if (ts.isImportDeclaration(node)) return ["declaration", "Import " + node.moduleSpecifier.getText()];
  if (ts.isVariableStatement(node)) {
    const declarations = node.declarationList.declarations;
    const name = declarations.map(item => item.name.getText()).join(", ");
    if (declarations.length === 1 && declarations[0].initializer && isRoutine(declarations[0].initializer))
      return ["routine", name];
    if (declarations.length === 1 && declarations[0].initializer && ts.isCallExpression(declarations[0].initializer))
      return ["step", short(name + " = " + declarations[0].initializer.expression.getText() + "(…)")];
    return ["declaration", short(name)];
  }
  if (node.name && ts.isDeclaration(node)) return ["declaration", short(node.name.getText())];
  if (ts.isExpressionStatement(node)) return ["step", statementLabel(node.expression)];
  return ["step", short(node.getText().split("\n")[0]) || ts.SyntaxKind[node.kind]];
}

function firstLine(node, end = false) {
  const file = node.getSourceFile();
  return file.getLineAndCharacterOfPosition(end ? Math.max(node.getStart(), node.end - 1) : node.getStart()).line + 1;
}

function childrenInExpression(node) {
  const children = [];
  function visit(child) {
    if (isRoutine(child) || ts.isClassLike(child) || ts.isConditionalExpression(child)) children.push(encode(child));
    else ts.forEachChild(child, visit);
  }
  ts.forEachChild(node, visit);
  return children;
}

function childBlock(node) {
  return ts.isBlock(node) ? node.statements.map(encode) : [encode(node)];
}

function branch(node, label, kind = "branch") {
  return {
    key: sourcePosition(node) + ":" + label, kind, title: label,
    start: firstLine(node), end: firstLine(node, true),
    children: childBlock(node),
  };
}

function expressionGroup(label, expressions) {
  const present = expressions.filter(Boolean);
  const children = present.flatMap(node => isRoutine(node) ? [encode(node)] : childrenInExpression(node));
  if (!children.length) return [];
  return [{
    key: sourcePosition(present[0]) + ":" + label, kind: "container", title: label,
    start: firstLine(present[0]), end: firstLine(present.at(-1), true), children,
  }];
}

function routineContents(node) {
  return [
    ...childBlock(node.body),
    ...expressionGroup("Parameter defaults", node.parameters.map(parameter => parameter.initializer)),
  ];
}

function bodies(node) {
  if (isRoutine(node)) return routineContents(node);
  if (ts.isClassLike(node)) return node.members.map(encode);
  if (ts.isModuleDeclaration(node) && node.body) {
    return ts.isModuleBlock(node.body) ? node.body.statements.map(encode) : [encode(node.body)];
  }
  if (ts.isVariableStatement(node) && node.declarationList.declarations.length === 1) {
    const declaration = node.declarationList.declarations[0];
    if (declaration.initializer && isRoutine(declaration.initializer)) return routineContents(declaration.initializer);
  }
  if (ts.isIfStatement(node))
    return [branch(node.thenStatement, "When true"), ...(node.elseStatement ? [branch(node.elseStatement, "When false")] : []),
      ...expressionGroup("Condition helpers", [node.expression])];
  if (ts.isConditionalExpression(node))
    return [branch(node.whenTrue, "When true"), branch(node.whenFalse, "When false"),
      ...expressionGroup("Condition helpers", [node.condition])];
  if (ts.isTryStatement(node))
    return [branch(node.tryBlock, "Try"), ...(node.catchClause ? [encode(node.catchClause)] : []),
      ...(node.finallyBlock ? [branch(node.finallyBlock, "Finally")] : [])];
  if (ts.isIterationStatement(node, false)) return [
    branch(node.statement, "Loop body", "branch"),
    ...expressionGroup("Loop header", [node.initializer, node.condition ?? node.expression, node.incrementor]),
  ];
  if (ts.isCatchClause(node)) return childBlock(node.block);
  if (ts.isSwitchStatement(node)) return [...node.caseBlock.clauses.map(encode), ...expressionGroup("Selector helpers", [node.expression])];
  if (ts.isCaseClause(node) || ts.isDefaultClause(node) || ts.isBlock(node)) return node.statements.map(encode);
  return childrenInExpression(node);
}

function callsOf(node) {
  const calls = [];
  function visit(child) {
    if (child !== node && (isRoutine(child) || ts.isClassLike(child) || ts.isBlock(child) || ts.isStatement(child))) return;
    if (ts.isCallExpression(child) || ts.isNewExpression(child)) {
      const name = compact(child.expression.getText());
      let symbol = checker.getSymbolAtLocation(ts.isPropertyAccessExpression(child.expression) ? child.expression.name : child.expression);
      if (symbol && symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
      const declarations = [checker.getResolvedSignature(child)?.declaration, ...(symbol?.declarations ?? [])].filter(Boolean);
      calls.push({ name: short(name), declarations });
    }
    ts.forEachChild(child, visit);
  }
  visit(node);
  return calls;
}

const pending = [];
function encode(node) {
  const position = sourcePosition(node);
  const key = `${position}:${node.kind}`;
  const [kind, title] = describe(node);
  const result = { key, kind, title, start: firstLine(node), end: firstLine(node, true) };
  if (kind === "loop") {
    result.loopStyle = ts.isDoStatement(node) ? "post-test" : "pre-test";
    const condition = ts.isForStatement(node) || ts.isWhileStatement(node) || ts.isDoStatement(node) ? node.expression ?? node.condition : undefined;
    result.hasLoopGuard = !(ts.isForStatement(node) && !condition) && condition?.kind !== ts.SyntaxKind.TrueKeyword;
  }
  indexed.set(position, result);
  if (ts.isVariableStatement(node)) {
    for (const declaration of node.declarationList.declarations) {
      indexed.set(sourcePosition(declaration), result);
      if (declaration.initializer && isRoutine(declaration.initializer)) indexed.set(sourcePosition(declaration.initializer), result);
    }
  }
  const children = bodies(node);
  if (children.length) result.children = children;
  const calls = callsOf(node);
  if (calls.length) pending.push({ result, calls });
  return result;
}

const files = {};
let routineCount = 0;
let nodeCount = 0;
function countNodes(nodes) {
  for (const node of nodes) {
    nodeCount++;
    if (node.kind === "routine") routineCount++;
    if (node.children) countNodes(node.children);
  }
}
for (const path of tracked) {
  const text = content.get(path);
  if (text === null) continue;
  const file = program.getSourceFile(join(root, path));
  if (file) {
    if (file.parseDiagnostics.length) throw new Error("Cannot parse " + path);
    const symbols = file.statements.map(encode);
    function checkRoutine(node) {
      if (isRoutine(node) && indexed.get(sourcePosition(node))?.kind !== "routine")
        throw new Error(`Unmapped routine at ${path}:${firstLine(node)}`);
      ts.forEachChild(node, checkRoutine);
    }
    checkRoutine(file);
    countNodes(symbols);
    files[path] = { text, symbols };
  } else {
    // Supporting text uses source ranges. It has no TypeScript control-flow projection.
    files[path] = { text };
  }
}

const adapters = ["src/lib/datasource/S3.ts", "src/lib/datasource/Local.ts"].map(path => ({
  label: path.includes("/S3") ? "S3" : "Local filesystem",
  methods: (files[path].symbols.find(node => node.kind === "container")?.children ?? []),
}));
let linkCount = 0;
for (const { result, calls } of pending) {
  const links = new Map();
  for (const { name, declarations } of calls) {
    if (name.startsWith("datasource.")) {
      const method = name.slice("datasource.".length);
      for (const adapter of adapters) {
        const target = adapter.methods.find(node => node.kind === "routine" && node.title === method);
        if (target) links.set(target.key, { target: target.key, label: `${adapter.label} · ${method} (if configured)` });
      }
      if ([...links.values()].some(link => link.label.endsWith(`· ${method} (if configured)`))) continue;
    }
    for (const declaration of declarations) {
      const target = indexed.get(sourcePosition(declaration));
      if (target && target.key !== result.key) {
        links.set(target.key, { target: target.key, label: name });
        break;
      }
    }
  }
  if (links.size) {
    result.links = [...links.values()];
    linkCount += links.size;
  }
}
const output = new URL("../src/zipline-full-source.json.gz", import.meta.url);
const snapshot = { revision, license: content.get("LICENSE"), files, executableCount: executable.length, routineCount, nodeCount, linkCount };
writeFileSync(output, gzipSync(JSON.stringify(snapshot), { level: 9 }));
console.log(`${tracked.length} files, ${executable.length} parsed modules, ${routineCount} routines, ${nodeCount} source nodes, ${linkCount} navigation links`);
