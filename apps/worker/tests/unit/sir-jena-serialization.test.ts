import type { SirRdfStatement } from '@narys/semantic-model/domain/sir-rdf-statements';
import { expect, it } from 'vitest';
import {
  JenaSirOntology,
  SirOntologyError,
} from '../../src/feature/semantic-model/infrastructure/ontology/jena-sir-ontology';

const reference: SirRdfStatement = {
  subject: 'urn:sample:caller',
  predicate: 'urn:sample:calls',
  object: { kind: 'iri', value: 'urn:sample:target' },
};

it('encodes the same ordered N-Triples across chunks without joining the whole graph', () => {
  const size = 4096;
  const statements = Array.from({ length: size }, (_, i) => ({
    ...reference,
    subject: 'urn:sample:' + i,
  }));
  const chunks = [
    ...JenaSirOntology.nTriples([
      ...statements,
      {
        ...reference,
        object: {
          kind: 'literal',
          datatype: 'http://www.w3.org/2001/XMLSchema#string',
          value: 'α\n"💡"',
        },
      },
    ]),
  ];
  expect(chunks.length).toBeGreaterThan(1);
  const expected = statements.map(
    ({ subject }) => '<' + subject + '> <urn:sample:calls> <urn:sample:target> .',
  );
  expected.push(
    '<urn:sample:caller> <urn:sample:calls> "α\\n\\"💡\\""^^<http://www.w3.org/2001/XMLSchema#string> .',
  );
  expect(chunks.join('')).toBe(expected.join('\n'));
  expect([...JenaSirOntology.nTriples([])]).toEqual([]);
});

it('still rejects an invalid identifier after a valid chunk', () => {
  const graph = JenaSirOntology.nTriples([
    ...Array<SirRdfStatement>(4096).fill(reference),
    { ...reference, predicate: 'invalid iri' },
  ]);
  expect(graph.next().done).toBe(false);
  expect(() => [...graph]).toThrow(SirOntologyError);
});
