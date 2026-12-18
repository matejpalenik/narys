# Point directory page experiment

A first 512-entry leaf run with one million locators took 37,240,832 bytes in a fresh SQLite file. The store uses 16 KiB pages and a WITHOUT ROWID table. Large values may incur overflow pages. Does reducing a point leaf to 224 entries cut physical storage by at least 30% while keeping cold reads bounded?

Keep the same database settings, input order, 12-byte entries, 512-entry catalog leaves, verifier, budgets and 106 probes. Generate the same one million entries with both lanes and 600 deliberately equal prefixes. Open a new process and database for each run. Run in the order 512, 224, 224, 512. Compare final file size, scratch page bytes, build wall time, process peak RSS and maximum cold reads. These synthetic probes exclude source decoding and primary admission.

Keep 224 only if both runs meet the size threshold against the smaller 512 file, take under 1.5 times the slower 512 build time, return the exact unique matches across page boundaries and use fewer than 32 blocks per probe. Repeat the small paired checks and four-pin trial with the selected setting. Any missed or additional public result or a new reader budget failure invalidates the choice. Record the original 512 measurements too. This is a local layout experiment. It cannot change the cost class of revision-specific lookup.

## Additional catalog regression

The historical inputs have fewer than 512 modules. They cannot detect an error when the new catalog reader needs the next leaf. Independently compare orderedRecords with a complete lexical sort of 100,000 generated module IDs and 1,029 interleaved boundary IDs. Include two kinds, repeated kinds and a missing kind. Traverse the entire directory 12 IDs at a time. Reopen for first, middle, leaf end, last and past-the-end probes with a strict successor. Fail on any extra, missing or unordered ID or a cold fetch of 32 or more blocks. This test isolates directory lookup from the full engine tests on real inputs.
