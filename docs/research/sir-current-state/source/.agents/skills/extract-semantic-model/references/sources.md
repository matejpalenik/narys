# Sources and scope

Reviewed 2026-12-02. The sources establish runtime capabilities and representation/validation semantics; the Narys extraction protocol, schema and persistence choices are original proposals.

| Source | Application |
|---|---|
| [OpenAI Agents API overview](https://developers.openai.com/api/docs/guides/agents-api/overview) and [architecture](https://developers.openai.com/api/docs/guides/agents-api/architecture) | Managed harness versus application/environment responsibility, durable sessions and data controls |
| [OpenAI skills](https://developers.openai.com/api/docs/guides/tools-skills) and [OpenAI-hosted environments](https://developers.openai.com/api/docs/guides/agents-api/environments/openai-hosted) | Sandbox capability loading and artifact handoff; environment-specific configuration |
| [SCIP protocol schema](https://github.com/scip-code/scip/blob/main/scip.proto) | Index documents, symbols, occurrence roles, typed/legacy ranges and position encodings; do not equate index references with domain effects |
| [W3C OWL 2 Primer](https://www.w3.org/TR/owl2-primer/) and [OWL 2 syntax](https://www.w3.org/TR/owl2-syntax/) | Approved modular ontology meaning, imports and class/property semantics |
| [W3C SHACL](https://www.w3.org/TR/shacl/) | RDF graph validation distinct from truth of extraction |
| [W3C PROV-O](https://www.w3.org/TR/prov-o/) | Qualified provenance patterns; use approved vocabulary mappings when appropriate |
| [PostgreSQL JSON types](https://www.postgresql.org/docs/current/datatype-json.html) | Optional JSONB module extensions in a relational graph store |
| [SQLite WITH clause](https://www.sqlite.org/lang_with.html) | Bounded recursive traversal where needed |

The [catalog binding profile](ontology-catalog.md) describes how to load the approved ontology releases. Screenshots and authored graphs can illustrate a canvas view. Source assertions require the pinned repository and approved rules.
