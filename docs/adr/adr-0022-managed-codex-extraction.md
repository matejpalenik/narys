---
title: "ADR-0022: Managed Codex for repository extraction"
status: "Accepted"
date: "2026-12-02"
authors: "Narys product owner and architecture design"
tags: ["architecture", "decision", "extraction"]
supersedes: "ADR-0021"
superseded_by: ""
---

# ADR-0022: Managed Codex for repository extraction

## Status

**Accepted** by the product owner on December 2, 2026. This supersedes [ADR-0021](adr-0021-direct-model-inference.md).

## Context

The starting-map and merge workers call direct model adapters under ADR-0021. SPEC-016 and CONF-011 include a local-only route. Managed extraction introduces a hosted execution environment and persistent session state. The installed TanStack OpenAI adapter calls the Responses API. Its documented interface does not expose managed agent sessions and turns. [Previous decision](adr-0021-direct-model-inference.md) · [Specification](https://github.com/matejpalenik/narys/blob/f3d9f34d5fd19379c7978f4c8a8857849a4cc5e9/SPEC.md#3-observable-behavior) · [Research](https://github.com/matejpalenik/narys/blob/84f4d3eb95254e53902496a1d6b0a66125e66f71/docs/research/2026-12-02-managed-agents-repository-extraction.md)

## Decision

Use the OpenAI TypeScript SDK and OpenAI-hosted Codex sessions as the sole runtime for semantic extraction on onboarding and after integration. The Narys worker owns jobs, source access, indexing, authorization, retries, validation and publication. Keep the vendor session and artifact interface in one infrastructure integration. Remove the direct candidate-generation adapters, prompts and provider routing configuration from extraction at cutover. Retire the local-only inference route in the approved specification revision. [OpenAI session interface](https://developers.openai.com/api/docs/guides/agents-api/quickstart) · [Repository extraction design](adr-0023-repository-index-and-semantic-extraction.md)

Use bounded tasks with a versioned, Narys-published skill and authorized inputs. Give the sandbox scoped source and index material, with additional bounded investigations scheduled by Narys when necessary. Keep production credentials and target repository instructions outside the trusted execution context. Verify sandbox network and file access controls at the service boundary. [Hosted sandbox configuration](https://developers.openai.com/api/docs/guides/agents-api/environments/openai-hosted)

Accept both public and private GitHub repositories with authorized repository access. Check that authorization when onboarding and when reading later revisions. Run the Narys web process and worker locally for now. A later website can expose explicitly published Narys architecture and revision evidence as read-only data. Write actions require a signed-in user with the applicable workspace permission. [Workspace access](adr-0013-workspace-access.md) · [Workspace publication](adr-0017-workspace-publication.md)

## Consequences

- **POS-001** Hosted skill execution and artifact retrieval have one supported integration. Narys retains control over what becomes a published assertion.
- **NEG-001** Extraction depends on a hosted beta and its throughput, availability and processing constraints. Maintain a durable queue and preserve the last supported map during interruption.

## Alternatives considered

- **ALT-001** Wrap the SDK in TanStack AI. Narys would still own the managed session lifecycle, and a wrapper adds an interface with no current role in that lifecycle. [TanStack OpenAI adapter](https://tanstack.com/ai/latest/docs/adapters/openai)

## Implementation notes

- **IMP-001** Persist task, attempt, session and turn identity. Release the worker while the turn runs. Recover the exact turn and its expected artifact on polling or authenticated status notification. Fence stale attempts and handle ambiguous submissions separately from confirmed failures. Publish a checked revision and its work state atomically. [Session outcomes](https://developers.openai.com/api/docs/guides/agents-api/sessions/webhooks#session-and-turn-outcomes) · [Artifact retrieval](https://developers.openai.com/api/docs/guides/agents-api/environments/files)
- **IMP-002** Reconcile affected requirements, experience and SPEC-016/CONF-011 before cutover. Apply the runtime switch in one release. Preserve the revision and evidence contracts for published maps. Test lost responses, interrupted turns, duplicate results and denied disclosure. There are no onboarded workspaces to migrate for this cutover.

## References

- **REF-001** [Direct inference decision](adr-0021-direct-model-inference.md)
- **REF-002** [Source correspondence checks](adr-0020-first-slice-source-checks.md)
- **REF-003** [Extraction skill](../../.agents/skills/extract-semantic-model/SKILL.md)
