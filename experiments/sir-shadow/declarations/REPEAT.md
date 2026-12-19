# Secondary comparison

The first mixed writer spent 9.26 seconds in the initial compiler stage. The first split writer spent 22.17 seconds there, before exercising member storage. The initial storage comparison is confounded. Preserve both observations and the original [criteria](PLAN.md).

After the two candidate passes and export, run one more fresh unchanged graph-delta verifier on the mixed batch. Rebuild the mixed and split batches again in fresh processes. Use the same selection, installation and resource ceilings. Compare roots, logical blocks, placement counts and archive sizes for the repeats. Report both control edit times. Classify the timing difference as consistent in this sample only if the slower new edit pair beats the faster control pair. Report preparation and initial check costs independently. Do not select runs by speed.
