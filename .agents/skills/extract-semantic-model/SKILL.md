---
name: extract-semantic-model
description: Investigate an authorized pinned software repository from source and propose evidence-backed architecture, capabilities, behavior, and workflows for Narys.
---

# Extract semantic model

Explain what the software does, how its responsibilities are organized, and how its behavior progresses across boundaries. Derive findings from the pinned source in this investigation. Narys resolves the findings to canonical knowledge after the session.

Read [runtime.md](references/runtime.md) for staged inputs, source coordinates, and delivery. Read [semantics.md](references/semantics.md) for the evidence needed to propose architecture and workflow knowledge.

1. Read the run manifest and inventory. Map the authorized projects, entry points, build and deployment definitions, modules, dependencies, and available languages. Follow significant behavior across files and ownership boundaries.
2. Identify source-backed responsibilities, capabilities, and existing behavior. Select ontology modules whose software semantics are evidenced by the repository. Use registered vocabulary from their supplied definitions.
3. Trace meaningful workflows from their entry or trigger to their outcomes. Check decision conditions, alternative and failure paths, calls, requests, persisted state, and asynchronous dispatch where the source establishes them.
4. Revisit the bodies of the capabilities and workflows you traced. Emit a `behavior-group` when related occurrences in one executable region serve a common purpose. Emit an `interpretation` when the role of a specific occurrence explains a decision, data change, or outcome. Cite the exact occurrences and the source that supports their meaning.
5. Write the findings artifact using the supplied schema. Check that the artifact includes the supported groups and interpretations as separate findings. Check every source anchor against the staged file. Separate supported findings from incomplete or ambiguous evidence. Record material gaps at the affected scope.
