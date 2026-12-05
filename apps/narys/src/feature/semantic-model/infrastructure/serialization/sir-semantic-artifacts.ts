import type { FactProposal, FactProposalBatch, FactTaskGrant } from '../../domain/fact-proposals';
import mapping from '../../domain/generated/admission-mapping.json';
import type { OntologyModule, ResolvedOntologySelection } from '../../domain/ontology-selection';
import {
  type SirAdvisoryCoverage,
  SirAdvisoryCoverageSchema,
} from './sir-advisory-coverage-schema';
import { SirFactProposalSchema } from './sir-fact-proposal-schema';
import { SirOntologySelectionSchema } from './sir-ontology-selection-schema';

/** Transport-verified semantic proposals and advisory information for one extraction run. */
export interface DecodedSirSemanticArtifacts {
  readonly ontology: ResolvedOntologySelection;
  readonly coverage: SirAdvisoryCoverage;
  readonly batches: readonly FactProposalBatch[];
}

/** Validates the output collection against the exact task grants used for one session. */
export class SirSemanticArtifacts {
  private readonly selection = new SirOntologySelectionSchema();
  private readonly coverage = new SirAdvisoryCoverageSchema();
  private readonly proposals = new SirFactProposalSchema();
  private readonly utf8 = new TextDecoder('utf-8', { fatal: true });
  private readonly associationModules = new Map(
    mapping.associations.map(({ kind, module }) => [kind, module]),
  );
  private readonly predicateModules = new Map<string, string>([
    ...mapping.fields.map(({ predicate }) => [predicate, 'software'] as const),
    ...mapping.extensions.map(({ predicate, module }) => [predicate, module] as const),
  ]);

  decode(
    artifacts: ReadonlyMap<string, Uint8Array>,
    tasks: readonly FactTaskGrant[],
    modules: readonly OntologyModule[],
  ): DecodedSirSemanticArtifacts {
    const selection = this.read(artifacts, 'ontology-selection.json');
    const coverage = this.read(artifacts, 'coverage-report.json');
    const evidence = new Map(tasks.map((task) => [task.taskId, new Set(task.evidence)]));
    if (evidence.size !== tasks.length) throw new TypeError('Duplicate semantic task grant');
    const allowed = new Set([
      'ontology-selection.json',
      'coverage-report.json',
      ...tasks.map(({ taskId }) => `fact-proposals/${taskId}.json`),
    ]);
    if ([...artifacts.keys()].some((path) => !allowed.has(path)))
      throw new TypeError('Unrecognized semantic extraction artifact');
    const ontology = this.selection.decode(selection, { investigation: modules, evidence });
    const batches = tasks.flatMap((task) => {
      const path = `fact-proposals/${task.taskId}.json`;
      return artifacts.has(path) ? [this.proposals.decode(task, this.read(artifacts, path))] : [];
    });
    const applicable: ReadonlySet<string> = new Set(ontology.applicable);
    for (const { proposals } of batches) {
      for (const proposal of proposals) {
        const owner = this.owningModule(proposal);
        if (owner === undefined || !applicable.has(owner))
          throw new TypeError('Semantic proposal requires an applicable ontology module');
      }
    }
    return {
      ontology,
      batches,
      coverage: this.coverage.decode(
        coverage,
        tasks.map(({ taskId }) => taskId),
        batches.map(({ taskId }) => taskId),
      ),
    };
  }

  private owningModule(proposal: FactProposal): string | undefined {
    switch (proposal.kind) {
      case 'proposeRecord':
        return mapping.classes[proposal.recordKind]?.module;
      case 'attachFacet':
        return mapping.classes[proposal.facetKind]?.module;
      case 'assertAssociation':
        return this.associationModules.get(proposal.associationKind);
      case 'assertLiteral':
      case 'assertReference':
      case 'assertVocabulary':
        return this.predicateModules.get(proposal.predicateIri);
      case 'withhold':
        return 'software';
    }
  }

  private read(artifacts: ReadonlyMap<string, Uint8Array>, path: string): unknown {
    const bytes = artifacts.get(path);
    if (bytes === undefined) throw new TypeError(`Managed session omitted ${path}`);
    return JSON.parse(this.utf8.decode(bytes)) as unknown;
  }
}
