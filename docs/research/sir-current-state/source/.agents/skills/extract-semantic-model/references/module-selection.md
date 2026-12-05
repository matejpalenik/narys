# Federated module selection

An ontology defines meaning. A module descriptor defines when a capability is applicable, which approved vocabulary and operational rules to use, and what the extraction is permitted to emit. A framework-specific module may be an extraction-only mapping when it adds no new domain semantics. Do not require OWL files to contain imperative discovery instructions.

## Registry contract

The caller provides a read-only, versioned registry of approved module bundles. Each descriptor specifies:

| Field | Responsibility |
|---|---|
| `id`, `version`, `digest` | Unique module identity, immutable version and content digest; registry defines hashing algorithm and closure |
| `kind` | Domain, capability, specialist, bridge, or a separately approved shared module |
| `dependencies` | Exact approved module requirements and compatible composed sets |
| `activation` | Strong indicators, weak candidates, exclusion conditions and evidence requirements |
| `files` | Pinned vocabulary, taxonomy, relationship and constraint records, shapes and applicable integrity queries |
| `approval` | Reviewed ontology release checkpoint |

Resolve artifact paths inside the trusted bundle. The [current release catalog](../assets/approved-ontology-catalog.json) uses the [binding profile](ontology-catalog.md) to map pinned artifacts to identities, evidence rules, and validation. A catalog lists approved modules and supported composition edges. The caller verifies the exact closure selected for a task. If the combination is unavailable, emit a gap.

Do not treat the illustrative descriptors or term names in this package as existing Narys ontologies. Use the actual registry vocabulary and identity contracts supplied by the caller.

## Selection algorithm

1. Inventory scoped packages and semantic roots. Establish stable scope IDs from the caller or approved repository inventory. Separate framework detection from capability detection.
2. Evaluate relevant module descriptors using observed source/config/index evidence. A module may apply to some scopes and not others. A project may use multiple versions of a framework across distinct packages; the registry resolves approved compatible mappings.
3. Select generic modules for evidenced semantics and activate orthogonal capabilities independently. Add a specialist for supported framework usage. Add a bridge only for a scoped interaction its participating modules can describe. Consider a declared dependency a lead to inspect.
4. Resolve approved dependencies to a single compatible pinned set. Record dependency-based selections even when they have no direct source span. For scoped overlaps, use the same canonical term and identity scheme. If two extraction rules disagree, preserve the conflict rather than picking the more specific label by default.
5. Record selection decisions and evidence in `selection.json`. Only selected approved versions are available for extraction. Re-evaluate only when new evidence materially changes activation; produce a new selection artifact/digest and recheck affected fragments. Do not silently change the selection midway through a task.

| Activation status | Meaning |
|---|---|
| selected | Applicable on observed evidence, a required dependency, or an explicit task requirement consistent with policy |
| not-applicable | Examined and ruled out for the stated scope; not proof of global absence |
| unresolved | Insufficient evidence, unsupported version/capability or incompatible composition |

Use direct source evidence for actual capability claims. `dependency` and `task-required` selection bases justify module availability, not existence of a component or a relation. A module can be selected and produce no supported instances. Record unexamined capabilities separately.

## Module regression acceptance

A new module must demonstrate its own activation (positive and negative), compatibility with core/generic modules, canonical identity reuse, rule evidence requirements, supported and unresolved extraction, and at least one actual source-grounded competency case. Test overlapping mappings and shared targets. A catalog of framework names is not a tested ontology registry.
