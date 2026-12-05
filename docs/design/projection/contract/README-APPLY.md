# Apply typed projection contract

Extract the package into the Narys repository root. Add `docs/design/projection/contract/` as a new directory. No previous ontology, SIR, mapping, navigation, relationship or application file is replaced.

Requires the exact approved SIR draft.3 package and all three previous projection packages at their documented locations. `npm run generate` checks those input pins before emitting the two JSON Schemas and generated TypeScript model.

Use the README as the design contract. This is an executable reference under documentation, not the production backend or React Flow implementation. Run the local commands in the README and use the repository's existing dependency/lockfile policy when integrating code later. Do not promote fixture scenes to production publications.
