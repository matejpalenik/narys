# Taxonomy: illustrative software effect slice

Status: synthetic candidate; asserted hierarchy in `ontology.ttl`.

```mermaid
flowchart TD
  EO[Effect observation] --> S[Supported effect claim]
  EO --> I[Incomplete effect observation]
  S --> INS[Insert claim]
  S --> CT[Create-table claim]
```

Arrows point from superclass to subclass in this display; the formal `rdfs:subClassOf` triples point from child to parent. Operation, Table, SourceSpan and EffectObservation are otherwise top-level classes in this tiny model. No containment relationships appear in the taxonomy.
