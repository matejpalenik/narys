import { z } from 'zod';
import coreMapping from '@narys/semantic-model/ontology-mapping.json';
import admissionMapping from '@narys/semantic-model/admission-mapping.json';
import { OntologySelection } from '../domain/ontology-selection';

/** Version of the repository-independent findings contract. */
export const SEMANTIC_FINDINGS_VERSION = 'narys-semantic-findings/v1';

/** Artifact path relative to the managed output directory. */
export const SEMANTIC_FINDINGS_ARTIFACT = 'semantic-findings.json';

/** Location of the verified investigation tree in the hosted sandbox. */
export const SEMANTIC_INVESTIGATION_ROOT = '/workspace/investigation';

const text = z.string().regex(/\S/u);
const id = z.string().regex(/^[A-Za-z][A-Za-z0-9._-]*$/u);
const digest = z.string().regex(/^[a-f0-9]{64}$/u);
const path = z
  .string()
  .regex(
    /^(?![A-Za-z]:)(?!\.{1,2}(?:\/|$))(?![\s\S]*\/\.{1,2}(?:\/|$))[^/\\\x00]+(?:\/[^/\\\x00]+)*$/u,
  );
const coordinate = z.number().int().positive();
const range = z
  .discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('lines'), startLine: coordinate, endLine: coordinate }),
    z.strictObject({
      kind: z.literal('columns'),
      startLine: coordinate,
      startColumn: coordinate,
      endLine: coordinate,
      endColumn: coordinate,
    }),
  ])
  .describe(
    'One-based inclusive lines and Unicode scalar columns. Line ranges include line endings.',
  );
const evidence = z.strictObject({ path, range, excerpt: z.string().optional() });
const anchor = evidence.extend({
  kind: z.enum([
    'module',
    'type-declaration',
    'class',
    'interface',
    'callable',
    'input',
    'region',
    'iteration',
    'decision',
    'guard',
    'invocation',
    'assignment',
    'evaluation',
    'return',
    'throw',
    'await',
    'break',
    'continue',
    'written-reference',
    'target-binding',
    'control-transfer',
  ]),
  qualifiedSymbol: text.optional(),
  enclosing: z.strictObject({ range, qualifiedSymbol: text.optional() }).optional(),
  projectPath: path.optional(),
});
const local = z.strictObject({ kind: z.literal('finding'), id });
const reference = z.discriminatedUnion('kind', [
  local,
  z.strictObject({ kind: z.literal('source'), anchor }),
]);
const support = {
  basis: z.enum(['source-supported', 'inferred']),
  evidence: z.array(evidence).min(1),
  uncertainty: text.optional(),
};
const finding = z.strictObject({ id, ...support });
const named = finding.extend({ name: text });
const classifications = z.array(z.enum(Object.keys(admissionMapping.classes))).optional();
const transition = z.strictObject({
  from: id,
  to: id,
  progression: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('local'), witness: anchor }),
    z.strictObject({ kind: z.literal('invocation'), witness: anchor }),
    z.strictObject({ kind: z.literal('request'), witness: local }),
    z.strictObject({ kind: z.literal('handoff'), witness: local }),
  ]),
  conditions: z.array(evidence).optional(),
  ...support,
});
const relationship = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.enum(['collaborates', 'exposes-capability', 'implements-capability']),
    source: reference,
    target: reference,
  }),
  z.strictObject({
    kind: z.enum(['invokes', 'http-request', 'authenticates', 'authorizes']),
    source: reference,
    target: reference,
    callOrRegistration: evidence,
  }),
  z.strictObject({
    kind: z.enum([
      'data-read',
      'data-write',
      'work-admission',
      'work-dispatch',
      'event-publish',
      'event-consume',
    ]),
    subject: reference,
    resource: evidence,
    operation: evidence,
  }),
  z.strictObject({
    kind: z.literal('static-work-handoff'),
    producer: reference,
    consumer: reference,
    work: evidence,
    mediator: evidence,
    write: evidence,
    claim: evidence,
    dispatch: evidence,
    correlation: z.array(z.strictObject({ producer: evidence, consumer: evidence })).min(1),
    eligibility: z.array(evidence).optional(),
  }),
]);

export const findingEvidenceSchema = evidence;
export const findingSourceAnchorSchema = anchor;

const schema = z.strictObject({
  version: z.literal(SEMANTIC_FINDINGS_VERSION),
  runId: text,
  federationSha256: digest,
  ontologySelection: z.array(
    z.strictObject({
      module: z.enum(OntologySelection.registeredModules()),
      applicability: z.enum(['applicable', 'not-applicable', 'undetermined']),
      evidence: z.array(evidence),
      rationale: text.optional(),
    }),
  ),
  findings: z.array(
    z.discriminatedUnion('kind', [
      named.extend({ kind: z.literal('system-purpose'), purpose: text }),
      named.extend({
        kind: z.literal('responsibility'),
        purpose: text,
        scope: reference.optional(),
        members: z.array(z.strictObject({ role: z.enum(['owner', 'participant']), anchor })).min(1),
        classifications,
      }),
      named.extend({
        kind: z.literal('capability'),
        purpose: text,
        exposedBy: reference,
        entries: z.array(anchor).min(1),
        implementations: z.array(anchor).min(1),
        inputs: z.array(evidence).optional(),
        outcomes: z.array(evidence).optional(),
        classifications,
      }),
      named.extend({
        kind: z.literal('behavior-group'),
        region: anchor,
        members: z.array(anchor).min(1),
        purpose: text.optional(),
      }),
      finding.extend({
        kind: z.literal('interpretation'),
        subject: reference,
        description: text,
        role: z.enum(coreMapping.semanticRoleRegistry.map(({ iri }) => iri)).optional(),
      }),
      named.extend({
        kind: z.literal('workflow'),
        objective: text,
        scope: reference.optional(),
        entries: z.array(id).min(1),
        steps: z
          .array(
            z.strictObject({
              id,
              name: text,
              participant: reference,
              occurrence: evidence,
              outcome: evidence.optional(),
            }),
          )
          .min(1),
        transitions: z.array(transition),
      }),
      finding.extend({ kind: z.literal('qualified-relationship'), relationship }),
      z.strictObject({
        id,
        kind: z.literal('limitation'),
        subject: reference.optional(),
        reason: text,
        evidence: z.array(evidence).optional(),
      }),
    ]),
  ),
});

/** Untrusted source coordinates after shape validation, prior to source verification. */
export type FindingEvidenceAnchor = z.output<typeof evidence>;

/** Untrusted referent with the kind and context required for deterministic binding. */
export type FindingSourceAnchor = z.output<typeof anchor>;

/** Reference scoped to the findings batch or to one approved source origin. */
export type FindingReference = z.output<typeof reference>;

/** Shape-validated provider output. No finding in this DTO has been admitted. */
export type SemanticFindingsArtifact = z.output<typeof schema>;

/** Producer finding to evaluate against the admitted vocabulary and pinned source. */
export type SemanticFinding = SemanticFindingsArtifact['findings'][number];

/** Trusted values from the exact run manifest. */
export interface SemanticFindingsIdentity {
  readonly runId: string;
  readonly federationSha256: string;
}

/** Shares a single definition between hosted JSON Schema and the local decoder. */
export class SemanticFindingsContract {
  private constructor() {}

  /** Exposes finding shapes to consumers that validate partial envelope inputs. */
  public static readonly findings: typeof schema.shape.findings = schema.shape.findings;
  public static readonly selection: typeof schema.shape.ontologySelection =
    schema.shape.ontologySelection;

  public static jsonSchema(): z.core.JSONSchema.BaseSchema {
    return z.toJSONSchema(schema, { target: 'draft-2020-12', reused: 'ref' });
  }

  /** Decodes exactly one UTF-8 artifact and checks its run and federation binding. */
  public static decode(
    bytes: Uint8Array,
    identity: SemanticFindingsIdentity,
  ): SemanticFindingsArtifact {
    const parsed: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    const result = schema.parse(parsed);
    if (result.runId !== identity.runId || result.federationSha256 !== identity.federationSha256)
      throw new TypeError('Findings artifact belongs to a different run or ontology federation');
    return result;
  }
}
