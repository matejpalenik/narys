# Software ontology

**Status: 0.1.0-draft.3 — approved modelling vocabulary, integrated into the federation; full release validation pending.**

## Purpose

Describe software from its source-defined composition through executable behavior, contract, semantic interpretation and supporting evidence. Preserve one identity per element or occurrence. Keep selected traces separate from the control-flow graph, and keep presentation separate from the ontology.

## Read in this order

1. [Development record](development.md): scope, competency questions, reuse and recorded decisions.
2. [Glossary](glossary.md) and [taxonomy](taxonomy.md): component catalogue and definitions.
3. [Relationships](relationships.md) and [constraints](constraints.md): relation semantics, identity and validation rules.
4. [Projection principles](../../../docs/design/ontology/projection-principles.md): proposed contract for mapping knowledge to canvas components, not a canvas implementation.
5. [Federation integration](development.md#federation-integration) records the ownership changes. The [reuse map](reuse-map.tsv) lists preserved UUIDs.
6. [Instances](instances.md): source-backed bank account example and limitations.

## Formal artifacts

- `ontology.ttl`: OWL foundation. Existing generic terms retain their original UUIDs and definitions; class hierarchy approved in discussion.
- `shapes.ttl`: SHACL draft with retained neutral constraints and approved structural/behavioral constraint rules.
- `queries/`: competency and graph integrity queries.
- `fixtures/`: supplied TypeScript example, manually constructed statement-level reference model, independent negative fixtures, invalid overlay, source pin.
- `term-identifiers.json`: stable key-to-IRI lookup for tooling and documentation, not the extraction output schema.
- `validation.json`: manifest for the repository's existing ontology validator; not executed with that validator here.
- `reference-validation.json`: local reference-test manifest, separate from the existing repository validator contract.
- `reference-validation-results.json`: results of the executed local checks.
- `fixtures/source-construct-inventory.json`: independent TypeScript AST inventory of selected source constructs.
- `validation-report.md`: checks actually executed and checks outstanding.

This draft is not a comprehensive semantics of every programming language. It is not a new SIR serialization contract, extractor implementation, runtime trace model or canvas layout specification.

Current federation results: [validation report](../federation-validation.md). The reference validation report preserves the historical fixture-only run.
