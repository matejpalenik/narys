# Managed extraction planning approval

On December 2, 2026, the product owner replied “I approve” to the request to approve the written repository onboarding and managed extraction drafts as the basis for delivery planning. This records approval of the written planning inputs. The cutover engineering baseline and rendered setup and recovery states still need review before dependent production work.

| Approved planning input | Reviewed file SHA-256 | Preserved section |
|---|---|---|
| [EXPERIENCE.md · Repository onboarding](../../EXPERIENCE.md#17-repository-onboarding) | `5c87c4d72add7f4e3bd94f3dc21e51e2e77f0bb1eb45dddb3c6609b39ef431cb` | [UX-011 and UX-012](experience-managed-extraction-1c490bab6edb.snapshot) |
| [SPEC.md · Managed extraction amendment](../../SPEC.md#6-managed-extraction-amendment) | `04bb294d2d174d96dc84ee1a8993a588335afa9c58151806030ed8539a86b7ef` | [Cutover obligations and conformance](spec-managed-extraction-7ec80f5c10a1.snapshot) |

Each snapshot preserves the bytes from the linked heading through the end of the reviewed file. Its filename carries the first 12 hexadecimal characters of its SHA-256. The full file digests identify the versions available at the time of approval. The existing operational slice and its records retain their historical scope.

The planning inputs apply the accepted [repository scope and retry decisions](../requirements/v1-automated-map.md#repository-scope-at-the-managed-extraction-cutover), [managed runtime decision](../adr/adr-0022-managed-codex-extraction.md), and [repository analysis decision](../adr/adr-0023-repository-index-and-semantic-extraction.md). The [draft epic](../epics/managed-repository-extraction-cutover.md) has its own scope and exact-body review.
