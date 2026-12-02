# Issue #11 first-party acceptance approval

On December 2, 2026, the product owner replied “I approve amendment `aaa422be9977`.” The approval covers the first-party acceptance wording for [#11](https://github.com/matejpalenik/narys/issues/11), its program-design criterion, and the corresponding readiness check for [#12](https://github.com/matejpalenik/narys/issues/12). The product owner requested independent verification of candidate `0c184a7ccc6541c1b6f013da1fc75bff865256e4` under that amendment.

The approved amendment requires complete pinned Files and checked first-party symbol links, including a link across workspace packages. A partial index can supply that proof when the named first-party spans and symbol agree. A missing required binding remains a coverage gap that blocks acceptance. This amendment supersedes the earlier requirement to prove representative lockfile resolution and retains the other [#11 approval conditions](managed-extraction-issue-11-baseline.md).

## Exact approved content

Apply the [approved snapshot patch](managed-extraction-issue-11-first-party-aaa422be9977.snapshot.patch) to the three paths from candidate `0c184a7ccc6541c1b6f013da1fc75bff865256e4` in a disposable checkout. The patch SHA-256 is `7153d9a460952dc0c1256bccb79f4f44476c45f126c02435e4fbe8a97deebb32`. From that checkout root, this command produces the approved amendment SHA-256 `aaa422be9977b51220579097f5c81d825a9b7743b25171edf43ae66ad83bfc34`:

```sh
shasum -a 256 \
  docs/epics/managed-extraction-tickets/01-connect-and-index.md \
  docs/epics/managed-extraction-tickets/02-publish-initial-map.md \
  docs/epics/managed-repository-extraction-program-design.md | shasum -a 256
```
