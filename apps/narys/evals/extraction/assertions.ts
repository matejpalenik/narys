import { z } from 'zod';
import { sirPins } from '../../src/feature/semantic-model/domain/generated/sir-pins';

const counters = z.record(z.string(), z.number().int().nonnegative());
const envelope = z.object({
  dataset: z.enum(['bank-account', 'nextjs', 'narys']),
  snapshotId: z.string().regex(/^urn:narys:sir:snapshot:[a-f0-9]{64}$/),
  ontology: z.object({
    federationSha256: z.literal(sirPins.federationSha256),
    modules: z.array(z.string()),
  }),
  records: counters,
  transfers: counters,
  facets: counters,
});

/** Grades canonical structural and specialist evidence in the one snapshot returned by a trial. */
export default function verifyExtraction(output: unknown): {
  pass: boolean;
  score: number;
  reason: string;
} {
  const parsed = envelope.safeParse(output);
  if (!parsed.success)
    return { pass: false, score: 0, reason: 'Missing validated extraction envelope.' };
  const { dataset, records, transfers, ontology, facets } = parsed.data;
  const missing: string[] = [];
  for (const kind of ['SourceModule', 'Callable', 'SourceSpan']) {
    if ((records[kind] ?? 0) === 0) missing.push(kind);
  }
  if ((records.EffectClaim ?? 0) > 0) missing.push('absence of unsupported generic effects');
  if (dataset === 'bank-account') {
    for (const kind of [
      'iteration-next',
      'iteration-exhausted',
      'exception',
      'finally-enter',
      'finally-resume',
    ]) {
      if ((transfers[kind] ?? 0) === 0) missing.push(kind);
    }
    if ((transfers.case ?? 0) !== 4) missing.push('the four bank-account cases');
  } else {
    if (!ontology.modules.includes('nextjs_app_router'))
      missing.push('applicable Next.js ontology');
    if ((records['nextjs_app_router.FrameworkRegistrationEvidence'] ?? 0) === 0)
      missing.push('established Next.js registration evidence');
    if ((facets['backend.HttpOperation'] ?? 0) === 0) missing.push('checked HTTP operations');
  }
  return {
    pass: missing.length === 0,
    score: missing.length === 0 ? 1 : 0,
    reason:
      missing.length === 0 ? 'Required facts are present.' : 'Missing ' + missing.join(', ') + '.',
  };
}
