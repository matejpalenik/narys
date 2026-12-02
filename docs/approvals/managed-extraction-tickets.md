# Managed extraction ticket plan approval

On December 2, 2026, the product owner replied “approved” to the request to approve the [four ticket bodies and dependency plan](../epics/managed-extraction-tickets/README.md) identified by `aa4c3d91a0a7`. The full SHA-256 is `aa4c3d91a0a7eb438c9be7d26ae0a61369d98617cd0e4e4d4042f2f419c980d4`. The [epic approval](managed-extraction-epic.md) and [program design approval](managed-extraction-program-design.md) supply the approved parent and design.

| Approved text | SHA-256 | Ticket prerequisites |
|---|---|---|
| [Plan](managed-extraction-tickets-aa4c3d91a0a7/README.md.snapshot) | `a8d0089fbee348d7fab94fefd0b7277039c4cb27e7849397fa260ce25b610fb9` | |
| [1. Connect and browse a pinned repository](managed-extraction-tickets-aa4c3d91a0a7/01-connect-and-index.md.snapshot) | `839b047238565a29d335d36d4fda660ef7a498d33a337ad1e0a376464614186d` | Existing workspace access foundation |
| [2. Publish the first verified map with coverage gaps](managed-extraction-tickets-aa4c3d91a0a7/02-publish-initial-map.md.snapshot) | `8d119c5400e013015b4ca1e80cebaf9ea356ede33d89c2c7205236a46a3f576e` | Ticket 1 |
| [3. Inspect and retry a failed scope](managed-extraction-tickets-aa4c3d91a0a7/03-retry-failed-scope.md.snapshot) | `225611dca47465106c48918bcb5fe7f38c8b58afeae30b92c56a7d1054ff8cdd` | Ticket 2 |
| [4. Review a landed change and complete the cutover](managed-extraction-tickets-aa4c3d91a0a7/04-review-merged-change.md.snapshot) | `8a291dc97bc2de36724a2dc8398bc69b802f022a78caa0e74ad8846edfaabbe0` | Tickets 2 and 3 |

The snapshots preserve the reviewed bytes. To reproduce the combined digest, sort the original filenames lexically and hash the UTF-8 manifest with one line per file. Each line contains its lowercase SHA-256, two spaces, its original filename, and a line feed.

Tracker publication and execution are separate authorizations. The [approved readiness conditions](../epics/managed-extraction-tickets/README.md#readiness-and-verification) still apply to affected work.
