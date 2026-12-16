import { strict as assert } from 'node:assert';
import type { SourceResult } from '@narys/projection/inspector-model';
import ts from 'typescript';

// The excerpt may start inside an expression. Classify the full file before restricting the ranges.
export function highlightSource(
  { location, excerpt }: Extract<SourceResult, { status: 'verified' }>,
  files: ReadonlyMap<string, Buffer>,
) {
  const bytes = files.get(location.path);
  assert(bytes);
  assert.equal(bytes.subarray(location.startByte, location.endByteExclusive).toString(), excerpt);
  const offset = bytes.subarray(0, location.startByte).toString().length;
  const file = ts.createSourceFile(location.path, bytes.toString(), ts.ScriptTarget.Latest, true);
  const ranges: { start: number; end: number; kind: 'keyword' | 'function' }[] = [];
  function visit(node: ts.Node) {
    const start = node.getStart(file) - offset;
    const end = node.end - offset;
    if (end <= 0 || start >= excerpt.length) return;
    if (start >= 0 && end <= excerpt.length) {
      if (ts.isIdentifier(node)) {
        const callee =
          ts.isPropertyAccessExpression(node.parent) && node.parent.name === node
            ? node.parent
            : node;
        if (ts.isCallExpression(callee.parent) && callee.parent.expression === callee) {
          ranges.push({ start, end, kind: 'function' });
        }
      } else if (
        node.kind >= ts.SyntaxKind.FirstKeyword &&
        node.kind <= ts.SyntaxKind.LastKeyword
      ) {
        ranges.push({ start, end, kind: 'keyword' });
      }
    }
    node.getChildren(file).forEach(visit);
  }
  visit(file);
  return ranges;
}
