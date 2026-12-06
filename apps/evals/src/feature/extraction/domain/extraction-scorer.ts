import {
  SemanticFindingsContract,
  type SemanticFinding,
  type SemanticFindingsArtifact,
} from '@narys/worker/findings';
import type { Assessment } from '../../evaluation/application/contracts';
import {
  Failure,
  Metrics,
  Verdict,
  type AssertionResult,
  type CaseManifest,
  type Diagnostic,
  type Metric,
} from '../../evaluation/domain/model';
import type { ExtractionOutput } from './extraction-output';
import { ReferenceEvidence } from './extraction-evidence';
import type { GroundTruth } from './ground-truth';
import { SemanticMatcher } from './semantic-matcher';

export const ExtractionAssertion = {
  Contract: 'contract',
  Required: 'required-findings',
  Forbidden: 'forbidden-findings',
  Correctness: 'semantic-correctness',
  Unresolved: 'unresolved-findings',
  References: 'evidence-references',
  Anchors: 'source-anchors',
  Support: 'evidence-support',
  Ontology: 'ontology-selection',
  Admission: 'admission',
  Admitted: 'admitted-findings',
} as const;
type AssertionId = (typeof ExtractionAssertion)[keyof typeof ExtractionAssertion];

export const extractionMetrics = new Set([
  'contract-validity',
  'required-recall',
  'assessed-precision',
  'semantic-f1',
  'forbidden-count',
  'unreviewed-count',
  'duplicate-count',
  'reference-validity',
  'admitted-recall',
]);
const semanticMetrics = [...extractionMetrics].filter((metric) => metric !== 'contract-validity');

interface Check {
  readonly expected: string;
  readonly observed?: string;
  readonly diagnostic?: Diagnostic;
  readonly metric?: string;
}

/** Scores only reviewed semantics and reports reference validity and canonical admission independently. */
export class ExtractionScorer {
  assess(manifest: CaseManifest, truth: GroundTruth, output: ExtractionOutput): Assessment {
    const metrics: Record<string, Metric> = {};
    const checks: Partial<Record<AssertionId, Check>> = {};
    const diagnostics: Diagnostic[] = [];
    const contract = this.contract(output);
    metrics['contract-validity'] = { kind: 'value', value: contract.kind === 'valid' ? 1 : 0 };
    checks[ExtractionAssertion.Contract] =
      contract.kind === 'valid'
        ? {
            expected: 'Production envelope, run identity and unique finding aliases',
            observed: 'Validated',
          }
        : this.failure(
            'Production envelope, run identity and unique finding aliases',
            contract.reason,
            Failure.Contract,
            'contract-validity',
          );

    if (contract.kind === 'valid') {
      this.scoreFindings(truth, contract.artifact, output, checks, metrics, diagnostics);
      this.scoreEvidence(output, checks, metrics);
      this.scoreOntology(truth, contract.artifact, checks);
    } else {
      for (const metric of semanticMetrics)
        metrics[metric] = { kind: 'unavailable', reason: contract.reason };
    }

    if (output.admission.kind !== 'not-run') {
      checks[ExtractionAssertion.Admission] =
        output.admission.kind === 'admitted'
          ? { expected: 'Canonical snapshot passes production admission', observed: 'Admitted' }
          : this.failure(
              'Canonical snapshot passes production admission',
              output.admission.reason,
              Failure.Admission,
            );
      for (const disposition of output.admission.dispositions) {
        if (disposition.status === 'withheld')
          diagnostics.push({
            category: Failure.Admission,
            reason: disposition.reason,
            reference: disposition.id,
          });
      }
    }
    if (output.cleanup === 'unconfirmed')
      diagnostics.push({
        category: Failure.Provider,
        reason: 'Managed session deletion could not be confirmed.',
        ...(output.remote === undefined ? {} : { reference: output.remote.sessionId }),
      });

    const assertions = manifest.assertions.map((id) => {
      const known = Object.values(ExtractionAssertion).find((candidate) => candidate === id);
      return this.result(manifest, id, known === undefined ? undefined : checks[known]);
    });
    return { assertions, metrics, diagnostics };
  }

  private contract(
    output: ExtractionOutput,
  ): { kind: 'valid'; artifact: SemanticFindingsArtifact } | { kind: 'invalid'; reason: string } {
    if (output.discovery.kind !== 'retrieved')
      return { kind: 'invalid', reason: 'The provider did not return a findings artifact.' };
    if (output.discovery.contractIssue !== undefined)
      return { kind: 'invalid', reason: output.discovery.contractIssue };
    if (output.discovery.text === null)
      return { kind: 'invalid', reason: 'Findings are unavailable as UTF-8.' };
    try {
      const artifact = SemanticFindingsContract.decode(
        Buffer.from(output.discovery.text),
        output.discovery.identity,
      );
      if (new Set(artifact.findings.map(({ id }) => id)).size !== artifact.findings.length)
        return { kind: 'invalid', reason: 'Duplicate finding aliases.' };
      return { kind: 'valid', artifact };
    } catch {
      return { kind: 'invalid', reason: 'Findings do not pass the production contract.' };
    }
  }

  private scoreFindings(
    truth: GroundTruth,
    artifact: SemanticFindingsArtifact,
    output: ExtractionOutput,
    checks: Partial<Record<AssertionId, Check>>,
    metrics: Record<string, Metric>,
    diagnostics: Diagnostic[],
  ): void {
    const actual = artifact.findings.filter((finding) => this.inScope(finding, truth));
    const matcher = new SemanticMatcher(actual, truth.expectations, truth.reviewedEquivalents);
    const required = truth.expectations.filter(({ category }) => category === 'required');
    const optional = truth.expectations.filter(({ category }) => category === 'optional');
    const forbidden = new Set<string>();
    for (const entry of truth.expectations.filter(({ category }) => category === 'forbidden')) {
      for (const finding of matcher.matches(entry)) {
        forbidden.add(finding.id);
        diagnostics.push({
          category: Failure.Forbidden,
          reason: `Prohibited claim matched ${entry.id}.`,
          reference: finding.id,
        });
      }
    }
    const forbiddenCount = forbidden.size;
    const resolved = new Set<string>();
    const unresolvedFailures: string[] = [];
    for (const entry of truth.expectations) {
      if (entry.category !== 'unresolved') continue;
      const claims = matcher.matches(entry);
      const limitations =
        entry.limitation === undefined ? [] : matcher.matches(entry, entry.limitation);
      if (claims.length > 0) {
        unresolvedFailures.push(`${entry.id}: claim present`);
        for (const finding of claims) {
          forbidden.add(finding.id);
          diagnostics.push({
            category: Failure.Incorrect,
            reason: `Claim should remain unresolved (${entry.id}).`,
            reference: finding.id,
          });
        }
      } else if (entry.behavior === 'limitation' && limitations.length === 0) {
        unresolvedFailures.push(`${entry.id}: limitation absent`);
      } else {
        for (const limitation of limitations) resolved.add(limitation.id);
      }
    }
    const matches = matcher.allocate(required, optional, forbidden);
    const credited = new Set([...matches.map(({ finding }) => finding.id), ...resolved]);
    const matchedRequired = matches.filter(
      ({ expectation }) => expectation.category === 'required',
    );
    const absent = required.filter(
      ({ id }) => !matchedRequired.some(({ expectation }) => expectation.id === id),
    );
    for (const entry of absent)
      diagnostics.push({
        category: Failure.Missing,
        reason: `Required ${entry.finding.kind} is absent.`,
        reference: entry.id,
      });

    const duplicates = new Set(matcher.duplicates(credited).map(({ id }) => id));
    const unmatched = actual.filter(
      ({ id }) => !credited.has(id) && !forbidden.has(id) && !duplicates.has(id),
    );
    const exhaustive = truth.completeness === 'exhaustive';
    const unreviewed = exhaustive ? [] : unmatched;
    const incorrect = actual.filter(
      ({ id }) => forbidden.has(id) || duplicates.has(id) || (exhaustive && !credited.has(id)),
    );
    for (const finding of unreviewed)
      diagnostics.push({
        category: Failure.Unreviewed,
        reason: 'Partial annotations do not assess this claim.',
        reference: finding.id,
      });
    for (const finding of incorrect.filter(({ id }) => !forbidden.has(id)))
      diagnostics.push({
        category: Failure.Incorrect,
        reason: duplicates.has(finding.id)
          ? 'Duplicate observed claim.'
          : 'Claim is outside the exhaustively reviewed expectation set.',
        reference: finding.id,
      });
    metrics['required-recall'] = Metrics.ratio(matchedRequired.length, required.length);
    metrics['assessed-precision'] = Metrics.ratio(credited.size, credited.size + incorrect.length);
    metrics['forbidden-count'] = { kind: 'value', value: forbiddenCount };
    metrics['unreviewed-count'] = { kind: 'value', value: unreviewed.length };
    metrics['duplicate-count'] = { kind: 'value', value: duplicates.size };
    const precision = Metrics.number(metrics['assessed-precision']);
    const recall = Metrics.number(metrics['required-recall']);
    metrics['semantic-f1'] =
      exhaustive &&
      credited.size === matchedRequired.length &&
      precision !== undefined &&
      recall !== undefined
        ? {
            kind: 'value',
            value: precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall),
          }
        : {
            kind: 'unavailable',
            reason:
              'F1 requires exhaustive annotations and compatible, defined recall and precision.',
          };
    checks[ExtractionAssertion.Required] =
      required.length === 0
        ? { expected: 'Required finding annotations', metric: 'required-recall' }
        : this.ids(
            'All required findings match',
            absent.map(({ id }) => id),
            Failure.Missing,
            'required-recall',
          );
    checks[ExtractionAssertion.Forbidden] = truth.expectations.some(
      ({ category }) => category === 'forbidden',
    )
      ? this.ids(
          'No prohibited findings',
          [
            ...new Set(
              diagnostics
                .filter(({ category }) => category === Failure.Forbidden)
                .flatMap(({ reference }) => reference ?? []),
            ),
          ],
          Failure.Forbidden,
          'forbidden-count',
        )
      : { expected: 'Forbidden finding annotations', metric: 'forbidden-count' };
    checks[ExtractionAssertion.Correctness] =
      credited.size + incorrect.length === 0
        ? { expected: 'At least one assessed semantic finding', metric: 'assessed-precision' }
        : this.ids(
            'All assessed findings are correct',
            incorrect.map(({ id }) => id),
            Failure.Incorrect,
            'assessed-precision',
          );
    checks[ExtractionAssertion.Unresolved] = truth.expectations.some(
      ({ category }) => category === 'unresolved',
    )
      ? this.ids(
          'Each unresolved expectation follows its annotation',
          unresolvedFailures,
          Failure.Incorrect,
        )
      : { expected: 'Explicit unresolved annotations' };

    const reviewed = truth.expectations.filter(
      (entry) =>
        (entry.category === 'required' || entry.category === 'optional') &&
        entry.reviewedEvidence.length > 0,
    );
    const present = reviewed.filter(
      (entry) =>
        entry.category === 'required' ||
        matches.some(({ expectation }) => expectation.id === entry.id),
    );
    if (present.length > 0) {
      const unsupported = present.filter((entry) => {
        const finding = matches.find(({ expectation }) => expectation.id === entry.id)?.finding;
        return (
          finding === undefined ||
          !matcher.matchingCitationSets(finding, entry).some((set) =>
            set.every((expected) => {
              const citation = ReferenceEvidence.citation(expected);
              const references = output.references.filter(
                (reference) =>
                  reference.owner === finding.id &&
                  reference.citation === citation &&
                  reference.resolution === 'not-applicable',
              );
              return (
                references.length > 0 && references.every(({ validity }) => validity === 'verified')
              );
            }),
          )
        );
      });
      checks[ExtractionAssertion.Support] = this.ids(
        'Matched findings have valid, explicitly reviewed citations',
        unsupported.map(({ id }) => id),
        Failure.Evidence,
      );
    }

    const admitted =
      output.admission.kind === 'admitted'
        ? new Set(
            output.admission.dispositions
              .filter(({ status }) => status === 'bound')
              .map(({ id }) => id),
          )
        : undefined;
    metrics['admitted-recall'] =
      admitted === undefined
        ? { kind: 'unavailable', reason: 'A canonical snapshot is unavailable.' }
        : Metrics.ratio(
            matchedRequired.filter(({ finding }) => admitted.has(finding.id)).length,
            required.length,
          );
    if (admitted !== undefined && required.length > 0) {
      const unmatched = [
        ...absent.map(({ id }) => id),
        ...matchedRequired
          .filter(({ finding }) => !admitted.has(finding.id))
          .map(({ expectation }) => expectation.id),
      ];
      checks[ExtractionAssertion.Admitted] = this.ids(
        'All required findings match and contribute to canonical admission',
        unmatched,
        Failure.Admission,
        'admitted-recall',
      );
    }
  }

  private scoreEvidence(
    output: ExtractionOutput,
    checks: Partial<Record<AssertionId, Check>>,
    metrics: Record<string, Metric>,
  ): void {
    const invalid = output.references.filter(({ validity }) => validity !== 'verified');
    const unresolved = output.references.filter(({ resolution }) => resolution === 'unresolved');
    metrics['reference-validity'] = Metrics.ratio(
      output.references.length - invalid.length,
      output.references.length,
    );
    if (output.references.length > 0)
      checks[ExtractionAssertion.References] = this.ids(
        'Citations resolve in the pinned source bytes',
        invalid.map(({ owner, path, reason }) => `${owner} ${path} (${reason ?? 'unavailable'})`),
        Failure.Evidence,
        'reference-validity',
      );
    if (
      output.references.some(
        ({ resolution }) => resolution === 'resolved' || resolution === 'unresolved',
      )
    )
      checks[ExtractionAssertion.Anchors] = this.ids(
        'Typed source anchors resolve to structural records',
        unresolved.map(({ owner, path }) => `${owner} ${path}`),
        Failure.Evidence,
      );
  }

  private scoreOntology(
    truth: GroundTruth,
    artifact: SemanticFindingsArtifact,
    checks: Partial<Record<AssertionId, Check>>,
  ): void {
    if (
      truth.ontology === undefined ||
      truth.ontology.required.length + truth.ontology.forbidden.length === 0
    )
      return;
    const encountered = new Set<string>();
    const repeated = new Set<string>();
    for (const { module } of artifact.ontologySelection) {
      if (encountered.has(module)) repeated.add(module);
      encountered.add(module);
    }
    const selected = new Set<string>(
      artifact.ontologySelection
        .filter(({ applicability }) => applicability === 'applicable')
        .map(({ module }) => module),
    );
    const issues = [
      ...[...repeated].sort().map((name) => `Ambiguous applicability for ${name}`),
      ...truth.ontology.required
        .filter((name) => !selected.has(name))
        .map((name) => `Missing ${name}`),
      ...truth.ontology.forbidden
        .filter((name) => selected.has(name))
        .map((name) => `Unexpected ${name}`),
    ];
    checks[ExtractionAssertion.Ontology] = this.ids(
      'Managed applicability meets required and forbidden ontology selections',
      issues,
      Failure.Incorrect,
    );
  }

  private inScope(finding: SemanticFinding, truth: GroundTruth): boolean {
    const citations = finding.evidence ?? [];
    return (
      truth.scope.paths.includes('.') ||
      citations.some(({ path }) =>
        truth.scope.paths.some((scope) => path === scope || path.startsWith(`${scope}/`)),
      )
    );
  }

  private result(manifest: CaseManifest, id: string, check: Check | undefined): AssertionResult {
    const capability = manifest.capabilities.includes(id)
      ? id
      : (manifest.capabilities[0] ?? 'extraction');
    const status =
      check?.diagnostic !== undefined
        ? Verdict.Failed
        : check?.observed === undefined
          ? Verdict.Unassessed
          : Verdict.Passed;
    return {
      id,
      capability,
      status,
      critical: manifest.critical.includes(id),
      expected: check?.expected ?? id,
      observed: check?.observed ?? 'No applicable conclusive assessment.',
      ...(check?.metric === undefined ? {} : { metric: check.metric }),
      ...(check?.diagnostic === undefined ? {} : { diagnostic: check.diagnostic }),
    };
  }

  private ids(
    expected: string,
    failures: readonly string[],
    category: Diagnostic['category'],
    metric?: string,
  ): Check {
    if (failures.length > 0) return this.failure(expected, failures.join(', '), category, metric);
    return { expected, observed: 'Satisfied', ...(metric === undefined ? {} : { metric }) };
  }

  private failure(
    expected: string,
    observed: string,
    category: Diagnostic['category'],
    metric?: string,
  ): Check {
    return {
      expected,
      observed,
      diagnostic: { category, reason: observed },
      ...(metric === undefined ? {} : { metric }),
    };
  }
}
