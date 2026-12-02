---
title: "Automated V1 architecture map"
status: approved
scope: release
baseline: product.md
approval:
  date: 2026-11-27
  source: "The product owner directed that the workspace be fully automated and approved evidence labels based on automated source analysis."
---

# Automated V1 architecture map

## Approved scope change

This decision replaces the manual confirmation step in REQ-004 and D07. A maintainer supplies the workspace setup, including the repository and area. Narys generates the starting map and publishes evidence-backed observations automatically. It applies the same evidence rules to later merges. For claims whose evidence is incomplete, it shows uncertainty at the affected revision. [V1 discovery](product.md#6-domain-and-rules) · [Automated map decision](../adr/adr-0018-automated-map-publication.md)

An engineer can inspect the code that supports a claim. Use **Supported by source** for a claim established by the automated check at an identified revision and **Unconfirmed** when the check leaves a material gap. Continue to show the source when it conflicts with a stated change. The labels apply to individual claims. Deployment continues to use its own evidence under REQ-003. [Source correspondence decision](../adr/adr-0008-map-update-evidence.md)

## Release acceptance

Configure one area, close the workspace, and return after the analysis worker has produced the first map. The canvas is available with its revision and evidence. Replay a later qualifying merge. The map updates under the same rules and keeps the earlier revision available. For #128, the worker retry path appears with source support while Checkout's current retry behavior remains unconfirmed. The whole sequence runs after setup without a maintainer reviewing the map. [Automated setup experience](../../EXPERIENCE.md#14-automated-map-setup)

## Deferred scope

The product owner deferred in-app map corrections for V1 on November 27, 2026. Engineers inspect the automatically published map and its evidence. Pilot observations will inform whether to add a correction workflow.

## Repository scope at the managed extraction cutover

On December 2, 2026, the product owner approved replacing selected-area setup with whole-repository onboarding. This changes the analysis scope of REQ-001 and the setup scope of REQ-004 at cutover. An authorized maintainer connects a public or private GitHub repository. Narys inventories the repository at a pinned revision, automatically maps supported architecture, and keeps the map current as changes land on the tracked branch. Engineers need to see where analysis coverage ends so they can interpret the map and find source evidence. [Repository scope decision](../adr/adr-0023-repository-index-and-semantic-extraction.md) · [Runtime and access decision](../adr/adr-0022-managed-codex-extraction.md)

The product owner approved publishing the verified starting map with visible coverage gaps. Engineers can inspect what failed and request a retry for an eligible failed scope through workspace write permissions. They can continue inspecting verified findings while recovery runs. [First-map and retry journey](../../EXPERIENCE.md#17-repository-onboarding) · [Publication and retry obligations](../../SPEC.md#6-managed-extraction-amendment)

The cutover experience and conformance cases are under review. [Experience draft](../../EXPERIENCE.md#17-repository-onboarding) · [Specification amendment](../../SPEC.md#6-managed-extraction-amendment)
