import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Snapshot } from '@narys/semantic-model';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { SourceBindingPolicy } from '@narys/semantic-model/domain/source-binding-policy';
import { AssociationKinds, RecordKinds } from '@narys/semantic-model/vocabulary';
import { SemanticBindingService } from '../../../worker/src/feature/semantic-model/application/semantic-binding';
import { TypeScriptSourceReachability } from '../../../worker/src/feature/semantic-model/application/typescript-source-reachability';
import {
  SEMANTIC_FINDINGS_VERSION,
  SemanticFindingsContract,
  type FindingEvidenceAnchor,
  type FindingSourceAnchor,
} from '../../../worker/src/feature/semantic-model/contract/semantic-findings-contract';
import { TypeScriptSirAnalysis } from '../../../worker/src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';

const origin = { repository: 'fixture:capabilities', revision: 'fixed-source' };
const path = 'service.ts';
const startedAt = '2026-12-12T00:00:00Z';

class Fixture {
  private constructor() {}

  public static lines(this: void, startLine: number, endLine = startLine): FindingEvidenceAnchor {
    return { path, range: { kind: 'lines', startLine, endLine } };
  }

  public static columns(
    this: void,
    line: number,
    text: string,
    snippet: string,
  ): FindingEvidenceAnchor {
    const startColumn = text.indexOf(snippet) + 1;
    if (startColumn < 1) throw new Error('Expected the snippet in the fixture');
    return {
      path,
      range: {
        kind: 'columns',
        startLine: line,
        startColumn,
        endLine: line,
        endColumn: startColumn + snippet.length - 1,
      },
    };
  }

  public static callable(
    this: void,
    symbol: string,
    start: number,
    end = start,
  ): FindingSourceAnchor {
    return { ...Fixture.lines(start, end), kind: 'callable', qualifiedSymbol: symbol };
  }

  public static capability(
    this: void,
    entry: FindingSourceAnchor,
    implementations: readonly FindingSourceAnchor[],
    evidence: readonly FindingEvidenceAnchor[],
    exposedBy = entry,
  ) {
    return {
      id: 'checked',
      kind: 'capability',
      basis: 'source-supported',
      name: 'Reported capability',
      purpose: 'The producer’s interpretation of the reported operation.',
      exposedBy: { kind: 'source', anchor: exposedBy },
      entries: [entry],
      implementations,
      evidence,
    };
  }

  public static bind(
    this: void,
    lines: readonly string[],
    findings: readonly unknown[],
    extraFiles: Readonly<Record<string, string>> = {},
  ) {
    const files = new Map([
      [path, Buffer.from(lines.join('\n'))],
      ...Object.entries(extraFiles).map(([name, text]) => [name, Buffer.from(text)] as const),
    ]);
    const structure = new TypeScriptSirAnalysis()
      .extract({
        origin,
        startedAt,
        files: [...files].map(([name, bytes]) => ({ path: name, bytes })),
      })
      .candidate();
    const identity = {
      runId: 'offline/capability',
      federationSha256: structure.ontology.federationSha256,
    };
    const raw = Buffer.from(
      JSON.stringify({
        ...identity,
        version: SEMANTIC_FINDINGS_VERSION,
        ontologySelection: [],
        findings,
      }),
    );
    return new SemanticBindingService({
      origin,
      structure,
      source: {
        read: (requested, name) =>
          requested.repository === origin.repository && requested.revision === origin.revision
            ? files.get(name)
            : undefined,
      },
      producer: {
        id: 'offline-producer',
        producer: 'codex',
        producerVersion: 'controlled',
        startedAt,
        inputSha256: CanonicalIdentity.sha256(raw),
      },
    }).bind(SemanticFindingsContract.decode(raw, identity));
  }

  public static implementations(this: void, snapshot: Snapshot): readonly string[] {
    return snapshot.associations.flatMap((association) => {
      if (association.kind !== AssociationKinds.ImplementedBy) return [];
      const target = snapshot.records.find(({ id }) => id === association.targetId);
      return target?.kind === RecordKinds.Callable ? [target.callableName ?? target.id] : [];
    });
  }
}

describe('capability admission through the real compiler and pinned binder', () => {
  it.each([
    'switch (1 as number) { case 1: return 1; default: return work(); }',
    'switch (1 as number) { case 1: return 1; case work(): return 2; }',
    'switch (1 as number) { case 1: return 1; case 1: break; } return work();',
    'const input: number = 1; switch (input) { case 1: return 1; default: return work(); }',
    'return (true ? 0 : undefined) ?? work();',
    'const input: number | undefined = 0; return input ?? work();',
    'const undefined = 0; return undefined ?? work();',
    'return (null as ((x: number) => number) | null)?.(work());',
    'return (undefined as ((x: number) => number) | undefined)?.(work());',
    'return (null as Record<number, { run(x: number): number }> | null)?.[1].run(work());',
    'return ((null as { nested: { run(x: number): number } } | null)?.nested)!.run(work());',
    'return class { result = work(); };',
    'return carry(class { result = work(); });',
  ])('does not use a token that the containing callable cannot reach in %s', (body) => {
    const declaration = `export function read() { ${body} }`;
    const source = [
      declaration,
      'function work() { return 1; }',
      'function carry<T>(x: T) { return x; }',
    ];
    const entry = Fixture.callable('read', 1);
    const evidence = [Fixture.columns(1, declaration, 'work()')];
    for (const target of [entry, Fixture.callable('work', 2)]) {
      const finding = Fixture.capability(entry, [target], evidence);
      expect
        .soft(Fixture.implementations(Fixture.bind(source, [finding]).draft.candidate()))
        .toEqual([]);
    }
  });

  it.each([
    'const input: number | null = null; return input ?? work();',
    'const undefined = (x: number) => x; return undefined?.(work());',
    'return undefined ?? work();',
    'const attempts = 1; if (attempts > 0) return work();',
    'const attempts = Math.random(); if (attempts > 0) return work();',
  ])('retains the reachable operand under %s', (body) => {
    const declaration = `export function read() { ${body} }`;
    const lines = [declaration, 'function work() { return 1; }'];
    const finding = Fixture.capability(
      Fixture.callable('read', 1),
      [Fixture.callable('work', 2)],
      [Fixture.columns(1, declaration, 'work()')],
    );
    expect(Fixture.implementations(Fixture.bind(lines, [finding]).draft.candidate())).toEqual([
      'work',
    ]);
  });

  it.each(['work', 'work?.'])('requires arguments to finish before invoking %s', (callee) => {
    const entry = `export function read() { const item = null as { x: number } | null; return ${callee}(item!.x); }`;
    const lines = [entry, 'function work(value: number) { return value; }'];
    const read = Fixture.callable('read', 1);
    const work = Fixture.callable('work', 2);

    for (const citation of [Fixture.columns(1, entry, 'work'), Fixture.lines(2)]) {
      const finding = Fixture.capability(read, [work], [citation]);
      expect
        .soft(Fixture.implementations(Fixture.bind(lines, [finding]).draft.candidate()))
        .toEqual([]);
    }
  });

  it.each([
    ['null', ['prepare']],
    ['{ x: 2 }', ['prepare', 'work']],
  ] as const)('keeps earlier argument calls when the later receiver is %s', (value, expected) => {
    const entry = `export function read() { const résumé = ${value} as { x: number } | null; return work(prepare(), résumé!.x); }`;
    const lines = [
      entry,
      'function prepare() { return 1; }',
      'function work(a: number, b: number) { return a + b; }',
    ];
    const finding = Fixture.capability(
      Fixture.callable('read', 1),
      [Fixture.callable('prepare', 2), Fixture.callable('work', 3)],
      [Fixture.columns(1, entry, 'prepare()'), Fixture.columns(1, entry, 'work')],
    );

    expect(
      Fixture.implementations(Fixture.bind(lines, [finding]).draft.candidate()).toSorted(),
    ).toEqual(expected);
  });

  it.each([
    'First.prototype.run = () => 3;',
    '(First.prototype as { run(): number }).run = () => 3;',
    'const key = "run"; First.prototype[key] = () => 3;',
    'class Second extends First { run() { return 2; } } new Second().start();',
    'const key = "run"; class Second extends First { [key]() { return 2; } } new Second().start();',
  ])('withholds the original method after %s', (use) => {
    const declaration = 'class First { run() { return 1; } start() { return this.run(); } }';
    const lines = [declaration, use];
    const finding = Fixture.capability(
      Fixture.callable('First.start', 1),
      [Fixture.callable('First.run', 1)],
      [Fixture.columns(1, declaration, 'this.run()')],
    );
    expect(Fixture.implementations(Fixture.bind(lines, [finding]).draft.candidate())).toEqual([]);
  });

  it.each([
    'const handlers: [(x: First) => number] = [read]; handlers[0](new Second());',
    'function factory(): (x: First) => number { return read; } factory()(new Second());',
  ])('withholds an assumed parameter origin when its callable can escape in %s', (use) => {
    const lines = [
      'class First { run() { return 1; } }',
      'class Second { run() { return 2; } }',
      'export function read(x: First) { return x.run(); }',
      use,
    ];
    const finding = Fixture.capability(
      Fixture.callable('read', 3),
      [Fixture.callable('First.run', 1)],
      [Fixture.lines(3)],
    );
    expect(Fixture.implementations(Fixture.bind(lines, [finding]).draft.candidate())).toEqual([]);
  });

  it.each([
    '(worker as First).run = () => 3;',
    '(worker satisfies First).run = () => 3;',
    'worker!.run = () => 3;',
    'const aliases: [{ run(): number }] = [worker]; aliases[0].run = () => 3;',
    'const aliases: [{ run(): number }] = [worker]; aliases[0]!.run = () => 3;',
    'const key = "v"; const holder: {v: {run(): number}} = {v: worker}; holder[key].run = () => 3;',
    'const key = "v"; const holder: {v: {run(): number}} = {v: worker}; (holder[key] as First).run = () => 3;',
    'const aliases: {run(): number}[] = [new First()]; aliases.push(worker); aliases[1].run = () => 3;',
    'const aliases: {run(): number}[] = [new First(), worker]; aliases.reverse(); aliases[0].run = () => 3;',
    'const slots: {run(): number}[] = [new First()]; const out = Object.assign(slots, {}); out[0] = worker; slots[0]!.run = () => 3;',
    'const slots: {run(): number}[] = [new First()]; const out = Object.defineProperty(slots, "tag", {value: 1}); out[0] = worker; slots[0]!.run = () => 3;',
    'const slots: {run(): number}[] = [new First()]; const out = Object.defineProperties(slots, {tag: {value: 1}}); out[0] = worker; slots[0]!.run = () => 3;',
  ])('attributes a typed storage write to the allocation in %s', (use) => {
    const lines = [
      'class First { run() { return 1; } }',
      'const worker = new First();',
      use,
      'export function read() { return worker.run(); }',
    ];
    const finding = Fixture.capability(
      Fixture.callable('read', 4),
      [Fixture.callable('First.run', 1)],
      [Fixture.lines(4)],
    );
    expect(Fixture.implementations(Fixture.bind(lines, [finding]).draft.candidate())).toEqual([]);
  });

  it('accepts a qualified invocation owned by a verified implementation of its source capability', () => {
    const lines = [
      'export function start() { return perform(); }',
      'function perform() { return save(); }',
      'function save() { return 1; }',
      'function unrelated() { return save(); }',
    ];
    const capability = Fixture.capability(
      Fixture.callable('start', 1),
      [Fixture.callable('perform', 2), Fixture.callable('unrelated', 4)],
      [Fixture.lines(1)],
    );
    const invocation = (id: string, line: number) => ({
      id,
      kind: 'qualified-relationship',
      basis: 'source-supported',
      evidence: [Fixture.lines(line)],
      relationship: {
        kind: 'invokes',
        source: { kind: 'finding', id: capability.id },
        target: { kind: 'source', anchor: Fixture.callable('save', 3) },
        callOrRegistration: Fixture.lines(line),
      },
    });
    const checked = Fixture.bind(lines, [
      capability,
      invocation('perform-save', 2),
      invocation('unrelated-save', 4),
    ]);
    expect(checked.dispositions).toEqual([
      expect.objectContaining({ id: 'checked', status: 'bound' }),
      expect.objectContaining({ id: 'perform-save', status: 'bound' }),
      expect.objectContaining({
        id: 'unrelated-save',
        status: 'withheld',
        reason: 'invocation-caller-not-established',
      }),
    ]);
  });

  it('does not make the enclosing callable an entry when only a call site is verified', () => {
    const entryLine = 'export function start() { perform(); return save(); }';
    const lines = [entryLine, 'function perform() { return 1; }', 'function save() { return 2; }'];
    const entrySite = Fixture.columns(1, entryLine, 'perform()');
    const siblingSite = Fixture.columns(1, entryLine, 'save()');
    const capability = Fixture.capability(
      { ...entrySite, kind: 'invocation' },
      [Fixture.callable('perform', 2)],
      [entrySite],
      Fixture.callable('start', 1),
    );
    const checked = Fixture.bind(lines, [
      capability,
      {
        id: 'unrelated-entry-site',
        kind: 'qualified-relationship',
        basis: 'source-supported',
        evidence: [siblingSite],
        relationship: {
          kind: 'invokes',
          source: { kind: 'finding', id: capability.id },
          target: { kind: 'source', anchor: Fixture.callable('save', 3) },
          callOrRegistration: siblingSite,
        },
      },
    ]);
    expect(checked.dispositions).toEqual([
      expect.objectContaining({ id: 'checked', status: 'bound' }),
      expect.objectContaining({
        id: 'unrelated-entry-site',
        status: 'withheld',
        reason: 'invocation-caller-not-established',
      }),
    ]);
  });

  it('checks reachability of a capability-owned call before binding a qualified invocation', () => {
    const caller = 'function perform() { if (false) return save(); return 2; }';
    const lines = [
      'export function start() { return perform(); }',
      caller,
      'function save() { return 1; }',
    ];
    const capability = Fixture.capability(
      Fixture.callable('start', 1),
      [Fixture.callable('perform', 2)],
      [Fixture.lines(1)],
    );
    const call = Fixture.columns(2, caller, 'save()');
    const relationship = {
      id: 'perform-save',
      kind: 'qualified-relationship',
      basis: 'source-supported',
      evidence: [call],
      relationship: {
        kind: 'invokes',
        source: { kind: 'finding', id: capability.id },
        target: { kind: 'source', anchor: Fixture.callable('save', 3) },
        callOrRegistration: call,
      },
    };
    const result = Fixture.bind(lines, [capability, relationship]);
    expect(result.dispositions).toEqual([
      expect.objectContaining({ id: 'checked', status: 'bound' }),
      expect.objectContaining({
        id: 'perform-save',
        status: 'withheld',
        reason: 'invocation-caller-not-established',
      }),
    ]);
  });

  it('withholds a capability invocation when the declared method was replaced', () => {
    const entry = 'export function start() { perform(); return worker.run(); }';
    const lines = [
      'class First { run() { return 1; } }',
      'const worker = new First(); worker.run = () => 3;',
      'function perform() { return 2; }',
      entry,
    ];
    const method = Fixture.callable('First.run', 1);
    const call = Fixture.columns(4, entry, 'worker.run()');
    const capability = Fixture.capability(
      Fixture.callable('start', 4),
      [Fixture.callable('perform', 3), method],
      [Fixture.columns(4, entry, 'perform()'), call],
    );
    const result = Fixture.bind(lines, [
      capability,
      {
        id: 'start-run',
        kind: 'qualified-relationship',
        basis: 'source-supported',
        evidence: [call],
        relationship: {
          kind: 'invokes',
          source: { kind: 'finding', id: capability.id },
          target: { kind: 'source', anchor: method },
          callOrRegistration: call,
        },
      },
    ]);

    expect(Fixture.implementations(result.draft.candidate())).toEqual(['perform']);
    expect(result.dispositions).toEqual([
      expect.objectContaining({ id: 'checked', status: 'bound' }),
      expect.objectContaining({
        id: 'start-run',
        status: 'withheld',
        reason: 'invocation-target-not-established',
      }),
    ]);
  });

  it('does not treat a write to an opaque structural receiver as a write to a local allocation', () => {
    const lines = [
      'class First { run() { return 1; } }',
      'declare const external: { run(): number }; external.run = () => 3;',
      'export function read() { const local = new First(); return local.run(); }',
    ];
    const finding = Fixture.capability(
      Fixture.callable('read', 3),
      [Fixture.callable('First.run', 1)],
      [Fixture.lines(3)],
    );
    expect(Fixture.implementations(Fixture.bind(lines, [finding]).draft.candidate())).toEqual([
      'run',
    ]);
  });

  it.each(['return 1 + 1;', 'const step = 1; return step;'])(
    'retains a direct allocation in the presence of an unrelated override when its method uses %s',
    (body) => {
      const lines = [
        `class First { run() { ${body} } }`,
        'class Second extends First { run() { return 2; } }',
        'export function read() { return new First().run(); }',
      ];
      const finding = Fixture.capability(
        Fixture.callable('read', 3),
        [Fixture.callable('First.run', 1)],
        [Fixture.lines(3)],
      );
      expect(Fixture.implementations(Fixture.bind(lines, [finding]).draft.candidate())).toEqual([
        'run',
      ]);
    },
  );

  it.each(['worker.self().run = () => 3;', 'const alias = worker.self(); alias.run = () => 3;'])(
    'withholds an allocation a method may return in %s',
    (mutation) => {
      const lines = [
        'class First { run() { return 1; } self() { return this; } }',
        `const worker = new First(); ${mutation}`,
        'export function read() { return worker.run(); }',
      ];
      const finding = Fixture.capability(
        Fixture.callable('read', 3),
        [Fixture.callable('First.run', 1)],
        [Fixture.lines(3)],
      );
      expect(Fixture.implementations(Fixture.bind(lines, [finding]).draft.candidate())).toEqual([]);
    },
  );

  it.each(['alias = this;', 'alias = this; return 2;'])(
    'withholds a receiver exposed by a method with body %s',
    (body) => {
      const lines = [
        'let alias: {run():number} | undefined;',
        `class First { run() { return 1; } expose() { ${body} } }`,
        'const worker = new First(); worker.expose(); alias!.run = () => 3;',
        'export function read() { return worker.run(); }',
      ];
      const finding = Fixture.capability(
        Fixture.callable('read', 4),
        [Fixture.callable('First.run', 2)],
        [Fixture.lines(4)],
      );
      expect(Fixture.implementations(Fixture.bind(lines, [finding]).draft.candidate())).toEqual([]);
    },
  );

  it.each([
    ['constructor() { alias = this; }', ''],
    ['get value() { alias = this; return 2; }', 'worker.value;'],
  ] as const)('withholds a receiver exposed through %s', (member, use) => {
    const lines = [
      'let alias: {run():number} | undefined;',
      `class First { run() { return 1; } ${member} }`,
      `const worker = new First(); ${use} alias!.run = () => 3;`,
      'export function read() { return worker.run(); }',
    ];
    const finding = Fixture.capability(
      Fixture.callable('read', 4),
      [Fixture.callable('First.run', 2)],
      [Fixture.lines(4)],
    );
    expect(Fixture.implementations(Fixture.bind(lines, [finding]).draft.candidate())).toEqual([]);
  });

  it.each([
    'while (true) { return 1; } work();',
    'do { return 1; } while (work());',
    'do { break; } while (work());',
    'do { try { return 1; } catch {} } while (work());',
    'do { try { return !false; } catch {} } while (work());',
    'do { try { return -1; } catch {} } while (work());',
    'do { try { return 1 + 1; } catch {} } while (work());',
    'do { try { return true === false; } catch {} } while (work());',
    'for (; true; work()) { return 1; }',
    'while (true) { while (true) { break; } } work();',
    'while (true) { if (false) break; continue; } work();',
    'outer: while (true) { try { break outer; } finally { return 1; } } work();',
  ])('does not cite work past a definite loop completion in %s', (body) => {
    const declaration = `export function read() { ${body} }`;
    const source = [declaration, 'function work() { return false; }'];
    const entry = Fixture.callable('read', 1);
    const evidence = [Fixture.columns(1, declaration, 'work()')];
    for (const target of [Fixture.callable('work', 2), entry]) {
      const finding = Fixture.capability(entry, [target], evidence);
      expect
        .soft(Fixture.implementations(Fixture.bind(source, [finding]).draft.candidate()))
        .toEqual([]);
    }
  });

  it.each(['risky()', '!!risky()', 'risky() !== false', '1n + 1'])(
    'retains the catch path after evaluating %s',
    (value) => {
      const declaration = `export function read() { do { try { return ${value}; } catch {} } while (work()); }`;
      const source = [
        declaration,
        'function work() { return false; }',
        'function risky() { throw 1; }',
      ];
      const finding = Fixture.capability(
        Fixture.callable('read', 1),
        [Fixture.callable('work', 2)],
        [Fixture.columns(1, declaration, 'work()')],
      );
      expect(Fixture.implementations(Fixture.bind(source, [finding]).draft.candidate())).toEqual([
        'work',
      ]);
    },
  );

  it('retains callable bodies declared after an unreachable module tail when invoked through hoisting', () => {
    const source = [
      'read(); while(true){}',
      'export function read() { return work(); }',
      'function work() { return 1; }',
    ];
    const finding = Fixture.capability(
      Fixture.callable('read', 2),
      [Fixture.callable('work', 3)],
      [Fixture.lines(2)],
    );
    expect(Fixture.implementations(Fixture.bind(source, [finding]).draft.candidate())).toEqual([
      'work',
    ]);
  });

  it.each([
    'while (true) { break; } return work();',
    'while (true) { if (flag) break; } return work();',
    'outer: while (true) { while (true) { break outer; } } return work();',
    'do { continue; } while (work());',
    'while (work()) { return 1; }',
    'for (const item of [1]) { work(); }',
    'for (const key in { first: 1 }) { work(); }',
    'const items: number[] = []; items.push(1); for (const item of items) { work(); }',
    'for (const item of []) {} return work();',
  ])('retains the reachable loop call in %s', (body) => {
    const declaration = `export function read(flag: boolean) { ${body} }`;
    const source = [declaration, 'function work() { return false; }'];
    const entry = Fixture.callable('read', 1);
    const evidence = [Fixture.columns(1, declaration, 'work()')];
    const finding = Fixture.capability(entry, [Fixture.callable('work', 2)], evidence);
    expect(Fixture.implementations(Fixture.bind(source, [finding]).draft.candidate())).toEqual([
      'work',
    ]);
  });

  it.each([
    ['continue;', true],
    ['résumé += 1;', true],
    ['return 1;', false],
    ['break;', false],
  ])('checks the precise UTF-8 increment after %s', (body, expected) => {
    const text = `export function read(flag: boolean) { for (let résumé = 0; flag; work()) { ${body} } }`;
    const bytes = Buffer.from(text);
    const start = text.indexOf('work()');
    const startByte = Buffer.byteLength(text.slice(0, start));
    const endByteExclusive = startByte + Buffer.byteLength('work()');
    const ownerStart = Buffer.byteLength(text.slice(0, text.indexOf('{')));
    const span = {
      path,
      fileSha256: CanonicalIdentity.sha256(bytes),
      startByte,
      endByteExclusive,
      startLine: 1,
      endLine: 1,
    };
    const reachability = new TypeScriptSourceReachability(origin, {
      read: (requested, name) =>
        requested.repository === origin.repository &&
        requested.revision === origin.revision &&
        name === path
          ? bytes
          : undefined,
    });
    expect(reachability.possible(span, startByte, endByteExclusive, ownerStart)).toBe(expected);
  });

  it.each([
    'read.call(undefined, new Second());',
    "read['call'](undefined, new Second());",
    'read.apply(undefined, [new Second()]);',
    'read.bind(undefined, new Second())();',
    'function invoke(fn: (input: First) => number) { fn(new Second()); } invoke(read);',
    'const holder: { invoke: (input: First) => number } = { invoke: read }; holder.invoke(new Second());',
    'const holder = { read }; holder.read.call(undefined, new Second());',
  ])('withholds the declared implementation with a conflicting invocation %s', (invocation) => {
    const source = [
      'class First { run() { return 1; } }',
      'class Second { run() { return 2; } }',
      'export function read(input: First) { return input.run(); }',
      invocation,
    ];
    const finding = Fixture.capability(
      Fixture.callable('read', 3),
      [Fixture.callable('First.run', 1)],
      [Fixture.lines(3)],
    );
    for (const lines of [source, [...source, 'read(new First());']]) {
      expect(Fixture.implementations(Fixture.bind(lines, [finding]).draft.candidate())).toEqual([]);
    }
  });

  it.each([
    'read.call(undefined, INPUT);',
    'read.apply(undefined, [INPUT]);',
    'const alias = read; alias.call(undefined, INPUT);',
  ])('checks actual inputs against the implementation of an overload in %s', (invocation) => {
    const source = [
      'class First { run() { return 1; } }',
      'class Second { run() { return 2; } }',
      'export function read(input: First): number;',
      'export function read(input: First) { return input.run(); }',
    ];
    const finding = Fixture.capability(
      Fixture.callable('read', 4),
      [Fixture.callable('First.run', 1)],
      [Fixture.lines(4)],
    );
    const accepted = Fixture.bind(
      [...source, invocation.replace('INPUT', 'new First()')],
      [finding],
    );
    const rejected = Fixture.bind(
      [...source, invocation.replace('INPUT', 'new Second()')],
      [finding],
    );
    expect(Fixture.implementations(accepted.draft.candidate())).toEqual(['run']);
    expect(Fixture.implementations(rejected.draft.candidate())).toEqual([]);
  });

  it.each([
    'first.read.call(RECEIVER);',
    'first.read.apply(RECEIVER, []);',
    'first.read.bind(RECEIVER)();',
    'const read = first.read; read.call(RECEIVER);',
  ])('checks the explicit method receiver in %s', (invocation) => {
    const source = [
      'class First { run() { return 1; } read() { return this.run(); } }',
      'class Second { run() { return 2; } }',
      'const first = new First();',
    ];
    const finding = Fixture.capability(
      Fixture.callable('First.read', 1),
      [Fixture.callable('First.run', 1)],
      [Fixture.lines(1)],
    );
    const accepted = Fixture.bind(
      [...source, invocation.replace('RECEIVER', 'new First()')],
      [finding],
    );
    const rejected = Fixture.bind(
      [...source, invocation.replace('RECEIVER', 'new Second()')],
      [finding],
    );
    expect(Fixture.implementations(accepted.draft.candidate())).toEqual(['run']);
    expect(Fixture.implementations(rejected.draft.candidate())).toEqual([]);
  });

  it('withholds field-based method dispatch with a conflicting explicit receiver', () => {
    const source = [
      'class First { run() { return 1; } }',
      'class Second { run() { return 2; } }',
      'class Controller { readonly worker = new First(); read() { return this.worker.run(); } }',
      'class Alternate { readonly worker = new Second(); }',
      'const controller = new Controller(); controller.read.call(new Alternate());',
    ];
    const finding = Fixture.capability(
      Fixture.callable('Controller.read', 3),
      [Fixture.callable('First.run', 1)],
      [Fixture.lines(3)],
    );
    expect(Fixture.implementations(Fixture.bind(source, [finding]).draft.candidate())).toEqual([]);
  });

  it.each([
    'read(new First());',
    'read.call(undefined, new First());',
    'read.apply(undefined, [new First()]);',
    'read.bind(undefined, new First())();',
  ])('retains the implementation with checked input in %s', (invocation) => {
    const source = [
      'class First { run() { return 1; } }',
      'export function read(input: First) { return input.run(); }',
      invocation,
    ];
    const finding = Fixture.capability(
      Fixture.callable('read', 2),
      [Fixture.callable('First.run', 1)],
      [Fixture.lines(2)],
    );
    expect(Fixture.implementations(Fixture.bind(source, [finding]).draft.candidate())).toEqual([
      'run',
    ]);
  });

  it.each([
    "Reflect.set(worker, 'run', () => 3);",
    "Reflect.defineProperty(worker, 'run', { value: () => 3 });",
    "Reflect.deleteProperty(First.prototype, 'run');",
    'Object.setPrototypeOf(worker, new Second());',
    'Reflect.setPrototypeOf(worker, new Second());',
    'declare const field: string; Reflect.set(worker, field, () => 3);',
    "const obj = Object; obj.defineProperty(worker, 'run', { value: () => 3 });",
    'globalThis.Object.assign(worker, { run: () => 3 });',
    'let replace = Object.assign; replace(worker, { run: () => 3 });',
    'const { assign } = Object; assign(worker, { run: () => 3 });',
    "const replace = Reflect.set; replace(worker, 'run', () => 3);",
  ])('accounts for the reflective receiver mutation %s', (mutation) => {
    const source = [
      'class First { run() { return 1; } }',
      'class Second { run() { return 2; } }',
      'const worker = new First();',
      mutation,
      'export function read() { return worker.run(); }',
    ];
    const finding = Fixture.capability(
      Fixture.callable('read', 5),
      [Fixture.callable('First.run', 1)],
      [Fixture.lines(5)],
    );
    expect(Fixture.implementations(Fixture.bind(source, [finding]).draft.candidate())).toEqual([]);
  });

  it.each([
    "Reflect.set(other, 'run', () => 3);",
    "Reflect.set(worker, 'metadata', 3);",
    'Object.setPrototypeOf(other, new Second());',
    "const Reflect = { set(_receiver: First, _key: string, _value: unknown) { return true; } }; Reflect.set(worker, 'run', () => 3);",
    'const Object = { setPrototypeOf(_receiver: First, _other: Second) {} }; Object.setPrototypeOf(worker, new Second());',
  ])('retains the worker implementation for the separate operation %s', (mutation) => {
    const source = [
      'class First { run() { return 1; } }',
      'class Second { run() { return 2; } }',
      'const worker = new First(); const other = new First();',
      mutation,
      'export function read() { return worker.run(); }',
    ];
    const finding = Fixture.capability(
      Fixture.callable('read', 5),
      [Fixture.callable('First.run', 1)],
      [Fixture.lines(5)],
    );
    expect(Fixture.implementations(Fixture.bind(source, [finding]).draft.candidate())).toEqual([
      'run',
    ]);
  });

  it.each([
    'const holder: { v: { run(): number } } = { v: worker }; holder.v.run = () => 3;',
    'const holder: { worker: Second } = { worker }; const alias = holder; alias.worker.run = () => 3;',
    'const ref = { v: worker }; const holder: { v: Second } = { ...ref }; holder.v.run = () => 3;',
    'const holder: { v: Second } = { v: worker }; const { v } = holder; v.run = () => 3;',
    'const holder: { v: Second } = { v: worker }; const { v: renamed } = holder; renamed.run = () => 3;',
  ])('accounts for mutation through the stored object receiver in %s', (mutation) => {
    const source = [
      'class First { run() { return 1; } }',
      'class Second { run() { return 2; } }',
      'const worker = new First();',
      mutation,
      'export function read() { return worker.run(); }',
    ];
    const finding = Fixture.capability(
      Fixture.callable('read', 5),
      [Fixture.callable('First.run', 1)],
      [Fixture.lines(5)],
    );
    expect(Fixture.implementations(Fixture.bind(source, [finding]).draft.candidate())).toEqual([]);
  });

  it('keeps separate receiver allocations in holders with the same declared type', () => {
    const source = [
      'class First { run() { return 1; } }',
      'interface Box { v: { run(): number }; }',
      'const worker = new First(); const other = new First();',
      'const selected: Box = { v: worker }; const untouched: Box = { v: other }; untouched.v.run = () => 3;',
      'export function read() { return worker.run(); }',
    ];
    const finding = Fixture.capability(
      Fixture.callable('read', 5),
      [Fixture.callable('First.run', 1)],
      [Fixture.lines(5)],
    );
    expect(Fixture.implementations(Fixture.bind(source, [finding]).draft.candidate())).toEqual([
      'run',
    ]);
  });

  it.each([
    ["Reflect.defineProperty(holder, 'v', { value: STORED });", true],
    ["Object.defineProperty(holder, 'v', { value: STORED });", true],
    ['Object.defineProperties(holder, { v: { value: STORED } });', true],
    [
      "const patch: PropertyDescriptor = { value: STORED }; Reflect.defineProperty(holder, 'v', patch);",
      true,
    ],
    [
      "const patch: PropertyDescriptor = { value: STORED }; Reflect.defineProperty(holder, 'v', { ...patch });",
      true,
    ],
    [
      "const patch: PropertyDescriptor = { value: STORED }; Reflect.defineProperty(holder, 'v', { value: other, ...patch });",
      true,
    ],
    [
      "const patch: PropertyDescriptor = { value: STORED }; Reflect.defineProperty(holder, 'v', { ...patch, value: other });",
      false,
    ],
  ])('tracks the allocation stored through %s', (assignment, possibleWrite) => {
    const source = [
      'class First { run() { return 1; } }',
      'class Second { run() { return 2; } }',
      'const worker = new First(); const other = new First();',
      'const holder: {v: Second} = {v: new Second()};',
      'export function read() { return worker.run(); }',
    ];
    const finding = Fixture.capability(
      Fixture.callable('read', 5),
      [Fixture.callable('First.run', 1)],
      [Fixture.lines(5)],
    );
    const accepted = Fixture.bind(
      [...source, assignment.replace('STORED', 'other'), 'holder.v.run = () => 3;'],
      [finding],
    );
    const selected = Fixture.bind(
      [...source, assignment.replace('STORED', 'worker'), 'holder.v.run = () => 3;'],
      [finding],
    );
    expect(Fixture.implementations(accepted.draft.candidate())).toEqual(['run']);
    expect(Fixture.implementations(selected.draft.candidate())).toEqual(
      possibleWrite ? [] : ['run'],
    );
  });

  it.each(['() => secret()', '{ dormant() { return secret(); } }'])(
    'excludes the nested %s as evidence for the outer call',
    (callback) => {
      const declaration = `export function read() { return new First(${callback}).run(); }`;
      const source = [
        'class First { constructor(_ignored: unknown) {} run() { return 1; } }',
        'function secret() { return 2; }',
        declaration,
      ];
      const finding = Fixture.capability(
        Fixture.callable('read', 3),
        [Fixture.callable('First.run', 1)],
        [Fixture.columns(3, declaration, 'secret()')],
      );
      expect(Fixture.implementations(Fixture.bind(source, [finding]).draft.candidate())).toEqual(
        [],
      );
      const targetWitness = { ...finding, evidence: [Fixture.columns(3, declaration, 'run()')] };
      expect(
        Fixture.implementations(Fixture.bind(source, [targetWitness]).draft.candidate()),
      ).toEqual(['run']);
    },
  );

  it('accepts a concrete direct body with precise evidence and rejects an adjacent flag', () => {
    const lines = ['export function read() { return 1; } const flag = false;'];
    const entry = Fixture.callable('read', 1);
    const valid = Fixture.capability(
      entry,
      [entry],
      [Fixture.columns(1, lines.join(''), 'return 1;')],
    );
    const checked = Fixture.bind(lines, [valid]).draft.candidate();
    expect(Fixture.implementations(checked)).toEqual(['read']);
    const [association] = checked.provenance.associations.filter(({ associationId }) =>
      checked.associations.some(
        ({ id, kind }) => id === associationId && kind === AssociationKinds.ImplementedBy,
      ),
    );
    const [support] = association?.supports ?? [];
    expect(association?.supports).toHaveLength(1);
    expect(support?.basis).toBe('source-supported');
    expect(checked.provenance.runs.find(({ id }) => id === support?.runId)).toMatchObject({
      producer: SourceBindingPolicy.producer,
      producerVersion: '2',
    });
    const operation = checked.records.find(({ kind }) => kind === RecordKinds.Operation);
    const interpretation = checked.provenance.facts.find(
      ({ subjectId, object }) =>
        subjectId === operation?.id && object.kind === 'literal' && object.value === valid.purpose,
    );
    expect(interpretation?.supports).toEqual([
      expect.objectContaining({ runId: 'offline-producer', basis: 'inferred' }),
    ]);

    const rejected = Fixture.bind(lines, [
      { ...valid, evidence: [Fixture.columns(1, lines.join(''), 'flag = false')] },
    ]);
    expect(Fixture.implementations(rejected.draft.candidate())).toEqual([]);
    expect(rejected.findingEvidence.get('checked')?.limitations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ reason: 'capability-citation-unrelated' }),
      ]),
    );
  });

  it.each(['encrypt()', '/* encrypt() */', '   ', 'as number', 'number', ';'])(
    'rejects a citation of only %j inside an executable statement',
    (snippet) => {
      const line = 'export function read() { return /* encrypt() */   (1 as number); }';
      const entry = Fixture.callable('read', 1);
      const result = Fixture.bind(
        [line],
        [Fixture.capability(entry, [entry], [Fixture.columns(1, line, snippet)])],
      );

      expect(Fixture.implementations(result.draft.candidate())).toEqual([]);
      expect(result.findingEvidence.get('checked')?.limitations).toContainEqual(
        expect.objectContaining({ reason: 'capability-citation-unrelated' }),
      );
    },
  );

  it('distinguishes executable bytes from erased syntax after a multibyte comment', () => {
    const line = 'export function read() { return /* čaj */ (1 as number); }';
    const entry = Fixture.callable('read', 1);
    const result = Fixture.bind(
      [line],
      [
        Fixture.capability(
          entry,
          [entry],
          [Fixture.columns(1, line, '1'), Fixture.columns(1, line, 'number')],
        ),
      ],
    );

    expect(Fixture.implementations(result.draft.candidate())).toEqual(['read']);
    expect(result.findingEvidence.get('checked')?.limitations).toEqual([
      expect.objectContaining({ reason: 'capability-citation-unrelated' }),
    ]);
  });

  it('retains the individual static calls and target body of a multihop call-site entry', () => {
    const lines = [
      'export function read() { return pass(); }',
      'function pass() { return bridge(); }',
      'function bridge() { return put(); }',
      'function put() { return 1; }',
      'function unrelated() { return 2; }',
    ];
    const claims = [
      Fixture.capability(
        { ...Fixture.lines(1), kind: 'invocation' },
        [Fixture.callable('put', 4), Fixture.callable('unrelated', 5)],
        [Fixture.lines(1), Fixture.lines(4), Fixture.lines(5)],
        Fixture.callable('read', 1),
      ),
    ];
    const result = Fixture.bind(lines, claims);
    const snapshot = result.draft.candidate();
    expect(Fixture.implementations(snapshot)).toEqual(['put']);
    const implementation = snapshot.associations.find(
      ({ kind }) => kind === AssociationKinds.ImplementedBy,
    );
    const evidence = snapshot.provenance.associations.find(
      ({ associationId }) => associationId === implementation?.id,
    )?.supports[0]?.evidenceIds;
    expect(
      new Set(
        snapshot.records.flatMap((record) =>
          record.kind === RecordKinds.SourceSpan && evidence?.includes(record.id)
            ? [record.startLine]
            : [],
        ),
      ),
    ).toEqual(new Set([1, 2, 3, 4]));
    const operation = snapshot.records.find(({ kind }) => kind === RecordKinds.Operation);
    expect(snapshot.records).toContainEqual(
      expect.objectContaining({
        kind: RecordKinds.AnalysisGap,
        subjectId: operation?.id,
        reason: 'capability-connection-unconfirmed',
      }),
    );
  });

  it.each([
    ['iterator();', 'return work();', []],
    ['const pending = iterator();', 'yield work();', []],
    ['iterator().next();', 'return work();', ['work']],
    ['iterator().next();', 'yield work();', ['work']],
    ['iterator().next();', 'yield 1; return work();', []],
    ['for (const value of iterator()) { void value; }', 'yield work();', ['work']],
    ['const values = [...iterator()];', 'yield work();', ['work']],
  ] as const)('checks whether %s reaches the generator body %s', (body, generator, expected) => {
    const lines = [
      `export function read() { ${body} }`,
      `function* iterator() { ${generator} }`,
      'function work() { return 1; }',
    ];
    const result = Fixture.bind(lines, [
      Fixture.capability(
        Fixture.callable('read', 1),
        [Fixture.callable('work', 3)],
        [Fixture.lines(2)],
      ),
    ]);

    expect(Fixture.implementations(result.draft.candidate())).toEqual(expected);
  });

  it('does not use a comment within a call target as evidence for calling the method', () => {
    const line = 'function read() { return new First(). /* encrypt() */ run(); }';
    const result = Fixture.bind(
      ['class First { run() { return 1; } }', line],
      [
        Fixture.capability(
          Fixture.callable('read', 2),
          [Fixture.callable('First.run', 1)],
          [Fixture.columns(2, line, 'encrypt()')],
        ),
      ],
    );

    expect(Fixture.implementations(result.draft.candidate())).toEqual([]);
    expect(result.findingEvidence.get('checked')?.limitations).toContainEqual(
      expect.objectContaining({ reason: 'capability-citation-unrelated' }),
    );
  });

  it('connects a controller method to an unambiguous concrete service method', () => {
    const lines = [
      'class PaymentService { authorize(amount: number) { return amount > 0; } }',
      'export class PaymentController {',
      '  constructor(private readonly service: PaymentService) {}',
      '  authorize(amount: number) {',
      '    return this.service.authorize(amount);',
      '  }',
      '}',
    ];
    const entry = Fixture.callable('PaymentController.authorize', 4, 6);
    const finding = Fixture.capability(
      entry,
      [Fixture.callable('PaymentService.authorize', 1)],
      [Fixture.lines(5)],
    );
    expect(Fixture.implementations(Fixture.bind(lines, [finding]).draft.candidate())).toEqual([
      'authorize',
    ]);
  });

  it.each(['method', 'class'] as const)(
    'accepts a source-checked %s through a readonly private field initialized once in the constructor',
    (anchor) => {
      const lines = [
        'class ConcreteFormatter {',
        '  format(id: string) { return "[" + id + "]"; }',
        '}',
        'class Controller {',
        '  readonly #formatter: ConcreteFormatter;',
        '  constructor(formatter: ConcreteFormatter) {',
        '    this.#formatter = formatter;',
        '  }',
        '  create(id: string) {',
        '    return this.#formatter.format(id);',
        '  }',
        '}',
      ];
      const finding = Fixture.capability(
        Fixture.callable('Controller.create', 9, 11),
        [
          anchor === 'method'
            ? Fixture.callable('ConcreteFormatter.format', 2)
            : { ...Fixture.lines(1, 3), kind: 'class', qualifiedSymbol: 'ConcreteFormatter' },
        ],
        [Fixture.lines(2), Fixture.lines(10)],
      );
      expect(Fixture.implementations(Fixture.bind(lines, [finding]).draft.candidate())).toEqual([
        'format',
      ]);
      const reassigned = [...lines];
      reassigned[6] = '    this.#formatter = formatter; this.#formatter = new ConcreteFormatter();';
      expect(
        Fixture.implementations(Fixture.bind(reassigned, [finding]).draft.candidate()),
      ).toEqual([]);
    },
  );

  it.each([
    {
      case: 'a union receiver',
      lines: [
        'class First { run() { return 1; } }',
        'class Second { run() { return 2; } }',
        'export function entry(worker: First | Second) { return worker.run(); }',
      ],
      symbol: 'First.run',
    },
    {
      case: 'an assignment to the method',
      lines: [
        'class First { run() { return 1; } }',
        'const worker = new First(); worker.run = () => 2;',
        'export function entry() { return worker.run(); }',
      ],
      symbol: 'First.run',
    },
    {
      case: 'a concrete base annotation with two known overrides',
      lines: [
        'class Base { run() { return 0; } }',
        'class First extends Base { run() { return 1; } } class Second extends Base { run() { return 2; } }',
        'export function entry(flag: boolean) { const worker: Base = flag ? new First() : new Second(); return worker.run(); }',
      ],
      symbol: 'Base.run',
    },
    {
      case: 'a structurally compatible receiver with a different concrete initializer',
      lines: [
        'class First { run() { return 1; } }',
        'class Second { run() { return 2; } }',
        'export function entry() { const worker: First = new Second(); return worker.run(); }',
      ],
      symbol: 'First.run',
    },
    {
      case: 'a structurally compatible annotation that erases initializer alternatives',
      lines: [
        'class First { run() { return 1; } }',
        'class Second { run() { return 2; } }',
        'export function entry(flag: boolean) { const worker: First = flag ? new First() : new Second(); return worker.run(); }',
      ],
      symbol: 'First.run',
    },
    {
      case: 'a local alias of a structurally compatible alternative',
      lines: [
        'class First { run() { return 1; } }',
        'class Second { run() { return 2; } }',
        'export function entry() { const other = new Second(); const worker: First = other; return worker.run(); }',
      ],
      symbol: 'First.run',
    },
    {
      case: 'a local alias of a union parameter',
      lines: [
        'class First { run() { return 1; } }',
        'class Second { run() { return 2; } }',
        'export function entry(input: First | Second) { const worker: First = input; return worker.run(); }',
      ],
      symbol: 'First.run',
    },
    {
      case: 'a signature with no checked concrete target',
      lines: [
        'interface Port { run(): number; }',
        'class First implements Port { run() { return 1; } }',
        'export function entry(worker: Port) { return worker.run(); }',
      ],
      symbol: 'Port.run',
    },
  ])('does not confirm $case', ({ lines, symbol }) => {
    const entry = Fixture.callable('entry', 3);
    const result = Fixture.bind(lines, [
      Fixture.capability(
        entry,
        [Fixture.callable(symbol, 1)],
        [Fixture.lines(1), Fixture.lines(3)],
      ),
    ]);
    expect(result.dispositions).toMatchObject([{ id: 'checked', status: 'withheld' }]);
    expect(Fixture.implementations(result.draft.candidate())).toEqual([]);
    expect(result.findingEvidence.get('checked')?.limitations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          reason:
            symbol === 'Port.run'
              ? 'invalid-capability-implementation'
              : 'capability-dispatch-unconfirmed',
        }),
      ]),
    );
  });

  it.each(['function parameter', 'parameter property', 'private readonly field'] as const)(
    'checks the actual source arguments of a %s with a compatible type annotation',
    (form) => {
      const shared = [
        'class First { run() { return 1; } }',
        'class Second { run() { return 2; } }',
      ];
      const inputs =
        form === 'function parameter'
          ? ['export function entry(worker: First) { return worker.run(); }']
          : form === 'parameter property'
            ? [
                'class Controller {',
                '  constructor(private readonly worker: First) {}',
                '  entry() { return this.worker.run(); }',
                '}',
              ]
            : [
                'class Controller {',
                '  readonly #worker: First;',
                '  constructor(worker: First) { this.#worker = worker; }',
                '  entry() { return this.#worker.run(); }',
                '}',
              ];
      const entry = Fixture.callable(
        form === 'function parameter' ? 'entry' : 'Controller.entry',
        form === 'function parameter' ? 3 : form === 'parameter property' ? 5 : 6,
      );
      const finding = Fixture.capability(
        entry,
        [Fixture.callable('First.run', 1)],
        [Fixture.lines(1)],
      );
      const invoke = form === 'function parameter' ? 'entry' : 'new Controller';
      const suffix = form === 'function parameter' ? ';' : '.entry();';
      const genuine = [...shared, ...inputs, `${invoke}(new First())${suffix}`];
      const alternate = [...genuine, `${invoke}(new Second())${suffix}`];
      expect(Fixture.implementations(Fixture.bind(genuine, [finding]).draft.candidate())).toEqual([
        'run',
      ]);
      expect(Fixture.implementations(Fixture.bind(alternate, [finding]).draft.candidate())).toEqual(
        [],
      );
    },
  );

  it.each([
    ['service: First = new First();', 'new Controller()'],
    ['constructor(public service: First) {}', 'new Controller(new First())'],
  ] as const)('checks replacements of the receiver field declared by %s', (field, create) => {
    const lines = [
      'class First { run() { return 1; } }',
      'class Other { run() { return 2; } }',
      `class Controller { ${field}`,
      '  read() { return this.service.run(); }',
      '}',
      `const c = ${create};`,
    ];
    const finding = Fixture.capability(
      Fixture.callable('Controller.read', 4),
      [Fixture.callable('First.run', 1)],
      [Fixture.lines(4)],
    );
    const original = Fixture.bind([...lines, 'c.read();'], [finding]);
    const changed = Fixture.bind([...lines, 'c.service = new Other(); c.read();'], [finding]);

    expect(Fixture.implementations(original.draft.candidate())).toEqual(['run']);
    expect(Fixture.implementations(changed.draft.candidate())).toEqual([]);
    expect(changed.findingEvidence.get('checked')?.limitations).toContainEqual(
      expect.objectContaining({ reason: 'capability-dispatch-unconfirmed' }),
    );
  });

  it.each([
    ['alias(new Other());', []],
    ['const chained = alias; chained(new Other());', []],
    [
      'function other(x: First) { return 0; } const typed: typeof other = read; typed(new Other());',
      [],
    ],
    ['alias(new First()); alias(new Other());', []],
    ['alias(new First());', ['run']],
  ] as const)(
    'tracks the implementation inputs of a typed function alias in %s',
    (calls, expected) => {
      const lines = [
        'class First { run() { return 1; } }',
        'class Other { run() { return 2; } }',
        'function read(x: First) { return x.run(); }',
        'const alias: (x: First) => number = read;',
        calls,
      ];
      const result = Fixture.bind(lines, [
        Fixture.capability(
          Fixture.callable('read', 3),
          [Fixture.callable('First.run', 1)],
          [Fixture.lines(3)],
        ),
      ]);

      expect(Fixture.implementations(result.draft.candidate())).toEqual(expected);
    },
  );

  it.each([
    ['let alias: Second = new Second(); alias = worker; alias.run = () => 3;', []],
    ['const alias: Second = other; const chained = alias; chained["run"] = () => 3;', ['run']],
    ['const alias: Second = worker; const chained = alias; chained["run"] = () => 3;', []],
    ['function replace(alias: Second) { alias.run = () => 3; } replace(worker);', []],
    ['function replace(alias: Second) { alias.run = () => 3; } replace(other);', ['run']],
    ['First.prototype.run = () => 3;', []],
    ['Object.assign(worker, { run: () => 2 });', []],
    ['Object.assign.call(Object, worker, { run: () => 2 });', []],
    ['Object.assign.apply(Object, [worker, { run: () => 2 }]);', []],
    ['const patch = { run: () => 2 }; Reflect.apply(Object.assign, Object, [worker, patch]);', []],
    ['const assign = Object.assign; assign.call(Object, worker, { run: () => 2 });', []],
    ['const args = [worker, { run: () => 2 }]; Reflect.apply(Object.assign, Object, args);', []],
    [
      'const args = [other, { run: () => 2 }]; args[0] = worker; Reflect.apply(Object.assign, Object, args);',
      [],
    ],
    [
      'const args = [other, { run: () => 2 }]; Reflect.apply(Object.assign, Object, args);',
      ['run'],
    ],
    ['const out = Object.assign.call(Object, worker, {}); out.run = () => 2;', []],
    ['const out = Object.assign.call(Object, other, {}); out.run = () => 2;', ['run']],
    ['Object.assign.call(Object, other, { run: () => 2 });', ['run']],
    ['Reflect.apply(Object.assign, Object, [worker, { flag: true }]);', ['run']],
    [
      'const Object = { assign(...args: unknown[]) {} }; Object.assign.call(Object, worker, { run: () => 2 });',
      ['run'],
    ],
    ['Object.assign(worker, { flag: true }, { run() { return 2; } });', []],
    ['Object.defineProperty(worker, "run", { value: () => 2 });', []],
    ['Object.defineProperties(worker, { run: { value: () => 2 } });', []],
    ['const alias = worker; Object.assign(alias, { run: () => 2 });', []],
    ['declare const key: string; Object.defineProperty(worker, key, { value: () => 2 });', []],
    ['Object.assign(other, { run: () => 2 });', ['run']],
    ['Object.assign(worker, { flag: true });', ['run']],
    ['Object.assign(worker, { flag: true } as const);', ['run']],
    ['Object.defineProperty(worker, "flag", { value: true });', ['run']],
    [
      'const Object = { assign(...args: unknown[]) {} }; Object.assign(worker, { run: () => 2 });',
      ['run'],
    ],
  ] as const)('attributes method writes to the possible allocations in %s', (write, expected) => {
    const lines = [
      'class First { run() { return 1; } }',
      'class Second { run() { return 2; } }',
      'const worker = new First(); const other = new First();',
      write,
      'export function read() { return worker.run(); }',
    ];
    const finding = Fixture.capability(
      Fixture.callable('read', 5),
      [Fixture.callable('First.run', 1)],
      [Fixture.lines(5)],
    );
    expect(Fixture.implementations(Fixture.bind(lines, [finding]).draft.candidate())).toEqual(
      expected,
    );
  });

  it.each([
    ['function obtain(): Second { return worker; }', 'obtain()', []],
    ['const obtain = (): Second => worker;', 'obtain()', []],
    ['function obtain(input: First): Second { return input; }', 'obtain(worker)', []],
    ['function obtain(): Second { return other; }', 'obtain()', ['run']],
  ] as const)('tracks the origin of method writes through %s', (factory, call, expected) => {
    const lines = [
      'class First { run() { return 1; } }',
      'class Second { run() { return 2; } }',
      'const worker = new First(); const other = new First();',
      factory,
      `const alias = ${call}; alias.run = () => 3;`,
      'export function read() { return worker.run(); }',
    ];
    const finding = Fixture.capability(
      Fixture.callable('read', 6),
      [Fixture.callable('First.run', 1)],
      [Fixture.lines(6)],
    );
    expect(Fixture.implementations(Fixture.bind(lines, [finding]).draft.candidate())).toEqual(
      expected,
    );
  });

  it.each([
    ['worker', []],
    ['other', ['run']],
  ] as const)(
    'keeps a write through a reassigned constructor input linked to %s',
    (origin, expected) => {
      const lines = [
        'class First { run() { return 1; } }',
        'class Second { run() { return 2; } }',
        'const worker = new First(); const other = new First();',
        `class Holder { readonly #alias: Second; constructor(alias: Second) { alias = ${origin}; this.#alias = alias; } replace() { this.#alias.run = () => 3; } }`,
        'new Holder(new Second()).replace();',
        'export function read() { return worker.run(); }',
      ];
      const finding = Fixture.capability(
        Fixture.callable('read', 6),
        [Fixture.callable('First.run', 1)],
        [Fixture.lines(6)],
      );
      expect(Fixture.implementations(Fixture.bind(lines, [finding]).draft.candidate())).toEqual(
        expected,
      );
    },
  );

  it.each([
    ['class First { read() { return this.run(); } run() { return 1; } }', 'First.read', 1],
    ['class First { run() { return 1; } }', 'read', 2],
  ] as const)(
    'withholds an open %s receiver when a conflicting allocation is visible',
    (first, name, line) => {
      const lines = [first, 'export function read(input: First) { return input.run(); }'];
      const finding = Fixture.capability(
        Fixture.callable(name, line),
        [Fixture.callable('First.run', 1)],
        [Fixture.lines(line)],
      );
      expect(Fixture.implementations(Fixture.bind(lines, [finding]).draft.candidate())).toEqual([
        'run',
      ]);
      const changed = [...lines, 'const different = new First(); different.run = () => 3;'];
      expect(Fixture.implementations(Fixture.bind(changed, [finding]).draft.candidate())).toEqual(
        [],
      );
    },
  );

  it('accepts a direct call on an unchanged allocation of the base class with an unrelated override', () => {
    const lines = [
      'class Base { run() { return 1; } }',
      'class Child extends Base { run() { return 2; } }',
      'export function entry() { const worker = new Base(); return worker.run(); }',
    ];
    const result = Fixture.bind(lines, [
      Fixture.capability(
        Fixture.callable('entry', 3),
        [Fixture.callable('Base.run', 1)],
        [Fixture.lines(3)],
      ),
    ]);
    expect(Fixture.implementations(result.draft.candidate())).toEqual(['run']);
  });

  it.each([
    ['unrelated', 7, 4, []],
    ['read', 1, 4, []],
    ['legit', 6, 2, ['legit']],
  ] as const)(
    'checks reachability before using %s as implementation evidence',
    (symbol, declaration, citation, expected) => {
      const lines = [
        'export function read() {',
        '  legit();',
        '  return 1;',
        '  unrelated();',
        '}',
        'function legit() { return 2; }',
        'function unrelated() { return 3; }',
      ];
      const result = Fixture.bind(lines, [
        Fixture.capability(
          Fixture.callable('read', 1, 5),
          [Fixture.callable(symbol, declaration, symbol === 'read' ? 5 : declaration)],
          [Fixture.lines(citation)],
        ),
      ]);
      expect(Fixture.implementations(result.draft.candidate())).toEqual(expected);
    },
  );

  it('treats a dormant nested callable body as separate from its enclosing assignment', () => {
    const lines = [
      'export function read() {',
      '  const ignored = () => {',
      '    const flag = false;',
      '  };',
      '  return 1;',
      '}',
    ];
    const read = Fixture.callable('read', 1, 6);
    const finding = Fixture.capability(read, [read], [Fixture.lines(3)]);
    expect(Fixture.implementations(Fixture.bind(lines, [finding]).draft.candidate())).toEqual([]);
    expect(
      Fixture.implementations(
        Fixture.bind(lines, [{ ...finding, evidence: [Fixture.lines(5)] }]).draft.candidate(),
      ),
    ).toEqual(['read']);
  });

  it('does not use a deferred default parameter as evidence for the enclosing assignment', () => {
    const lines = [
      'export function read() {',
      '  const ignored = (flag = false) => 0;',
      '  return 1;',
      '}',
    ];
    const read = Fixture.callable('read', 1, 4);
    const nested = Fixture.capability(
      read,
      [read],
      [Fixture.columns(2, lines[1] ?? '', 'flag = false')],
    );
    expect(Fixture.implementations(Fixture.bind(lines, [nested]).draft.candidate())).toEqual([]);
    const direct = { ...nested, evidence: [Fixture.lines(3)] };
    expect(Fixture.implementations(Fixture.bind(lines, [direct]).draft.candidate())).toEqual([
      'read',
    ]);
  });

  it('does not let leading trivia make a dormant nested body evidence for its enclosing assignment', () => {
    const line = 'function read() { const unused = /* ignored */ () => 1; }';
    const read = Fixture.callable('read', 1);
    const result = Fixture.bind(
      [line],
      [Fixture.capability(read, [read], [Fixture.columns(1, line, '/* ignored */ () => 1')])],
    );

    expect(Fixture.implementations(result.draft.candidate())).toEqual([]);
  });

  it('uses complete control-flow evidence to exclude a call after two returning branches', () => {
    const lines = [
      'export function read(available: boolean) {',
      '  if (available) { return 1; } else { return 2; }',
      '  unrelated();',
      '}',
      'function unrelated() { return 3; }',
    ];
    const result = Fixture.bind(lines, [
      Fixture.capability(
        Fixture.callable('read', 1, 4),
        [Fixture.callable('unrelated', 5)],
        [Fixture.lines(3)],
      ),
    ]);
    expect(Fixture.implementations(result.draft.candidate())).toEqual([]);
  });

  it.each([
    'if (false) { unrelated(); } return legit();',
    'if (0) { unrelated(); } return legit();',
    'if (-0) { unrelated(); } return legit();',
    'if (0x0n) { unrelated(); } return legit();',
    'const attempts = 0; if (attempts > 0) return unrelated(); return legit();',
    'const attempts = 0; if (attempts < -1) return unrelated(); return legit();',
    'const attempts = 0; if (attempts >= 1) return unrelated(); return legit();',
    'const attempts = 0; if (attempts <= 0) return legit(); return unrelated();',
    'const attempts = 0n; if (attempts > 0n) return unrelated(); return legit();',
    'try { const condition = 0 > 1; } catch { unrelated(); } return legit();',
    'for (const item of []) { unrelated(); } return legit();',
    'for (const [value = unrelated()] of [] as number[][]) {} return legit();',
    'for (const char of "") { unrelated(); } return legit();',
    'for (const key in {}) { unrelated(); } return legit();',
    'if (false as const) { unrelated(); } return legit();',
    'if ((false && available) satisfies boolean) { unrelated(); } return legit();',
    'if (<boolean>false) { unrelated(); } return legit();',
    'if (false!) { unrelated(); } return legit();',
    'if (1) { return legit(); } else { unrelated(); }',
    '0 && unrelated(); return legit();',
    'if (true) { return legit(); } else { unrelated(); }',
    'return (false) ? unrelated() : legit();',
    'while (false) { unrelated(); } return legit();',
    'false && unrelated(); return legit();',
    'true || unrelated(); return legit();',
    'if (true) { return legit(); } unrelated();',
    'if (false && available) { unrelated(); } return legit();',
    'if (true || available) { return legit(); } else { unrelated(); }',
    'if (available ? false : false) { unrelated(); } return legit();',
    'if (true && available) { return legit(); } else if (available ? false : false) { unrelated(); }',
  ])('does not use the unselected literal branch in %s', (body) => {
    const lines = [
      `export function read(available: boolean) { ${body} }`,
      'function unrelated() { return 1; }',
      'function legit() { return 2; }',
    ];
    const read = Fixture.callable('read', 1);
    const rejected = Fixture.columns(1, lines.join('\n'), 'unrelated()');
    for (const target of [read, Fixture.callable('unrelated', 2)]) {
      const result = Fixture.bind(lines, [Fixture.capability(read, [target], [rejected])]);
      expect.soft(Fixture.implementations(result.draft.candidate())).toEqual([]);
    }
    const result = Fixture.bind(lines, [
      Fixture.capability(
        read,
        [Fixture.callable('legit', 3)],
        [Fixture.columns(1, lines.join('\n'), 'legit()')],
      ),
    ]);
    expect(Fixture.implementations(result.draft.candidate())).toEqual(['legit']);
  });

  it.each([
    ['function make(): First { return new First(); }', ['run']],
    ['const make = (): First => new First();', ['run']],
    ['function make(): First { return new Second(); }', []],
    ['declare function make(): First;', []],
    ['function make(): First { if (Math.random()) return new First(); return new Second(); }', []],
  ] as const)('checks the receiver returned by the factory %s', (factory, expected) => {
    const lines = [
      'class First { run() { return 1; } }',
      'class Second { run() { return 2; } }',
      factory,
      'export function entry() { return make().run(); }',
    ];
    const result = Fixture.bind(lines, [
      Fixture.capability(
        Fixture.callable('entry', 4),
        [Fixture.callable('First.run', 1)],
        [Fixture.lines(4)],
      ),
    ]);
    expect(Fixture.implementations(result.draft.candidate())).toEqual(expected);
  });

  it.each([
    {
      receiver: 'a getter with a different concrete returned object',
      lines: [
        'class First { run() { return 1; } }',
        'class Second { run() { return 2; } }',
        'class Controller { get service(): First { return new Second(); }',
        'entry() { return this.service.run(); } }',
      ],
      entry: 'Controller.entry',
      line: 4,
      expected: [],
    },
    {
      receiver: 'a replacement object from the nominal class constructor',
      lines: [
        'class First { constructor() { return new Second(); } run() { return 1; } }',
        'class Second { run() { return 2; } }',
        'export function entry() { return new First().run(); }',
      ],
      entry: 'entry',
      line: 3,
      expected: [],
    },
    {
      receiver: 'an overload whose actual input contradicts the implementation annotation',
      lines: [
        'class First { run() { return 1; } }',
        'class Second { run() { return 2; } }',
        'function entry(worker: First): number;',
        'function entry(worker: First) { return worker.run(); }',
        'entry(new Second());',
      ],
      entry: 'entry',
      line: 4,
      expected: [],
    },
    {
      receiver: 'a plain initializer on this',
      lines: [
        'class First { run() { return 1; } }',
        'class Controller { private readonly service = new First();',
        'entry() { return this.service.run(); } }',
      ],
      entry: 'Controller.entry',
      line: 3,
      expected: ['run'],
    },
    {
      receiver: 'a supported overload with the same actual implementation receiver',
      lines: [
        'class First { run() { return 1; } }',
        'function entry(worker: First): number;',
        'function entry(worker: First) { return worker.run(); }',
        'entry(new First());',
      ],
      entry: 'entry',
      line: 3,
      expected: ['run'],
    },
  ])('checks $receiver through the declared target', ({ lines, entry, line, expected }) => {
    const result = Fixture.bind(lines, [
      Fixture.capability(
        Fixture.callable(entry, line),
        [Fixture.callable('First.run', 1)],
        [Fixture.lines(line)],
      ),
    ]);
    expect(Fixture.implementations(result.draft.candidate())).toEqual(expected);
  });

  it('keeps decisive receiver origins in the inspected implementation support', () => {
    const lines = [
      'class First { run() { return 1; } }',
      'function make(): First {',
      '  return new First();',
      '}',
      'function entry(worker: First) {',
      '  return worker.run();',
      '}',
      'entry(make());',
      'const flag = false;',
    ];
    const result = Fixture.bind(lines, [
      Fixture.capability(
        Fixture.callable('entry', 5, 7),
        [Fixture.callable('First.run', 1)],
        [Fixture.lines(6), Fixture.lines(9)],
      ),
    ]);
    const candidate = result.draft.candidate();
    const association = candidate.associations.find(
      ({ kind }) => kind === AssociationKinds.ImplementedBy,
    );
    const supports =
      candidate.provenance.associations.find(
        ({ associationId }) => associationId === association?.id,
      )?.supports ?? [];
    expect(supports).toHaveLength(1);
    const ids = new Set(supports.flatMap(({ evidenceIds }) => evidenceIds));
    const bytes = Buffer.from(lines.join('\n'));
    const excerpts = candidate.records.flatMap((record) =>
      record.kind === RecordKinds.SourceSpan && ids.has(record.id)
        ? [bytes.subarray(record.startByte, record.endByteExclusive).toString('utf8')]
        : [],
    );
    expect(excerpts).toEqual(expect.arrayContaining(['new First()', 'make()']));
    expect(excerpts.join('\n')).not.toContain('flag');
  });

  it('recognizes plain this, static and namespace call receivers', () => {
    const lines = [
      "import * as operations from './operations';",
      'class Local {',
      '  run() { return this.read(); }',
      '  read() { return 1; }',
      '  static readStatic() { return 2; }',
      '}',
      'export function readStatic() { return Local.readStatic(); }',
      'export function readExternal() { return operations.external(); }',
    ];
    const cases = [
      [Fixture.callable('Local.run', 3), Fixture.callable('Local.read', 4), 'read'],
      [Fixture.callable('readStatic', 7), Fixture.callable('Local.readStatic', 5), 'readStatic'],
      [
        Fixture.callable('readExternal', 8),
        { ...Fixture.callable('external', 1), path: 'operations.ts' },
        'external',
      ],
    ] as const;
    for (const [entry, implementation, target] of cases) {
      const finding = Fixture.capability(entry, [implementation], [{ path, range: entry.range }]);
      const result = Fixture.bind(lines, [finding], {
        'operations.ts': 'export function external() { return 3; }',
      });
      expect(Fixture.implementations(result.draft.candidate())).toEqual([target]);
    }
  });

  it.each([
    ['worker', 'alias.run = () => 3;', []],
    ['worker', 'const chained = alias; chained["run"] = () => 3;', []],
    ['worker', 'const untouched = alias;', ['run']],
    ['new Second()', 'alias.run = () => 3;', ['run']],
  ] as const)(
    'checks writes to the actual receiver behind alias %s in %s',
    (origin, write, expected) => {
      const lines = [
        'class First { run() { return 1; } }',
        'class Second { run() { return 2; } }',
        'const worker = new First();',
        `const alias: Second = ${origin}; ${write}`,
        'export function read() { return worker.run(); }',
      ];
      const finding = Fixture.capability(
        Fixture.callable('read', 5),
        [Fixture.callable('First.run', 1)],
        [Fixture.lines(5)],
      );
      expect(Fixture.implementations(Fixture.bind(lines, [finding]).draft.candidate())).toEqual(
        expected,
      );
    },
  );

  it('does not select a method of a class solely because its citation names one of two reached methods', () => {
    const lines = [
      'class Worker {',
      '  run() { return 1; }',
      '  inspect() { return 2; }',
      '}',
      'export function entry() { const worker = new Worker(); return worker.run() + worker.inspect(); }',
    ];
    const result = Fixture.bind(lines, [
      Fixture.capability(
        Fixture.callable('entry', 5),
        [{ ...Fixture.lines(1, 4), kind: 'class', qualifiedSymbol: 'Worker' }],
        [Fixture.lines(2)],
      ),
    ]);
    expect(Fixture.implementations(result.draft.candidate())).toEqual([]);
    expect(result.findingEvidence.get('checked')?.limitations).toEqual(
      expect.arrayContaining([expect.objectContaining({ reason: 'capability-class-ambiguous' })]),
    );
  });

  it('does not use a citation from a recursive detour as support for a separate relationship', () => {
    const lines = [
      'export function entry(): number { loop(); return put(); }',
      'function loop(): number { return entry(); }',
      'function put() { return 1; }',
    ];
    const result = Fixture.bind(lines, [
      Fixture.capability(
        Fixture.callable('entry', 1),
        [Fixture.callable('put', 3)],
        [Fixture.lines(2)],
      ),
    ]);
    expect(Fixture.implementations(result.draft.candidate())).toEqual([]);
  });

  it('never establishes a disconnected pair when unrelated code and citations are added', () => {
    const lines = ['export function read() { return 1; }', 'function disconnected() { return 2; }'];
    const entry = Fixture.callable('read', 1);
    const unsupported = Fixture.capability(
      entry,
      [Fixture.callable('disconnected', 2)],
      [Fixture.lines(2)],
    );
    expect(Fixture.implementations(Fixture.bind(lines, [unsupported]).draft.candidate())).toEqual(
      [],
    );
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 0, max: 100 }), { minLength: 1, maxLength: 8 }),
        (values) => {
          const noise = values.map(
            (value, index) => `function additional${index}() { return disconnected() + ${value}; }`,
          );
          const findings = [
            {
              ...unsupported,
              evidence: [...unsupported.evidence, ...noise.map((_, i) => Fixture.lines(3 + i))],
            },
            { ...Fixture.capability(entry, [entry], [Fixture.lines(1)]), id: 'independent' },
          ];
          const checked = Fixture.bind([...lines, ...noise], findings);
          expect(checked.dispositions).toEqual([
            expect.objectContaining({ id: 'checked', status: 'withheld' }),
            expect.objectContaining({ id: 'independent', status: 'bound' }),
          ]);
          expect(Fixture.implementations(checked.draft.candidate())).toEqual(['read']);
        },
      ),
      { seed: 190104, numRuns: 32 },
    );
  }, 30_000);

  it('attributes stored writes to the selected allocations across equivalent storage forms', () => {
    fc.assert(
      fc.property(
        fc.constantFrom('run', 'save', 'flush'),
        fc.integer({ min: 0, max: 999 }),
        fc.constantFrom(
          'tuple',
          'computed object',
          'nested storage',
          'updated tuple',
          'dynamic key',
          'escaped array',
        ),
        fc.constantFrom('plain', 'asserted', 'non-null', 'satisfies'),
        fc.boolean(),
        (method, slot, form, wrapper, replacedWorker) => {
          const key = `slot${slot}`;
          const replaced = replacedWorker ? 'worker' : 'other';
          const unaffected = replacedWorker ? 'other' : 'worker';
          const [setup, stored] = (
            {
              tuple: [`const aliases: [Slot, Slot] = [${unaffected}, ${replaced}];`, 'aliases[1]'],
              'computed object': [
                `const key = '${key}'; const aliases: Record<string, Slot> = { [key]: ${replaced}, other: ${unaffected} };`,
                'aliases[key]',
              ],
              'nested storage': [
                `const key = '${key}'; const aliases: Record<string, [Slot]> = { [key]: [${replaced}] };`,
                'aliases[key][0]',
              ],
              'updated tuple': [
                `const aliases: [Slot] = [spare]; const alias = aliases; alias[0] = ${replaced};`,
                'aliases[0]',
              ],
              'dynamic key': [
                `declare const index: number; const aliases: Slot[] = [${replaced}];`,
                'aliases[index]',
              ],
              'escaped array': [
                `const aliases: Slot[] = [spare]; aliases.unshift(${replaced});`,
                'aliases[0]',
              ],
            } as const
          )[form];
          const receiver = {
            plain: stored,
            asserted: `(${stored} as Slot)`,
            'non-null': `${stored}!`,
            satisfies: `(${stored} satisfies Slot)`,
          }[wrapper];
          const lines = [
            `class Worker { ${method}() { return ${slot}; } }`,
            `type Slot = { ${method}(): number };`,
            'const worker = new Worker(); const other = new Worker(); const spare = new Worker();',
            `${setup} ${receiver}.${method} = () => ${slot + 1};`,
            `export function read() { return worker.${method}(); }`,
          ];
          const finding = Fixture.capability(
            Fixture.callable('read', 5),
            [Fixture.callable(`Worker.${method}`, 1)],
            [Fixture.lines(5)],
          );
          const result = Fixture.bind(lines, [finding]);
          expect(Fixture.implementations(result.draft.candidate())).toEqual(
            replacedWorker ? [] : [method],
          );
          expect(result.dispositions[0]?.status).toBe(replacedWorker ? 'withheld' : 'bound');
        },
      ),
      { seed: 190402, numRuns: 32 },
    );
  }, 30_000);

  it('associates writes and overrides with the selected declaration across generic instantiations', () => {
    fc.assert(
      fc.property(
        fc.constantFrom('run', 'save', 'flush'),
        fc.integer({ min: 0, max: 100 }),
        fc.constantFrom('prototype write', 'computed override', 'unrelated allocation'),
        (method, value, form) => {
          const lines = [
            `class First<T> { ${method}(x: T) { return x; } start(x: T) { return this.${method}(x); } }`,
            `const key = '${method}';`,
            form === 'prototype write'
              ? `First.prototype[key] = () => ${value};`
              : `class Second extends First<number> { [key](_x: number) { return ${value}; } }`,
            form === 'unrelated allocation'
              ? `const isolated = new First<number>(); export function read() { return isolated.${method}(${value}); }`
              : form === 'computed override'
                ? `new Second().start(${value});`
                : '',
          ];
          const entry =
            form === 'unrelated allocation'
              ? Fixture.callable('read', 4)
              : Fixture.callable('First.start', 1);
          const finding = Fixture.capability(
            entry,
            [Fixture.callable(`First.${method}`, 1)],
            [{ path, range: entry.range }],
          );
          const result = Fixture.bind(lines, [finding]);
          expect(Fixture.implementations(result.draft.candidate())).toEqual(
            form === 'unrelated allocation' ? [method] : [],
          );
        },
      ),
      { seed: 190404, numRuns: 20 },
    );
  }, 30_000);

  it('distinguishes known call arguments from callable values hidden behind storage or returns', () => {
    fc.assert(
      fc.property(
        fc.constantFrom('dispatch', 'execute', 'route'),
        fc.integer({ min: -50, max: 50 }),
        fc.constantFrom('array', 'factory', 'property'),
        fc.constantFrom('direct', 'call', 'apply', 'bind'),
        (name, value, escaped, tracked) => {
          const lines = [
            `class First { run() { return ${value}; } }`,
            `class Alternate { run() { return ${value + 1}; } }`,
            `export function ${name}(value: First) { return value.run(); }`,
            `const invoke = ${name};`,
            {
              direct: 'invoke(new First());',
              call: 'invoke.call(undefined, new First());',
              apply: 'invoke.apply(undefined, [new First()]);',
              bind: 'invoke.bind(undefined, new First())();',
            }[tracked],
          ];
          const hidden = {
            array: `const handlers: ((x: First) => number)[] = [${name}]; handlers[0](new Alternate());`,
            factory: `function factory(): (x: First) => number { return ${name}; } factory()(new Alternate());`,
            property: `const handlers: { choose: (x: First) => number } = { choose: ${name} }; handlers.choose(new Alternate());`,
          }[escaped];
          const finding = Fixture.capability(
            Fixture.callable(name, 3),
            [Fixture.callable('First.run', 1)],
            [Fixture.lines(3)],
          );
          expect(Fixture.implementations(Fixture.bind(lines, [finding]).draft.candidate())).toEqual(
            ['run'],
          );
          const result = Fixture.bind([...lines, hidden], [finding]);
          expect(result.dispositions[0]?.status).toBe('withheld');
          expect(Fixture.implementations(result.draft.candidate())).toEqual([]);
        },
      ),
      { seed: 190403, numRuns: 20 },
    );
  }, 30_000);

  it('distinguishes executable citations from skipped ones across control and storage syntax', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 500 }),
        fc.constantFrom('0', 'false', '""', '0n'),
        fc.constantFrom(
          'duplicate case',
          'later selector',
          'switch break',
          'nullish',
          'optional key',
          'field',
        ),
        (value, falsy, form) => {
          const [skipped, executed] = {
            'duplicate case': [
              `switch (input) { case ${value}: return 1; case ${value}: return work(); default: return 2; }`,
              `switch (input) { case ${value}: ; case ${value}: return work(); default: return 2; }`,
            ],
            'later selector': [
              `switch (${value} as number) { case ${value}: return 1; case work(): return 2; }`,
              `switch (${value} as number) { case ${value + 1}: return 1; case work(): return 2; }`,
            ],
            'switch break': [
              `switch (${value} as number) { case ${value}: return 1; default: break; } return work();`,
              `switch (${value} as number) { case ${value}: break; default: return 1; } return work();`,
            ],
            nullish: [
              `return (true ? ${falsy} : undefined) ?? work();`,
              `return (true ? null : ${falsy}) ?? work();`,
            ],
            'optional key': [
              `return (null as Record<number, number> | null)?.[work()];`,
              `return ({${value}: 1} as Record<number, number> | null)?.[work()];`,
            ],
            field: [
              'return class { result = work(); };',
              'return class { static result = work(); };',
            ],
          }[form];
          if (skipped === undefined || executed === undefined)
            throw new Error('Missing fixture control');
          const first = `export function skipped(input: number) { ${skipped} }`;
          const second = `export function executed(input: number) { ${executed} }`;
          const lines = [first, second, `function work() { return ${value}; }`];
          const skippedEntry = Fixture.callable('skipped', 1);
          const executedEntry = Fixture.callable('executed', 2);
          const result = Fixture.bind(lines, [
            {
              ...Fixture.capability(
                skippedEntry,
                [skippedEntry],
                [Fixture.columns(1, first, 'work()')],
              ),
              id: 'skipped',
            },
            {
              ...Fixture.capability(
                executedEntry,
                [executedEntry],
                [Fixture.columns(2, second, 'work()')],
              ),
              id: 'executed',
            },
          ]);
          expect(result.dispositions).toEqual([
            expect.objectContaining({ id: 'executed', status: 'bound' }),
            expect.objectContaining({ id: 'skipped', status: 'withheld' }),
          ]);
          expect(Fixture.implementations(result.draft.candidate())).toEqual(['executed']);
        },
      ),
      { seed: 190203, numRuns: 32 },
    );
  }, 30_000);
});
