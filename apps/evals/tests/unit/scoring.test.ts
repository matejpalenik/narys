import { describe, expect, it } from 'vitest';
import { CanonicalIdentity } from '@narys/workspace/semantic-model/domain/canonical-identity';
import type { SemanticFinding, SemanticFindingsArtifact } from '@narys/worker/findings';
import { Metrics } from '../../src/feature/evaluation/domain/model';
import { ExtractionScorer } from '../../src/feature/extraction/domain/extraction-scorer';
import { ReferenceEvidence } from '../../src/feature/extraction/domain/extraction-evidence';
import type { ExtractionOutput } from '../../src/feature/extraction/domain/extraction-output';
import { GroundTruthContract } from '../../src/feature/extraction/domain/ground-truth';
import { SemanticMatcher } from '../../src/feature/extraction/domain/semantic-matcher';
import {
  anchor,
  artifact,
  envelope,
  evidence,
  manifest,
  purpose,
  responsibility,
} from '../support/extraction-input';

const source = { repository: 'fixture/source', revision: 'r' };
function output(value: SemanticFindingsArtifact): ExtractionOutput {
  const text = JSON.stringify(value);
  return {
    version: 1,
    input: { ...source, sourceDigest: 'a'.repeat(64) },
    cleanup: 'deleted',
    discovery: {
      kind: 'retrieved',
      text,
      identity: { runId: envelope.runId, federationSha256: envelope.federationSha256 },
      sha256: CanonicalIdentity.sha256(text),
      redacted: false,
    },
    admission: { kind: 'not-run' },
    references: new ReferenceEvidence(
      source,
      new Map([[anchor.path, Buffer.from('export const probe = 1;\n')]]),
    ).inspect(value),
  };
}
const account = responsibility('expected');
const expectation = { id: 'expected', finding: account, category: 'required' };
function truth(expectations: readonly unknown[], completeness = 'partial') {
  return GroundTruthContract.parse({
    version: 1,
    completeness,
    scope: { paths: ['src'] },
    ontology: { required: ['software'], forbidden: ['auth'] },
    expectations,
  });
}

describe('extraction scoring', () => {
  it('counts recall once per distinct observation and keeps incomplete scopes explicit', () => {
    const data = artifact([
      responsibility('duplicate1'),
      responsibility('duplicate2'),
      purpose('unreviewed', 'Unreviewed purpose'),
    ]);
    const expected = truth([
      expectation,
      { ...expectation, id: 'second', finding: responsibility('second') },
    ]);
    const result = new ExtractionScorer().assess(manifest('offline'), expected, output(data));
    expect(result.metrics).toMatchObject({
      'required-recall': { numerator: 1, denominator: 2 },
      'assessed-precision': { numerator: 1, denominator: 2 },
      'duplicate-count': { value: 1 },
      'unreviewed-count': { value: 1 },
      'semantic-f1': { kind: 'unavailable' },
    });
    expect(result.diagnostics.map(({ category }) => category)).toContain('unreviewed-finding');
    const shuffled = new ExtractionScorer().assess(
      manifest('offline'),
      expected,
      output(artifact([...data.findings].reverse())),
    );
    expect(shuffled.metrics).toEqual(result.metrics);
  });

  it('distinguishes optional, forbidden, and explicit unresolved behavior', () => {
    const limitation: SemanticFinding = {
      id: 'limit',
      kind: 'limitation',
      reason: 'Unresolved test claim.',
      evidence: [evidence],
    };
    const interpretation: SemanticFinding = {
      id: 'claim',
      kind: 'interpretation',
      subject: { kind: 'source', anchor },
      basis: 'inferred',
      description: 'A definitive test claim.',
      evidence: [evidence],
    };
    const prohibited: SemanticFinding = {
      id: 'prohibited',
      kind: 'system-purpose',
      name: 'Prohibited',
      purpose: 'Prohibited',
      basis: 'inferred',
      evidence: [evidence],
    };
    const expected = truth(
      [
        expectation,
        {
          id: 'extra',
          category: 'optional',
          finding: { ...prohibited, id: 'extra', name: 'Optional', purpose: 'Optional' },
        },
        { id: 'prohibited', category: 'forbidden', finding: prohibited },
        {
          id: 'uncertain',
          category: 'unresolved',
          finding: interpretation,
          behavior: 'limitation',
          limitation,
        },
      ],
      'exhaustive',
    );
    const valid = new ExtractionScorer().assess(
      manifest('offline'),
      expected,
      output(artifact([responsibility('actual'), limitation])),
    );
    expect(valid.metrics['semantic-f1']?.kind).toBe('unavailable');
    const onlyRequired = new ExtractionScorer().assess(
      manifest('offline'),
      truth([expectation], 'exhaustive'),
      output(artifact([responsibility('actual')])),
    );
    expect(Metrics.number(onlyRequired.metrics['semantic-f1'])).toBe(1);
    expect(valid.assertions.find(({ id }) => id === 'unresolved-findings')?.status).toBe('passed');
    const invalid = new ExtractionScorer().assess(
      manifest('offline'),
      expected,
      output(artifact([interpretation, prohibited])),
    );
    expect(invalid.metrics['forbidden-count']).toEqual({ kind: 'value', value: 1 });
    expect(invalid.assertions.find(({ id }) => id === 'unresolved-findings')?.status).toBe(
      'failed',
    );
    const missing = new ExtractionScorer().assess(
      manifest('offline'),
      expected,
      output(artifact([])),
    );
    expect(missing.assertions.find(({ id }) => id === 'unresolved-findings')?.status).toBe(
      'failed',
    );
  });

  it('keeps reference validity, reviewed support, ontology applicability and admission distinct', () => {
    const invalid = {
      ...responsibility('actual'),
      evidence: [
        evidence,
        { ...evidence, range: { kind: 'lines' as const, startLine: 7, endLine: 7 } },
      ],
    };
    const expected = truth([{ ...expectation, reviewedEvidence: [evidence] }]);
    const result = new ExtractionScorer().assess(
      manifest('offline'),
      expected,
      output(artifact([invalid])),
    );
    expect(result.assertions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'contract', status: 'passed' }),
        expect.objectContaining({ id: 'required-findings', status: 'passed' }),
        expect.objectContaining({ id: 'evidence-references', status: 'failed' }),
        expect.objectContaining({ id: 'evidence-support', status: 'passed' }),
        expect.objectContaining({ id: 'ontology-selection', status: 'passed' }),
        expect.objectContaining({ id: 'admission', status: 'unassessed' }),
      ]),
    );
    expect(result.metrics['reference-validity']).toMatchObject({ numerator: 3, denominator: 4 });
  });

  it('identifies run binding and malformed JSON as contract violations', () => {
    const good = output(artifact([account]));
    const invalid = new ExtractionScorer().assess(manifest('offline'), truth([expectation]), {
      ...good,
      discovery: {
        kind: 'retrieved',
        identity: { ...envelope, runId: 'other' },
        text: '{',
        sha256: 'a'.repeat(64),
        redacted: false,
      },
    });
    expect(invalid.assertions[0]?.diagnostic?.category).toBe('contract-violation');
    expect(invalid.metrics['required-recall']?.kind).toBe('unavailable');
  });

  it('does not equate omission with a perfect or conclusive assessment', () => {
    const result = new ExtractionScorer().assess(
      manifest('offline'),
      truth([]),
      output(artifact([])),
    );
    expect(result.metrics['assessed-precision']?.kind).toBe('unavailable');
    expect(result.metrics['required-recall']?.kind).toBe('unavailable');
    expect(result.assertions.find(({ id }) => id === 'evidence-support')?.status).toBe(
      'unassessed',
    );
  });

  it('resolves workflow step and finding aliases independently of record order', () => {
    const workflow = (prefix: string, reverse: boolean): SemanticFinding => ({
      id: `${prefix}Flow`,
      kind: 'workflow',
      name: 'Flow',
      objective: 'Exercise ordering.',
      basis: 'inferred',
      scope: { kind: 'finding', id: `${prefix}Owner` },
      evidence: [evidence],
      entries: [`${prefix}A`],
      steps: (reverse ? ['B', 'A'] : ['A', 'B']).map((id) => ({
        id: prefix + id,
        name: id,
        participant: { kind: 'finding' as const, id: `${prefix}Owner` },
        occurrence: {
          ...evidence,
          range: { kind: 'lines', startLine: id === 'A' ? 1 : 2, endLine: id === 'A' ? 1 : 2 },
        },
      })),
      transitions: [
        {
          from: `${prefix}A`,
          to: `${prefix}B`,
          progression: { kind: 'local', witness: anchor },
          basis: 'inferred',
          evidence: [evidence],
        },
      ],
    });
    const expected = truth([
      { id: 'owner', category: 'optional', finding: responsibility('expectedOwner') },
      { id: 'flow', category: 'required', finding: workflow('expected', false) },
    ]);
    const matches = new SemanticMatcher(
      [workflow('observed', true), responsibility('observedOwner')],
      expected.expectations,
    );
    expect(expected.expectations.map((entry) => matches.matches(entry).length)).toEqual([1, 1]);
    expect(() =>
      truth([{ id: 'flow', category: 'required', finding: workflow('expected', false) }]),
    ).toThrow('aliases');
  });
});
