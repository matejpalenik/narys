import type { FindingSourceAnchor } from '../../src/feature/semantic-model/contract/semantic-findings-contract';
import { describe, expect, it } from 'vitest';
import { SourceAnchorResolver } from '../../src/feature/semantic-model/domain/source-anchor-resolver';
import { TypeScriptSirAnalysis } from '../../src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';

const path = 'queue.ts';
const lines = [
  'class Alpha {',
  '  run() {',
  '    sink("💡"); sink("💡");',
  '  }',
  '}',
  'class Beta {',
  '  run() {',
  '    sink("💡");',
  '  }',
  '}',
  'function sink(_value: string) {}',
  'function pick(value: string): string; function pick(value: number): number; function pick(value: unknown): unknown { return value; }',
  'function callbacks() {',
  '  runCallback(() => { sink("callback"); });',
  '}',
  'function runCallback(callback: () => void) { callback(); }',
  'sink("module initialization");',
  'const read = () => sink("expression callback");',
  '',
];
const source = Buffer.from(lines.join('\r\n'), 'utf8');
const origin = { repository: 'fixture:queue', revision: 'fixed-queue-source' };
const snapshot = new TypeScriptSirAnalysis()
  .extract({
    origin,
    files: [{ path, bytes: source }],
    startedAt: '2026-12-05T00:00:00Z',
  })
  .candidate();

class SourceAnchorFixture {
  private constructor() {}

  public static read(
    this: void,
    requested: typeof origin,
    filename: string,
  ): Uint8Array | undefined {
    return requested.repository === origin.repository &&
      requested.revision === origin.revision &&
      filename === path
      ? source
      : undefined;
  }

  public static exact(
    this: void,
    line: number,
    excerpt: string,
    last = false,
  ): Extract<FindingSourceAnchor['range'], { kind: 'columns' }> {
    const content = lines[line - 1];
    if (content === undefined) throw new RangeError('Outside the fixture');
    const position = last ? content.lastIndexOf(excerpt) : content.indexOf(excerpt);
    if (position === -1) throw new RangeError('Excerpt absent from fixture');
    const startColumn = [...content.slice(0, position)].length + 1;
    return {
      kind: 'columns' as const,
      startLine: line,
      startColumn,
      endLine: line,
      endColumn: startColumn + [...excerpt].length - 1,
    };
  }
}

const resolver = new SourceAnchorResolver({
  origin,
  structure: snapshot,
  source: { read: SourceAnchorFixture.read },
  excludedPaths: new Set(['ignored.ts']),
});

describe('binding source anchors to TypeScript structural knowledge', () => {
  it('distinguishes methods with the same name by pinned coordinates and declaration scope', () => {
    const first = resolver.resolve({
      path,
      kind: 'callable',
      qualifiedSymbol: 'Alpha.run',
      range: { kind: 'lines', startLine: 2, endLine: 4 },
    });
    const second = resolver.resolve({
      path,
      kind: 'callable',
      qualifiedSymbol: 'Beta.run',
      range: { kind: 'lines', startLine: 7, endLine: 9 },
    });
    if (first.kind !== 'resolved' || second.kind !== 'resolved')
      throw new Error('Expected both pinned methods');
    expect(first.record.kind).toBe('Callable');
    expect(first.record.id).not.toBe(second.record.id);
    expect(
      resolver.resolve({
        path,
        kind: 'callable',
        qualifiedSymbol: 'Beta.run',
        range: { kind: 'lines', startLine: 2, endLine: 4 },
      }),
    ).toMatchObject({ kind: 'unresolved' });
  });

  it('resolves a verified line excerpt inside a uniquely named declaration or module', () => {
    const range = { kind: 'lines' as const, startLine: 3, endLine: 3 };
    expect(
      resolver.resolve({ path, kind: 'callable', qualifiedSymbol: 'Alpha.run', range }),
    ).toMatchObject({ kind: 'resolved', record: { kind: 'Callable', callableName: 'run' } });
    expect(resolver.resolve({ path, kind: 'module', range })).toMatchObject({
      kind: 'resolved',
      record: { kind: 'SourceModule' },
    });
    expect(
      resolver.resolve({ path, kind: 'callable', qualifiedSymbol: 'Beta.run', range }),
    ).not.toMatchObject({ kind: 'resolved' });
    expect(resolver.resolve({ path, kind: 'callable', range })).toMatchObject({
      kind: 'unsupported',
    });
  });

  it('binds exact Unicode columns in CRLF source and withholds an ambiguous line anchor', () => {
    const excerpt = 'sink("💡")';
    const anchor = {
      path,
      kind: 'invocation' as const,
      excerpt,
      enclosing: {
        range: { kind: 'lines' as const, startLine: 2, endLine: 4 },
        qualifiedSymbol: 'Alpha.run',
      },
    };
    const first = resolver.resolve({ ...anchor, range: SourceAnchorFixture.exact(3, excerpt) });
    const second = resolver.resolve({
      ...anchor,
      range: SourceAnchorFixture.exact(3, excerpt, true),
    });
    if (first.kind !== 'resolved' || second.kind !== 'resolved')
      throw new Error('Expected both call occurrences');
    expect(second.record.id).not.toBe(first.record.id);
    expect(second.span.startByte).toBe(
      source.lastIndexOf(Buffer.from(`${excerpt};`), source.indexOf('class Beta')),
    );
    expect(second.span.endByteExclusive - second.span.startByte).toBe(Buffer.byteLength(excerpt));
    expect(
      resolver.resolve({ ...anchor, range: { kind: 'lines', startLine: 3, endLine: 3 } }),
    ).toMatchObject({ kind: 'ambiguous' });
  });

  it('distinguishes two canonical kinds at the same written symbol span', () => {
    const anchor = { path, range: SourceAnchorFixture.exact(3, 'sink'), excerpt: 'sink' };
    expect(resolver.resolve({ ...anchor, kind: 'written-reference' })).toMatchObject({
      kind: 'resolved',
      record: { kind: 'WrittenCallTargetReference' },
    });
    expect(resolver.resolve({ ...anchor, kind: 'target-binding' })).toMatchObject({
      kind: 'resolved',
      record: { kind: 'TargetBinding' },
    });
  });

  it('resolves a named invocation in a verified range only when the compiler distinguishes it', () => {
    expect(
      resolver.resolve({
        path,
        kind: 'invocation',
        qualifiedSymbol: 'runCallback',
        range: { kind: 'lines', startLine: 13, endLine: 15 },
      }),
    ).toMatchObject({ kind: 'resolved', record: { kind: 'CallSite' } });
    expect(
      resolver.resolve({
        path,
        kind: 'invocation',
        qualifiedSymbol: 'sink',
        range: { kind: 'lines', startLine: 2, endLine: 4 },
      }),
    ).toMatchObject({ kind: 'ambiguous' });
    expect(
      resolver.resolve({
        path,
        kind: 'invocation',
        qualifiedSymbol: 'pick',
        range: { kind: 'lines', startLine: 2, endLine: 4 },
      }),
    ).not.toMatchObject({ kind: 'resolved' });
  });

  it('requires the exact overload signature range when more than one declaration shares the line', () => {
    expect(
      resolver.resolve({
        path,
        kind: 'callable',
        qualifiedSymbol: 'pick',
        range: { kind: 'lines', startLine: 12, endLine: 12 },
      }),
    ).toMatchObject({ kind: 'ambiguous' });
    const signature = 'function pick(value: number): number;';
    expect(
      resolver.resolve({
        path,
        kind: 'callable',
        qualifiedSymbol: 'pick',
        excerpt: signature,
        range: SourceAnchorFixture.exact(12, signature),
      }),
    ).toMatchObject({ kind: 'resolved', record: { kind: 'Callable' } });
  });

  it('keeps anonymous callbacks distinct from their enclosing qualified declaration', () => {
    expect(
      resolver.resolve({
        path,
        kind: 'callable',
        qualifiedSymbol: 'callbacks',
        range: { kind: 'lines', startLine: 13, endLine: 14 },
      }),
    ).toMatchObject({ kind: 'resolved', record: { kind: 'Callable', callableName: 'callbacks' } });
    expect(
      resolver.resolve({
        path,
        kind: 'callable',
        qualifiedSymbol: 'callbacks',
        range: SourceAnchorFixture.exact(14, '() => { sink("callback"); }'),
      }),
    ).toMatchObject({ kind: 'unresolved' });
  });

  it('binds a block-bodied anonymous callback without guessing a symbol', () => {
    const excerpt = '() => { sink("callback"); }';
    const callback = resolver.resolve({
      path,
      kind: 'callable',
      range: SourceAnchorFixture.exact(14, excerpt),
      excerpt,
    });
    expect(callback).toMatchObject({
      kind: 'resolved',
      record: { kind: 'Callable', callableKind: 'lambda' },
    });
    if (callback.kind !== 'resolved') throw new Error('Expected callback');
    expect(
      resolver.resolve({
        path,
        kind: 'invocation',
        range: SourceAnchorFixture.exact(14, 'sink("callback")'),
      }),
    ).toMatchObject({ kind: 'resolved', record: { ownerId: callback.record.id } });
  });

  it('binds a call in an expression-bodied callback to its own callable', () => {
    const callback = resolver.resolve({
      path,
      kind: 'callable',
      qualifiedSymbol: 'read',
      range: SourceAnchorFixture.exact(18, '() => sink("expression callback")'),
    });
    if (callback.kind !== 'resolved') throw new Error('Expected the expression-bodied callable');
    expect(
      resolver.resolve({
        path,
        kind: 'invocation',
        range: SourceAnchorFixture.exact(18, 'sink("expression callback")'),
      }),
    ).toMatchObject({ kind: 'resolved', record: { callerId: callback.record.id } });
    expect(snapshot.coverage).toContainEqual(
      expect.objectContaining({
        subjectId: callback.record.id,
        analysis: 'behavior',
        status: 'partial',
      }),
    );
  });

  it('withholds bad source, excluded paths, unsupported syntax, and missing compiler context', () => {
    const anchor = {
      path,
      kind: 'invocation' as const,
      range: SourceAnchorFixture.exact(3, 'sink("💡")'),
    };
    expect(resolver.resolve({ ...anchor, path: '../queue.ts' })).toMatchObject({ kind: 'invalid' });
    expect(resolver.resolve({ ...anchor, path: 'ignored.ts' })).toMatchObject({
      kind: 'unauthorized',
    });
    expect(resolver.resolve({ ...anchor, path: 'missing.ts' })).toMatchObject({
      kind: 'unresolved',
    });
    expect(resolver.resolve({ ...anchor, excerpt: 'sink("other")' })).toMatchObject({
      kind: 'invalid',
    });
    expect(resolver.resolve({ ...anchor, projectPath: 'another/tsconfig.json' })).toMatchObject({
      kind: 'unsupported',
    });
    expect(
      resolver.resolve({
        ...anchor,
        range: SourceAnchorFixture.exact(17, 'sink("module initialization")'),
      }),
    ).toMatchObject({ kind: 'unsupported' });
    expect(
      () =>
        new SourceAnchorResolver({
          origin: { ...origin, revision: 'wrong' },
          structure: snapshot,
          source: { read: SourceAnchorFixture.read },
        }),
    ).toThrow(/unauthorized/i);
  });

  it('verifies evidence independently and rejects an empty interval at EOF', () => {
    const lastLine = lines.length - 1;
    expect(
      resolver.verifyEvidence({
        path,
        range: { kind: 'lines', startLine: lastLine, endLine: lastLine },
      }),
    ).toMatchObject({ kind: 'verified', span: { endByteExclusive: source.byteLength } });
    expect(
      resolver.verifyEvidence({
        path,
        range: { kind: 'lines', startLine: lines.length, endLine: lines.length },
      }),
    ).toMatchObject({ kind: 'invalid' });
    expect(
      resolver.verifyEvidence({ path, range: { kind: 'lines', startLine: 4, endLine: 2 } }),
    ).toMatchObject({ kind: 'invalid' });
  });
});
