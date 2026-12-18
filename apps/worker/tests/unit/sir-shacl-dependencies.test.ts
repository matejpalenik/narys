import { expect, it } from 'vitest';
import { JenaShapePlan } from '../../src/feature/semantic-model/infrastructure/ontology/jena-shape-plan';
import { JenaShapeInputs } from '../../src/feature/semantic-model/infrastructure/ontology/jena-shape-inputs';

const sh = 'http://www.w3.org/ns/shacl#';
const type = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
const subclass = 'http://www.w3.org/2000/01/rdf-schema#subClassOf';
const event = 'urn:uuid:event';
const child = 'urn:uuid:derived';
const link = 'urn:uuid:owner';
const time = 'urn:uuid:time';
const line = (s: string, p: string, o: string) => s + ' <' + p + '> ' + o + ' .';
const rules = [
  line('<urn:local>', type, '<' + sh + 'NodeShape>'),
  line('<urn:local>', sh + 'targetClass', '<' + event + '>'),
  line('<urn:local>', sh + 'property', '_:a'),
  line('_:a', sh + 'path', '<' + link + '>'),
  line('_:a', sh + 'class', '<urn:uuid:company>'),
  line('_:a', sh + 'minCount', '"1"'),
  line('<urn:local>', sh + 'property', '_:b'),
  line('_:b', sh + 'path', '<' + time + '>'),
  line('_:b', sh + 'lessThanOrEquals', '<urn:uuid:end>'),
  line('<urn:incoming>', type, '<' + sh + 'NodeShape>'),
  line('<urn:incoming>', sh + 'targetObjectsOf', '<' + link + '>'),
  line('<urn:incoming>', sh + 'property', '_:count'),
  line('_:count', sh + 'path', '_:inverse'),
  line('_:inverse', sh + 'inversePath', '<' + link + '>'),
  line('_:count', sh + 'maxCount', '"1"'),
  line('<urn:global>', type, '<' + sh + 'NodeShape>'),
  line('<urn:global>', sh + 'targetSubjectsOf', '<' + link + '>'),
  line('<urn:global>', sh + 'sparql', '_:query'),
].join('\n');
const base = line('<' + child + '>', subclass, '<' + event + '>');
const record = (n: number) => 'urn:narys:sir:record:' + String(n).padStart(64, '0');
const plan = JenaShapePlan.compile(rules, base);
type Row = [string, string, string];
const rows = (n: number): Row[] => [
  [record(n), type, '<' + child + '>'],
  [record(n), time, '"9"'],
  [record(n), 'urn:uuid:end', '"10"'],
  [record(n), link, '<' + record(n + 1) + '>'],
  [record(n + 1), type, '<urn:uuid:company>'],
];
function validate(current: Row[], previous?: ReadonlySet<string>) {
  if (!plan) throw Error('Missing local plan');
  const inputs = new JenaShapeInputs(plan);
  for (const row of current) inputs.add(...row);
  const result = inputs.finish(previous);
  if (!result) throw Error('Expected supported input');
  return result;
}
it('retargets only dirty focuses, including subclass instances, without removing global constraints', () => {
  const first = validate(rows(1));
  expect(first.checks.reused).toBe(0);
  expect(first.checks.evaluated).toBe(2);
  const second = validate([...rows(3), ...rows(5).filter(([, p]) => p !== link)], first.receipts);
  expect(second.checks.reused).toBe(2);
  expect(second.checks.evaluated).toBe(1);
  expect(second.graph).toContain(line('<urn:local>', sh + 'targetNode', '<' + record(5) + '>'));
  expect(second.graph).not.toContain(record(3));
  expect(second.graph).toContain(line('<urn:global>', sh + 'targetSubjectsOf', '<' + link + '>'));
  expect(second.graph).toContain(line('_:a', sh + 'minCount', '"1"'));
});
it('invalidates deleted endpoint types, comparison values and inverse neighbours even when the focus is unchanged', () => {
  const prior = validate(rows(1)).receipts;
  for (const changed of [
    rows(1).slice(0, -1),
    rows(1).filter(([, p]) => p !== 'urn:uuid:end'),
    [...rows(1), [record(5), link, '<' + record(2) + '>'] as Row],
  ]) {
    const result = validate(changed, prior);
    expect(result.checks.evaluated).toBeGreaterThan(0);
  }
  const none = validate([], prior);
  expect(none.receipts.size).toBe(0);
  expect(validate(rows(1), none.receipts).checks.reused).toBe(0);
});
it('keeps unsupported shapes and refuses unaccounted class hierarchies', () => {
  expect(
    JenaShapePlan.compile(rules.replaceAll(sh + 'property', sh + 'node'), base),
  ).toBeUndefined();
  expect(JenaShapePlan.compile(rules + '\nbad row', base)).toBeUndefined();
  if (!plan) throw Error('Missing plan');
  const inputs = new JenaShapeInputs(plan);
  inputs.add(child, subclass, '<' + event + '>');
  expect(inputs.finish()).toBeUndefined();
});

it('preserves endpoint identity within a focus and does not conflate distinct neighbours of the same type', () => {
  const first = validate([...rows(1), [record(1), link, '<' + record(2) + '>']]);
  const distinct: Row[] = [
    ...rows(3),
    [record(3), link, '<' + record(5) + '>'],
    [record(5), type, '<urn:uuid:company>'],
  ];
  const next = validate(
    [...distinct, ...rows(1), [record(1), link, '<' + record(2) + '>']],
    first.receipts,
  );
  expect(next.graph).toContain(line('<urn:local>', sh + 'targetNode', '<' + record(3) + '>'));
  expect(next.graph).not.toContain(record(1));
});

it('treats a class target in the static graph or a named instance in the rules as outside the plan', () => {
  expect(
    JenaShapePlan.compile(rules, base + '\n' + line('<urn:other>', type, '<' + child + '>')),
  ).toBeUndefined();
  expect(
    JenaShapePlan.compile(rules + '\n' + line('_:a', sh + 'hasValue', '<' + record(1) + '>'), base),
  ).toBeUndefined();
});

it('retains the original selectors when the complete replacement list exceeds the local bound', () => {
  if (!plan) throw Error('Missing local plan');
  const inputs = new JenaShapeInputs(plan);
  const first = validate(rows(1));
  for (const row of rows(1)) inputs.add(...row);
  for (let i = 3; i < 65_540; i++) inputs.add(record(i), type, '<' + child + '>');
  const result = inputs.finish(first.receipts);
  expect(result?.graph).toContain(line('<urn:local>', sh + 'targetClass', '<' + event + '>'));
  expect(result?.checks.evaluated).toBe(65_538);
  expect(result?.checks.reused).toBe(1);
});
