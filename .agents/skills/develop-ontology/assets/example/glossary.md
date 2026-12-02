# Glossary: illustrative software effect slice

Status: synthetic candidate. Definitions projected from `ontology.ttl`.

| Term | Kind | Definition |
|---|---|---|
| `CreateTableClaim` | Class | A supported claim that an operation defines creation of the target table; it does not assert deployment. |
| `EffectObservation` | Class | A statement about a possible software effect, derived from source analysis. |
| `IncompleteEffectObservation` | Class | An effect observation whose required binding or evidence is unresolved. |
| `InsertClaim` | Class | A supported claim that an operation can initiate insertion of rows into the target table; it does not assert execution or commit. |
| `Operation` | Class | A source-defined action at a specified revision. |
| `SourceSpan` | Class | A bounded source range at an identified artifact revision, used as evidence for a claim. |
| `SupportedEffectClaim` | Class | An effect observation whose operation and table target are resolved under the accepted evidence contract. |
| `Table` | Class | A relational table identified within a particular database and schema snapshot. |
| `evidence` | Object property | Links an observation to a source range supporting some aspect of the observation. |
| `operation` | Object property | Links an observation to its source-defined action. |
| `targetTable` | Object property | Links a supported claim to its resolved table. |
| `condition` | Datatype property | Recorded condition limiting the possible effect, if established. |
| `endLine` | Datatype property | Last included source line, one-based. |
| `mechanism` | Datatype property | Recorded execution mechanism relevant to the effect, if established. |
| `path` | Datatype property | Source artifact path within the snapshot. |
| `revision` | Datatype property | Snapshot identifier within the stated source scope. |
| `role` | Datatype property | Aspect of an observation that the source span is provided to support. |
| `startLine` | Datatype property | First included source line, one-based. |
| `unresolvedReason` | Datatype property | Explanation of the missing binding or support. |
