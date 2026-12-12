import { z } from 'zod';
import { RecordKinds } from '@narys/semantic-model/vocabulary';
import expectations from './evaluation-expectations.json';

const sourceRange = z.object({
  path: z.string(),
  from: z.number().int().positive(),
  to: z.number().int().positive(),
});
const source = sourceRange.partial({ from: true, to: true });
const callable = z.object({ name: z.string().nullable(), source: z.array(source) });
const occurrence = z.object({
  id: z.string(),
  kind: z.string(),
  written: z.string().nullable(),
  source: z.array(sourceRange),
});
const proposedOccurrence = sourceRange.extend({
  kind: z.string(),
  qualifiedSymbol: z.string().optional(),
  columns: z
    .object({ from: z.number().int().positive(), to: z.number().int().positive() })
    .optional(),
});
const proposalEvidence = z.object({
  behaviorGroups: z.array(
    z.object({
      region: sourceRange,
      members: z.array(proposedOccurrence),
      evidence: z.array(sourceRange),
    }),
  ),
  interpretations: z.array(
    z.object({ subject: proposedOccurrence.nullable(), evidence: z.array(sourceRange) }),
  ),
});
const envelope = z.object({
  dataset: z.enum(['bank-account', 'nextjs', 'narys', 'tinybench']),
  revision: z.string(),
  snapshotId: z.string().regex(/^urn:narys:sir:snapshot:[a-f0-9]{64}$/),
  mode: z.enum(['recorded', 'live']),
  admission: z.literal('sealed'),
  published: z.boolean(),
  runtimeWorkItems: z.number(),
  proposals: proposalEvidence.optional(),
  outcome: z
    .object({
      evidence: z
        .object({
          findings: z
            .object({
              digest: z.string().regex(/^[a-f0-9]{64}$/),
              count: z.number(),
              bound: z.number(),
              withheld: z.number(),
            })
            .optional(),
        })
        .optional(),
    })
    .optional(),
  evidence: z.object({
    architecture: z.array(
      z.object({
        id: z.string(),
        kind: z.string(),
        label: z.string().nullable(),
        description: z.string().nullable(),
        members: z.array(z.object({ source: z.array(source) })),
      }),
    ),
    capabilities: z.array(
      z.object({
        id: z.string(),
        label: z.string().nullable(),
        implementations: z.array(callable),
      }),
    ),
    exposures: z.array(
      z.object({
        operation: z.string(),
        owner: z.string(),
        callables: z.array(callable).default([]),
      }),
    ),
    workflows: z.array(
      z.object({ id: z.string(), objective: z.string(), entries: z.array(z.string()) }),
    ),
    steps: z.array(
      z.object({
        id: z.string(),
        workflow: z.string(),
        source: z.array(source),
        callable: z.array(callable),
      }),
    ),
    transitions: z.array(
      z.object({
        workflow: z.string(),
        from: z.string(),
        to: z.string(),
        mechanism: z.string(),
        witness: z.string().nullable(),
        evidence: z.array(source),
        conditions: z.array(source),
        handoff: z
          .object({
            keys: z.array(z.string()),
            admittedAt: z.array(sourceRange).default([]),
            claimedAt: z.array(source),
            dispatchedAt: z.array(source),
            correlation: z.array(source),
          })
          .optional(),
      }),
    ),
    invocations: z.array(z.object({ written: z.string(), source: z.array(source) })),
    controlTransfers: z.record(z.string(), z.number().int().nonnegative()),
    behaviorGroups: z
      .array(
        z.object({
          id: z.string(),
          label: z.string().nullable(),
          purpose: z.string().nullable(),
          scope: z.array(callable),
          members: z.array(occurrence),
          support: z.array(sourceRange),
        }),
      )
      .default([]),
    interpretations: z
      .array(
        z.object({
          occurrence,
          description: z.string(),
          scope: z.array(callable),
          support: z.array(sourceRange),
        }),
      )
      .default([]),
  }),
});

export type RecordedEvaluationInput = z.input<typeof envelope>;

type Evidence = z.infer<typeof envelope>['evidence'];

interface CallableExpectation {
  readonly path: string;
  readonly callable: string;
  readonly occurrence?: PinnedOccurrences;
}

/** Pinned occurrence ranges that can witness a specific operation. */
interface PinnedOccurrences {
  readonly path: string;
  readonly ranges: readonly { readonly from: number; readonly to: number }[];
}

interface ComputationalExpectation extends Omit<PinnedOccurrences, 'path'> {
  readonly kind: string;
  readonly written: string;
  readonly columns?: { readonly from: number; readonly to: number };
}

interface ImplementationMeaningExpectation {
  readonly scope: CallableExpectation;
  readonly groupMembers: readonly ComputationalExpectation[];
  readonly interpretation: ComputationalExpectation;
}

/** The write and later read of the same durable state. */
interface CheckpointExpectation {
  readonly write: PinnedOccurrences;
  readonly read: PinnedOccurrences;
  readonly correlationKeys: readonly string[];
}

interface WorkflowExpectation {
  readonly entry: string;
  readonly participant: string | CallableExpectation;
  readonly handoff?: boolean;
  readonly correlationKeys?: readonly string[];
  readonly handoffClaims?: readonly string[];
  readonly through?: {
    readonly participant: CallableExpectation;
    readonly checkpoint: CheckpointExpectation;
  };
  readonly continuation?: {
    readonly participant: CallableExpectation;
    readonly handoffClaims: readonly string[];
    readonly publications?: readonly {
      readonly participant: CallableExpectation;
      readonly checkpoint: CheckpointExpectation;
    }[];
  };
}

interface Expected {
  readonly revision?: string;
  readonly capabilities: readonly (CallableExpectation & {
    readonly exposedAt?: CallableExpectation;
  })[];
  readonly responsibilityMembers?: readonly string[];
  readonly workflow?: WorkflowExpectation;
  readonly implementationMeaning?: ImplementationMeaningExpectation;
  readonly writtenCall?: string;
  readonly transfers?: readonly string[];
  readonly transferCounts?: Readonly<Record<string, number>>;
}

interface ExtractionGrade {
  readonly pass: boolean;
  readonly score: 0 | 1;
  readonly reason: string;
  readonly namedScores?: Readonly<Record<string, number>>;
}

/** Grades source-supported relationships independently of names chosen by the producer. */
class ExtractionChecks {
  private constructor() {}

  /** Grades admitted findings, source binding, publication and computational evidence separately. */
  public static verify(this: void, output: unknown): ExtractionGrade {
    let payload = output;
    if (typeof output === 'string') {
      try {
        payload = JSON.parse(output);
      } catch {
        payload = undefined;
      }
    }
    const parsed = envelope.safeParse(payload);
    if (!parsed.success)
      return { pass: false, score: 0, reason: 'Missing validated extraction evidence.' };
    const { dataset, revision, mode, published, evidence, outcome, runtimeWorkItems, proposals } =
      parsed.data;
    const expected = ExtractionChecks.#expected(dataset, revision);
    if (
      expected === undefined ||
      (expected.revision !== undefined && expected.revision !== revision)
    )
      return {
        pass: false,
        score: 0,
        reason: 'The evaluation has no independent reference for this revision.',
      };

    const namedScores: Record<string, number> = {};
    const failures: string[] = [];
    const check = (name: string, pass: boolean, reason: string) => {
      namedScores[name] = Number(pass);
      if (!pass) failures.push(reason);
    };
    const findings = outcome?.evidence?.findings;
    check(
      'discovery',
      (findings?.count ?? 0) > 0,
      'No retained semantic findings were established.',
    );
    check('binding', (findings?.bound ?? 0) > 0, 'No finding bound to admitted knowledge.');
    check(
      'admission',
      mode !== 'live' || published,
      'The live snapshot did not advance the workspace head.',
    );
    const missing = ExtractionChecks.#capabilities(evidence, expected);
    const grouped = ExtractionChecks.#responsibility(
      evidence,
      expected.responsibilityMembers ?? [],
    );
    check(
      'architecture',
      missing.length === 0 && grouped,
      [
        ...(missing.length === 0
          ? []
          : [
              'Missing evidenced capability exposure and implementation for ' +
                missing.join(', ') +
                '.',
            ]),
        ...(grouped ? [] : ['Missing the expected source-backed responsibility grouping.']),
      ].join(' '),
    );
    if (expected.workflow !== undefined) {
      const workflow = expected.workflow;
      check(
        'workflow',
        ExtractionChecks.#workflow(evidence, workflow),
        'Missing evidence-backed progression between the expected workflow participants.',
      );
      const continuation = workflow.continuation;
      if (continuation !== undefined) {
        check(
          'workflowContinuation',
          ExtractionChecks.#workflow(evidence, {
            ...workflow,
            participant: continuation.participant,
            handoffClaims: continuation.handoffClaims,
          }),
          'The expected ordered handoffs do not connect the entry to the verification callable.',
        );
        if (continuation.publications !== undefined) {
          check(
            'workflowPublication',
            continuation.publications.some(({ participant, checkpoint }) =>
              ExtractionChecks.#workflow(evidence, {
                ...workflow,
                participant,
                handoffClaims: continuation.handoffClaims,
                through: { participant: continuation.participant, checkpoint },
              }),
            ),
            'Missing a qualified checkpoint claim between verification and the publication decision.',
          );
        }
      }
    }
    if (expected.implementationMeaning !== undefined) {
      if (proposals !== undefined) {
        check(
          'discoveredBehaviorGroup',
          ExtractionChecks.#proposedBehaviorGroup(proposals, expected.implementationMeaning),
          'The retained Codex findings did not propose a group for the pinned runnable and due selection.',
        );
        check(
          'discoveredInterpretation',
          ExtractionChecks.#proposedInterpretation(proposals, expected.implementationMeaning),
          'The retained Codex findings did not propose an interpretation of the pinned due-selection call.',
        );
      }
      check(
        'behaviorGroup',
        ExtractionChecks.#behaviorGroup(evidence, expected.implementationMeaning),
        'Missing an admitted behaviour group that connects runnable work with its due-time selection.',
      );
      check(
        'interpretation',
        ExtractionChecks.#interpretation(evidence, expected.implementationMeaning),
        'Missing an admitted semantic interpretation of the due-selection invocation.',
      );
    }
    const writtenCall = expected.writtenCall;
    const hasCall =
      writtenCall === undefined ||
      evidence.invocations.some(
        ({ written, source }) => written === writtenCall && source.length > 0,
      );
    check(
      'computation',
      hasCall &&
        runtimeWorkItems === 0 &&
        (expected.transfers ?? []).every((kind) => (evidence.controlTransfers[kind] ?? 0) > 0) &&
        Object.entries(expected.transferCounts ?? {}).every(
          ([kind, count]) => evidence.controlTransfers[kind] === count,
        ),
      'The canonical computation or repository-static restrictions failed the expected checks.',
    );
    return {
      pass: failures.length === 0,
      score: failures.length === 0 ? 1 : 0,
      namedScores,
      reason:
        failures.length === 0
          ? 'The admitted evidence meets the checked expectations.'
          : failures.join(' '),
    };
  }

  static #expected(
    dataset: z.infer<typeof envelope>['dataset'],
    revision: string,
  ): Expected | undefined {
    if (dataset !== 'narys') return expectations[dataset];
    return Object.entries(expectations.narys).find(([pin]) => pin === revision)?.[1];
  }

  static #capabilities(evidence: Evidence, expected: Expected): readonly string[] {
    const owners = new Set(
      evidence.architecture.filter((component) => this.#described(component)).map(({ id }) => id),
    );
    return expected.capabilities.flatMap(({ path, callable, exposedAt }) => {
      const match = evidence.capabilities.some(
        ({ id, label, implementations }) =>
          Boolean(label?.trim()) &&
          implementations.some(
            ({ name, source }) => name === callable && this.#atPath(source, path),
          ) &&
          evidence.exposures.some(
            ({ owner, operation, callables }) =>
              operation === id &&
              (exposedAt === undefined
                ? owners.has(owner)
                : callables.some(
                    ({ name, source }) =>
                      name === exposedAt.callable && this.#atPath(source, exposedAt.path),
                  )),
          ),
      );
      return match ? [] : [callable];
    });
  }

  static #responsibility(evidence: Evidence, members: readonly string[]): boolean {
    return (
      members.length === 0 ||
      evidence.architecture.some(
        (candidate) =>
          candidate.kind === RecordKinds.Component &&
          this.#described(candidate) &&
          members.every((path) =>
            candidate.members.some(({ source }) => this.#atPath(source, path)),
          ),
      )
    );
  }

  static #described({ label, description }: Evidence['architecture'][number]): boolean {
    return Boolean(label?.trim()) && Boolean(description?.trim());
  }

  static #workflow(evidence: Evidence, expected: WorkflowExpectation): boolean {
    const links = new Map<string, Evidence['transitions']>();
    for (const transition of evidence.transitions) {
      if (transition.witness === null || transition.evidence.length === 0) continue;
      const outgoing = links.get(transition.from) ?? [];
      outgoing.push(transition);
      links.set(transition.from, outgoing);
    }
    const steps = new Map(evidence.steps.map((step) => [step.id, step]));
    const { participant, through } = expected;
    const claims = expected.handoffClaims ?? [];
    for (const workflow of evidence.workflows) {
      if (!workflow.objective.trim()) continue;
      const visits = workflow.entries
        .filter(
          (entry) =>
            steps.get(entry)?.workflow === workflow.id &&
            this.#matchesParticipant(steps.get(entry), expected.entry),
        )
        .map((id) => ({
          id,
          handoff: false,
          connected: false,
          matchedClaims: 0,
          reachedThrough: through === undefined,
          resumed: through === undefined,
        }));
      const seen = new Set();
      for (const state of visits) {
        const key = JSON.stringify([
          state.id,
          state.handoff,
          state.connected,
          state.matchedClaims,
          state.reachedThrough,
          state.resumed,
        ]);
        if (seen.has(key)) continue;
        seen.add(key);
        if (
          state.connected &&
          (!expected.handoff || state.handoff) &&
          state.matchedClaims === claims.length &&
          state.resumed &&
          this.#matchesParticipant(steps.get(state.id), participant)
        )
          return true;
        for (const link of links.get(state.id) ?? []) {
          if (link.workflow !== workflow.id || steps.get(link.to)?.workflow !== workflow.id)
            continue;
          const handoff = link.handoff;
          const qualified =
            link.mechanism === 'handoff' &&
            link.witness === RecordKinds.BackgroundWorkAndEvents.StaticWorkHandoff &&
            handoff !== undefined &&
            link.conditions.length > 0 &&
            handoff.claimedAt.length > 0 &&
            handoff.dispatchedAt.length > 0 &&
            handoff.correlation.length >= 2;
          const correlated =
            qualified &&
            (expected.correlationKeys ?? []).every((key) => handoff.keys.includes(key));
          const nextClaim = claims[state.matchedClaims];
          const matches =
            correlated && nextClaim !== undefined && this.#atPath(handoff.claimedAt, nextClaim);
          const matchedClaims = state.matchedClaims + Number(matches);
          visits.push({
            id: link.to,
            handoff: state.handoff || correlated,
            connected: true,
            matchedClaims,
            reachedThrough:
              state.reachedThrough ||
              (through !== undefined &&
                matchedClaims === claims.length &&
                this.#matchesParticipant(steps.get(link.to), through.participant)),
            resumed:
              state.resumed ||
              (through !== undefined &&
                state.reachedThrough &&
                qualified &&
                this.#resumes(handoff, through.checkpoint)),
          });
        }
      }
    }
    return false;
  }

  static #resumes(
    handoff: NonNullable<Evidence['transitions'][number]['handoff']>,
    checkpoint: CheckpointExpectation,
  ): boolean {
    return (
      checkpoint.correlationKeys.every((key) => handoff.keys.includes(key)) &&
      this.#atOccurrence(handoff.admittedAt, checkpoint.write) &&
      this.#atOccurrence(handoff.claimedAt, checkpoint.read)
    );
  }

  static #atOccurrence(
    evidence: readonly z.infer<typeof source>[],
    expected: PinnedOccurrences,
  ): boolean {
    return evidence.some(
      ({ path, from, to }) =>
        path === expected.path &&
        from !== undefined &&
        to !== undefined &&
        from <= to &&
        expected.ranges.some((range) => range.from <= from && to <= range.to),
    );
  }

  static #matchesParticipant(
    step: Evidence['steps'][number] | undefined,
    expected: string | CallableExpectation,
  ): boolean {
    if (step === undefined) return false;
    return typeof expected === 'string'
      ? this.#atPath(step.source, expected) ||
          step.callable.some(({ source }) => this.#atPath(source, expected))
      : step.callable.some(
          ({ name, source }) => name === expected.callable && this.#atPath(source, expected.path),
        ) &&
          (expected.occurrence === undefined ||
            this.#atOccurrence(step.source, expected.occurrence));
  }

  static #proposedBehaviorGroup(
    proposals: z.infer<typeof proposalEvidence>,
    expected: ImplementationMeaningExpectation,
  ): boolean {
    const path = expected.scope.path;
    return proposals.behaviorGroups.some(
      ({ region, members, evidence }) =>
        expected.groupMembers.every(
          (member) =>
            this.#citesOccurrence([region], member, path) &&
            members.some((actual) => this.#matchesProposedCall(actual, member, path)),
        ) && expected.groupMembers.some((member) => this.#citesOccurrence(evidence, member, path)),
    );
  }

  static #proposedInterpretation(
    proposals: z.infer<typeof proposalEvidence>,
    expected: ImplementationMeaningExpectation,
  ): boolean {
    const path = expected.scope.path;
    return proposals.interpretations.some(
      ({ subject, evidence }) =>
        subject !== null &&
        this.#matchesProposedCall(subject, expected.interpretation, path) &&
        this.#citesOccurrence(evidence, expected.interpretation, path),
    );
  }

  static #matchesProposedCall(
    anchor: z.infer<typeof proposedOccurrence>,
    expected: ComputationalExpectation,
    path: string,
  ): boolean {
    const columns = expected.columns;
    return (
      anchor.kind === 'invocation' &&
      expected.kind === RecordKinds.CallSite &&
      this.#atOccurrence([anchor], { path, ranges: expected.ranges }) &&
      (anchor.columns === undefined
        ? anchor.qualifiedSymbol === expected.written
        : columns !== undefined &&
          anchor.columns.from === columns.from &&
          anchor.columns.to === columns.to)
    );
  }

  static #behaviorGroup(evidence: Evidence, expected: ImplementationMeaningExpectation): boolean {
    return evidence.behaviorGroups.some(
      ({ label, purpose, scope, members, support }) =>
        Boolean(label?.trim() || purpose?.trim()) &&
        this.#ownsComputationalOccurrence(scope, expected.scope) &&
        expected.groupMembers.every((member) =>
          members.some((actual) => this.#matchesOccurrence(actual, member, expected.scope.path)),
        ) &&
        expected.groupMembers.some((member) =>
          this.#citesOccurrence(support, member, expected.scope.path),
        ),
    );
  }

  static #interpretation(evidence: Evidence, expected: ImplementationMeaningExpectation): boolean {
    return evidence.interpretations.some(
      ({ description, occurrence, scope, support }) =>
        description.trim().length > 0 &&
        this.#ownsComputationalOccurrence(scope, expected.scope) &&
        this.#matchesOccurrence(occurrence, expected.interpretation, expected.scope.path) &&
        this.#citesOccurrence(support, expected.interpretation, expected.scope.path),
    );
  }

  static #ownsComputationalOccurrence(
    scope: readonly z.infer<typeof callable>[],
    expected: CallableExpectation,
  ): boolean {
    return scope.some(
      ({ name, source }) => name === expected.callable && this.#atPath(source, expected.path),
    );
  }

  static #matchesOccurrence(
    actual: z.infer<typeof occurrence>,
    expected: ComputationalExpectation,
    path: string,
  ): boolean {
    return (
      actual.kind === expected.kind &&
      actual.written === expected.written &&
      this.#atOccurrence(actual.source, { path, ranges: expected.ranges })
    );
  }

  static #citesOccurrence(
    evidence: readonly z.infer<typeof sourceRange>[],
    expected: ComputationalExpectation,
    path: string,
  ): boolean {
    return evidence.some(
      (span) =>
        span.path === path &&
        span.from <= span.to &&
        expected.ranges.some(({ from, to }) => span.from <= to && from <= span.to),
    );
  }

  static #atPath(evidence: readonly { readonly path: string }[], expected: string): boolean {
    return evidence.some(({ path }) => path === expected || path.endsWith('/' + expected));
  }
}

export default ExtractionChecks.verify;
