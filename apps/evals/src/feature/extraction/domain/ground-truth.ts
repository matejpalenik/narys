import { z } from 'zod';
import {
  SEMANTIC_FINDINGS_VERSION,
  OntologySelection,
  SemanticFindingBatch,
  SemanticFindingsContract,
  findingEvidenceSchema,
  type SemanticFinding,
} from '@narys/worker/findings';
import { PinnedEvidence } from '@narys/workspace/semantic-model/domain/source-evidence';
import { identifier } from '../../evaluation/domain/model';

const moduleName = z
  .string()
  .refine(
    (value) => new Set<string>(OntologySelection.registeredModules()).has(value),
    'Unknown ontology module',
  );
const expected = {
  id: identifier,
  finding: SemanticFindingsContract.findings.element,
  matchText: z.boolean().default(true),
  reviewedEvidence: z.array(findingEvidenceSchema).default([]),
};
const expectation = z.discriminatedUnion('category', [
  z.strictObject({ ...expected, category: z.literal('required') }),
  z.strictObject({ ...expected, category: z.literal('forbidden') }),
  z.strictObject({ ...expected, category: z.literal('optional') }),
  z.strictObject({
    ...expected,
    category: z.literal('unresolved'),
    behavior: z.enum(['omit', 'limitation', 'either']),
    limitation: SemanticFindingsContract.findings.element.optional(),
  }),
]);

export const groundTruth = z.strictObject({
  version: z.literal(1),
  completeness: z.enum(['partial', 'exhaustive']),
  scope: z.strictObject({ paths: z.array(z.string()).min(1) }),
  expectations: z.array(expectation),
  ontology: z
    .strictObject({
      required: z.array(moduleName),
      forbidden: z.array(moduleName),
    })
    .optional(),
});

export type GroundTruth = z.output<typeof groundTruth>;
export type Expectation = GroundTruth['expectations'][number];

/** Validates evaluator annotations against production finding and vocabulary contracts. */
export class GroundTruthContract {
  static parse(value: unknown): GroundTruth {
    const truth = groundTruth.parse(value);
    this.unique(truth.scope.paths, 'annotation path');
    for (const path of truth.scope.paths) if (path !== '.') PinnedEvidence.assertPath(path);
    this.unique(
      truth.expectations.map(({ id }) => id),
      'expectation id',
    );
    this.unique(
      [...(truth.ontology?.required ?? []), ...(truth.ontology?.forbidden ?? [])],
      'ontology expectation',
    );
    const findings = truth.expectations.flatMap((entry) => {
      if (entry.category !== 'unresolved') return [entry.finding];
      if (
        entry.finding.kind === 'limitation' ||
        (entry.behavior !== 'omit' && entry.limitation?.kind !== 'limitation') ||
        (entry.behavior === 'omit' && entry.limitation !== undefined)
      )
        throw new Error(`Invalid unresolved expectation ${entry.id}.`);
      return entry.limitation === undefined ? [entry.finding] : [entry.finding, entry.limitation];
    });
    this.unique(
      findings.map(({ id }) => id),
      'expected finding alias',
    );
    const batch = new SemanticFindingBatch({
      findings,
      runId: 'evaluation-annotation',
      version: SEMANTIC_FINDINGS_VERSION,
      federationSha256: '0'.repeat(64),
      ontologySelection: [],
    });
    const aliases = new Set(findings.map(({ id }) => id));
    if (
      batch.bindingOrder().cyclic.length > 0 ||
      findings.some((finding) => batch.dependsOn(finding).some((id) => !aliases.has(id)))
    )
      throw new Error('Expected finding aliases must resolve without cycles.');
    for (const finding of findings) this.workflowAliases(finding, aliases);
    return truth;
  }

  private static workflowAliases(finding: SemanticFinding, aliases: ReadonlySet<string>): void {
    if (finding.kind !== 'workflow') return;
    const steps = new Set(finding.steps.map(({ id }) => id));
    if (
      steps.size !== finding.steps.length ||
      finding.entries.some((id) => !steps.has(id)) ||
      finding.transitions.some(
        ({ from, to, progression }) =>
          !steps.has(from) ||
          !steps.has(to) ||
          (progression.witness.kind === 'finding' && !aliases.has(progression.witness.id)),
      )
    )
      throw new Error(`Invalid workflow aliases in expected finding ${finding.id}.`);
  }

  private static unique(items: readonly string[], label: string): void {
    if (new Set(items).size !== items.length) throw new Error(`Duplicate ${label}.`);
  }
}
