---
title: "Component and handoff navigation for source-backed merge review"
date: 2026-11-29
scope: feature
status: complete
---

# Component and handoff navigation for source-backed merge review

## 1. Summary

Give an engineer two ways to explore the same pinned comparison. **Open a component** to see its responsibilities, boundary, and relevant internals. **Follow a handoff** to see what passes between components, what conditions govern it, and what happens at the receiving end. Onshape and Simulink demonstrate the two operations on authored models. Narys would need to recover the relevant part of its model from repository evidence. [S01](#s01) · [S02](#s02)

The evidence supports one bounded epic candidate: **Explain one changed behavior from pinned source.** Use Narys #5 and Flask #4692 as generation acceptance cases. Use the larger Next.js #81088 comparison to test the navigation design and investigate the limits of source discovery. Existing static replays establish which evidence is available and which claims the checker can establish. Comparative comprehension and actual upkeep costs remain open. [S05](#s05)

## 2. Research question and scope

What is the smallest addition to Narys that helps engineers explain or predict the effect of a real merge, recover recorded intent, and verify both at the appropriate revision? The decision is whether the initial delivery should add component and handoff navigation, present the same facts as source-linked text, or invest first in better evidence.

This report consolidates the [architecture-view research](2026-11-29-source-backed-architecture-views.md) and the [pinned merge feasibility replays](2026-11-29-pinned-merge-view-feasibility.md). It reuses their standards review, exact revision pairs, Storybook examples, and static results. It adds the CAD and Simulink parallels, a controlled replay for two upkeep risks, and an evaluation plan. The unit of analysis is one consequential behavior in a qualifying merge for a selected area. A repository-wide decomposition, live execution tracing, and general recovery of design intent are outside this investigation. [S05](#s05) · [S06](#s06)

## 3. Standards and authoritative guidance

| Source | Version and status | Applicability | Relevant guidance |
| --- | --- | --- | --- |
| ISO/IEC/IEEE 42010 | Published edition 2, November 2022 | Voluntary architecture-description reference | The public scope covers architecture descriptions, viewpoints, and model kinds. It leaves the creation method, notation, and tooling open. This report relies on the catalogue for scope. The full standard was unavailable for review. [S03](#s03) |
| C4 and NIST's IDEF0 demonstration | Public method and public manufacturing model | Navigation and boundary references | C4 allows teams to use the levels that add value and includes dynamic diagrams for selected collaborations. NIST demonstrates opening child activities while displaying inputs, outputs, controls, and mechanisms. [S04](#s04) |
| Onshape and Simulink | Onshape help updated November 20, 2026. Simulink R2026b help. | Vendor examples of authored models | Onshape distinguishes assembly expansion from following mate connectivity. Simulink distinguishes entering a subsystem from tracing an interface. Its variant model exposes the conditions and stage that select an implementation. [S01](#s01) · [S02](#s02) |
| Narys specification and accepted decisions | V1 baseline and accepted ADR-0019 and ADR-0020 | Binding for the affected workspace behavior | Check concrete claims against pinned source. Preserve historical evidence, identify gaps at the affected revision, and continue to apply authorization and publication guarantees. Keep source correspondence and recorded rationale separately attributable. [S06](#s06) |

## 4. Findings

| ID | Finding | Basis | Implication |
| --- | --- | --- | --- |
| F01 | **Opening a component and following a connection answer different questions.** | Onshape assembly expansion and Isolate by connectivity. Simulink hierarchy navigation and port tracing. [S01](#s01) · [S02](#s02) | Make the component and the handoff selectable. Preserve context when following a handoff outside the current scope. |
| F02 | **The two acceptance cases fit current evidence collection.** | Narys #5 has the decisive source files in the reader output. Flask's retained input yields checked provider facts. [S05](#s05) | Reuse the reader. Add a narrow guard and outcome check for #5. Project the existing Flask facts. |
| F03 | **The larger case exposes separate discovery and checking limits.** | The reader rejects the Next.js package scope, and the checker produces no behavior findings with the decisive files supplied by hand. [S05](#s05) | Use Next.js as a design stress case. Measure targeted discovery and boundary checks independently before expanding coverage. |
| F04 | **A useful explanation must survive a change in both source location and behavior.** | A controlled #5 replay preserves identity when a call moves three lines. A second replay changes the guard and the checker reports zero changes. [S07](#s07) | Keep relationship identity separate from source location. Check the condition wherever the explanation depends on it. |
| F05 | **A canvas benefit and affordable upkeep are hypotheses.** | A qualitative study documents developers struggling to assemble individually discovered relationships. The Excel practitioner used text for most detailed investigation. Controlled UML studies found no overall time savings when diagram updates counted. [S08](#s08) · [S09](#s09) · [S10](#s10) | Compare the canvas with equivalent source-linked text. Measure the effort needed to keep checked claims current over later merges. |

### Open a component and follow a handoff

In Onshape, expanding a subassembly reveals its instances and mates. Isolate by connectivity reveals successive instances through their mates. Mates specify constraints such as allowed motion. Exploded view steps are editable geometric displacements. In Simulink, opening a subsystem follows the model hierarchy. The interface view traces a selected signal, bus, or message across subsystem boundaries. Both products start from explicit connections in the authored model. [S01](#s01) · [S02](#s02)

| Engineer's action | Question it answers | Information to preserve |
| --- | --- | --- |
| **Open a component** | What does this part own, and what is inside it that explains that responsibility? | Selected component and revision, incoming trigger or input, output or effect, and relevant controls. Open an internal decision only when it improves the answer. |
| **Follow a handoff** | What crosses this boundary, when does it cross, who receives it, and what does the receiver do with it? | Origin, destination, direction, condition, and outcome, with evidence at both ends where the claim depends on both. Show an unresolved end where evidence stops. |
| **Compare or inspect** | What changed, which lines establish it, and what reason was recorded? | The same component or handoff context across Before and After where correspondence is established. Each material claim opens the source at its own revision. Recorded rationale opens its PR or decision record. |

For example, open **App Router → Link prefetch** to see the mode selection. Then follow the request to the **server renderer** and follow the response back to the **browser cache and navigation**. Before #81088, the segment-cache path selects Full for `prefetch={true}`. After, Link selects Runtime for that input when both feature flags are enabled. On the focused cached-navigation path, a pending dynamic request causes a follow-up. The navigation consumer has the same source at both pins. Opening the request needs the client writer and server reader. Opening the outcome needs the result producer and consumer. The pinned source supplies the conditions. Drawing order supplies visual orientation. [S05](#s05) · [S11](#s11)

This distinction can reduce cognitive debt if engineers make sound predictions with less reconstruction. It can reduce intent debt if they can recover a recorded decision from the affected responsibility or handoff. For the first comparison, reuse attributed rationale from the existing merge record and show its missing state where appropriate. A lasting decision history across unrelated merges would require separate evidence of value and a decision about how to maintain it. [S06](#s06) · [S08](#s08) · [S11](#s11)

### Source coverage and questions for the three cases

| Case and role | Observed source coverage | Prediction or diagnosis to evaluate | Upkeep risk to exercise |
| --- | --- | --- | --- |
| **Narys #5 · generation acceptance** | The real reader returned 23 files before and 25 after, including the worker outcome definition on each side. The checker found 8 → 11 focused relationships and zero affected-behavior findings. The decisive guard and result producers were available in its inputs. | After the merge, does merge analysis get a turn when the starting-map worker records a failure and returns `processed`? Dispatch returns early. A return of `idle` reaches merge analysis. | Move the call without changing meaning. Reverse the guard without changing the call targets. Historical evidence must still resolve to its own revision. |
| **Flask #4692 · generation acceptance** | With the retained upstream pinned fixture, the checker found 27 → 59 focused relationships. It checked the responsibility transfer to the default provider, its configuration binding, and the standard library serializer in the default implementation. | Which part builds the JSON response before and after the merge? What can the engineer conclude if the app sets a different provider? The after revision delegates to the configured provider. The default serializer identifies the default case. | Change the application binding while preserving the delegation call in `jsonify()`. Check that the explanation tracks the binding and limits any claim about the active provider. |
| **Next.js #81088 · stress case** | The merge touched 109 files. The selected package had 1,487 supported files at each pin and exceeded the reader's 80-file cap. Link scope returned 25 files per side and missed four decisive files. Five hand-selected files fit in 253–269 KB per side. That checker run was complete for its input and produced zero behavior findings or responsibility transfers. | Given the selected flags and a prefetched result with a pending dynamic request, can the engineer predict whether navigation requests more data and identify where the decision occurs? | Measure source reads and manual selection for a route across package areas. Include the unchanged navigation consumer. Treat the hand-traced comparison as a reference answer for evaluation. |

The first two rows report existing replays, with an actual static reader for #5 and a retained source fixture for Flask. The Next.js row combines the reader replay, a curated checker input, and manual source inspection. The question and upkeep columns specify proposed tests, with the two #5 mutations below as the executed subset. These checks were static. The Next.js test assertions were inspected at the pin. [S05](#s05) · [S11](#s11)

### Controlled upkeep replay

At checker revision `f262cd016389982f9e8426c2d16a8650f1e5fce7`, read the full runtime and application worker files from the #5 landed Git object. Call `IntegrationSourceChecker.compare` with that snapshot as Before. For each run use an independent After copy with a distinct synthetic revision identifier. Keep the application worker file fixed and change only the runtime as specified below. Compare the function ID, merge-worker call claim ID, line, pin, relationship counts, classifications, and affected behavior. The replay ran directly on in-memory inputs.

| After copy | Observed result | Interpretation |
| --- | --- | --- |
| Prepend three blank lines | 11 → 11 relationships, zero classified changes, same function and call claim IDs. The evidence line moved from 85 to 88 and the revision reference matched the selected side. | The existing call projection can keep identity through this source relocation while updating the anchor. |
| Replace `WorkerRunKind.processed` with `WorkerRunKind.idle` in the early-return condition | 11 → 11 relationships, zero classified changes and zero affected-behavior findings. The source guard now makes `idle` take the early return. | The current call projection misses the changed condition. A narrow behavior check and a same-call-target control are necessary for the proposed explanation. |

Both inputs parsed. The experiment addresses one source-location change and one missed condition. Maintenance effort, failure recovery, renames, and dependent configuration changes still need measurement. The guard mutation is an extractor control. Eligibility for the architecture change feed continues to use SPEC-006. [S06](#s06) · [S07](#s07)

## 5. Alternatives and trade-offs

| Approach | Value and evidence | Cost or limiting condition |
| --- | --- | --- |
| Current hierarchy and call view | Provides orientation and direct source inspection. | The #5 and Next.js replays expose missing guards and handoffs. |
| Checked explanation as compact source-linked text | Can state the trigger, outcomes, owners, and uncertainty without a new navigation model. The Excel case makes it a credible baseline. [S09](#s09) | A longer cross-component path may take more effort to follow. Measure that effort. |
| One checked behavior with component and handoff navigation | Reuses the approved hierarchy and inspector. It exposes the two ways of exploring the same comparison demonstrated in CAD and systems modeling tools. [S01](#s01) · [S02](#s02) · [S06](#s06) | Adds interaction and maintenance work. Evidence of an advantage over equivalent text remains open. |
| Repository-wide functional model with arbitrary drill-down | Could serve many tasks and preserve context across merges. | Requires component mapping, relationship discovery, and maintenance at a scale the current replays do not establish. A bounded path can test the central interaction first. |

## 6. Conclusions and recommendations

### Smallest epic candidate

**Explain one changed behavior from pinned source.** An engineer reviewing a qualifying merge in the selected area can open the affected component, follow one consequential handoff or outcome, compare Before and After, and inspect the evidence and recorded rationale. Start with the guard and early return in #5 and configurable delegation in Flask. Reuse the existing checker where it has coverage, the merge worker, evidence publication, and the authorized inspector. Extend only the checks needed to explain the two supported patterns. Keep selection independent of repository and PR names. [S05](#s05) · [S06](#s06)

1. **Generation acceptance.** Process the exact integration pairs through the ordinary merge flow. Verify the dispatcher outcomes and Flask's configured and default provider claims. The resulting explanation opens the correct evidence on each side. Source fixtures supply source and integration records. They supply no expected canvas claims to the generator.
2. **Bounded uncertainty.** Exercise the relocated call, guard reversal, and unresolved or changed provider binding. A missing premise limits the claim at that point. The engineer can still inspect supported facts, historical pins, and any recorded rationale. Apply the existing rules for protected and public evidence and atomic publication.
3. **Navigation acceptance.** In the rendered workspace, exercise the same component and handoff before and after, return to the originating context, and inspect the evidence with the keyboard. Use Next.js as a separate hand-traced navigation stress case. Targeted discovery and automatic recovery of the full Next.js path belong to a follow-up decision.

The product scope under consideration is one generated explanation per qualifying merge within the covered patterns. The next decision is whether to approve that narrow journey and its evaluation. Resolve any material experience, architecture, or specification changes before approving an epic. Reuse the pinned V1 foundation where it applies. [S06](#s06)

### Evaluate source coverage, comprehension, and upkeep independently

| Question | Smallest useful evaluation | Evidence to retain |
| --- | --- | --- |
| **Did analysis find and check the decisive facts?** | Have an independent reader record the expected conditions, bindings, outcomes, evidence ranges, and intentionally unresolved statements on both pins before evaluating generated output. Include the two acceptance cases, a held-out qualifying merge, and the controlled variants. Use Next.js to measure how far bounded discovery reaches on one path. | For each expected statement, record whether decisive files were read, the check established the claim, and the UI had the right revision and range. Record unsupported assertions, omissions, and the source budget consumed. |
| **Did the view improve understanding?** | Give engineers matched tasks with order counterbalanced. Compare the linked canvas with compact text using the same checked facts, source links, uncertainty, and rationale. Use the current call view as a separate baseline if testing the additional facts as well as the layout. Ask for an unfamiliar prediction and its decisive source. | Score correct outcome, responsible component, supporting evidence, and calibrated uncertainty against a rubric. Record time to a justified answer and confident errors by task. Report participant and task limits. |
| **Can the explanation stay current?** | Replay successive integrations. Include a relocation, a changed guard with identical call targets, and a binding change with an untouched caller. Preserve the earlier comparison while checking the newer one. | Record automated refresh time, source reads, stale or misattributed claims, stable identities, and maintainer minutes to select, correct, or review evidence. Keep setup effort separate from recurring work. |

Agree on a meaningful comprehension improvement and affordable upkeep before the pilot. If equivalent text performs as well on the handoff task within the precision needed for the decision, prefer the checked explanation in text. If source discovery misses material conditions or the checked output routinely needs repair, narrow the promised patterns and improve discovery or checks before expanding the view. An inconclusive pilot calls for a more informative task comparison. [S08](#s08) · [S09](#s09) · [S10](#s10)

## 7. Limitations and open questions

| Limitation | Effect on conclusion | How to resolve |
| --- | --- | --- |
| Existing Storybook walkthroughs use authored fixtures. The three comparisons have no measured comprehension or intent-recovery result. | The cases specify expected behavior and interaction inputs. User value remains provisional. | Run the matched comparison on real tasks and separate observed performance from preferences. |
| Static facts describe behavior within the inspected path and conditions. Dynamic binding, deployment configuration, and a particular production execution may require different evidence. | Source-supported labels must retain their scope. | Use appropriately pinned configuration, checked binding, or observed execution where the intended claim depends on it. |
| The Next.js path and source set were selected by hand. The new upkeep replay covers only two edits to one TypeScript function. | The evidence supports bounded feasibility and two targeted checks. General discovery, scale, and maintenance cost remain open. | Use held-out merges and replay later changes with fixed budgets and recorded human effort. |

## 8. Sources

Public sources were consulted on November 29, 2026. The report uses the repository's STE-inspired writing guidance. Formal controlled-language compliance was outside the review.

### S01

PTC Onshape, continuously maintained help pages dated November 20, 2026. Locators are the assembly introduction and transcript, the mates introduction, the Isolate component controls, and the exploded-view steps. These document authored assembly structure, relationship constraints, connectivity expansion, and presentation. [Assemblies](https://cad.onshape.com/help/Content/Assembly/assembly.htm) · [Mates](https://cad.onshape.com/help/Content/Assembly/mates.htm) · [Isolate](https://cad.onshape.com/help/Content/View/isolate.htm) · [Exploded Views](https://cad.onshape.com/help/Content/Assembly/exploded_views.htm)

### S02

MathWorks, Simulink R2026b help. Locators are Navigate Down in Canvas, Trace Port Usage, and the Variant Subsystem description and control and activation sections. These document navigation, interface tracing, and modeled variants. [Navigate Model Hierarchy](https://www.mathworks.com/help/simulink/ug/navigate-model-hierarchies.html) · [Component Interface View](https://www.mathworks.com/help/simulink/slref/componentinterfaceview.html) · [Variant Subsystem](https://www.mathworks.com/help/simulink/slref/variantsubsystem.html)

### S03

ISO, IEC, and IEEE, *Software, systems and enterprise — Architecture description*, ISO/IEC/IEEE 42010:2022, edition 2, November 2022. The official abstract states the subject and exclusions. [ISO catalogue](https://www.iso.org/standard/74393.html)

### S04

Simon Brown, *The C4 model for visualising software architecture*, live documentation, Static structure diagrams and Dynamic diagram. NIST, *Modeling Production in a Circular Economy*, live public demonstration, How To Navigate and Activity-in-Diagram pages. The constructs inform view selection and decomposition. The [earlier Narys standards review](2026-11-29-source-backed-architecture-views.md#3-standards-and-authoritative-guidance) covers the related NASA, UML, SysML, IDEF0, and exchange standards. [C4 views](https://c4model.com/diagrams) · [C4 dynamic diagram](https://c4model.com/diagrams/dynamic) · [NIST navigation](https://pages.nist.gov/circular-economy-manufacturing-models/instructions.html)

### S05

Narys research, November 29, 2026, architecture views and pinned merge feasibility. Section 4 of the replay report gives the full revision pairs for Narys #5, Flask #4692, and Next.js #81088, exact source locators, method, and case counts. The Flask reference supplies the before response construction and after configuration, binding, and serialization. [Architecture views](2026-11-29-source-backed-architecture-views.md) · [Pinned merge feasibility](2026-11-29-pinned-merge-view-feasibility.md#4-findings) · [Flask reference](2026-11-27-flask-merge-reference-case.md#4-findings-and-expected-canvas) · [Local walkthrough stories](../design/prototypes/canvas-storybook/src/SourceWalkthrough.stories.tsx)

### S06

Narys, V1 approved scope and evidence rules. Relevant locators are SPEC-006–010, SPEC-014–016, SPEC-020–024, ADR-0019 and ADR-0020, and the design baseline's approved scope and production considerations. The design baseline pins revision `61111d539ef99a54add32233229e1098528c0600`. These records own the applicable guarantees and design foundation. [Product objective](../requirements/product.md#4-first-principles-analysis) · [Design baseline](../approvals/v1-design-baseline.md) · [Specification](../../SPEC.md#3-observable-behavior) · [Pinned evidence decision](../adr/adr-0019-revision-bound-evidence.md) · [Bounded checks decision](../adr/adr-0020-first-slice-source-checks.md)

### S07

Narys, local controlled replay on November 29, 2026, with `IntegrationSourceChecker.compare` and `CheckedSourceMap` at `f262cd016389982f9e8426c2d16a8650f1e5fce7`. The runtime and worker came from `f072516b7548543578fec7687c068dd9914e998c`. See the reproduction procedure and observed results above. [Checker](../../apps/narys/src/feature/architecture/infrastructure/analysis/integration-source-checker.ts) · [Claim mapping](../../apps/narys/src/feature/architecture/infrastructure/analysis/checked-source-map.ts) · [Pinned dispatch and guard](https://github.com/matejpalenik/narys/blob/f072516b7548543578fec7687c068dd9914e998c/apps/narys/src/feature/architecture/infrastructure/runtime/analysis-worker-runtime.ts#L72-L85)

### S08

Jonathan Sillito, Gail C. Murphy, and Kris De Volder, *Questions Programmers Ask During Software Evolution Tasks*, FSE 2006, sections 3–4. Two qualitative studies document questions developers ask and why individual relationships can be insufficient to answer them. [Paper](https://www.cs.ubc.ca/~murphy/papers/other/asking-answering-fse06.pdf)

### S09

Gail C. Murphy and David Notkin, *Reengineering with Reflexion Models: A Case Study*, IEEE Computer, August 1997, Figure 2 and Lessons Learned. The practitioner used a manually refined source mapping on roughly 1.2 million lines of C and relied on text for most detailed exploration. This is an industrial example with a human mapping and a single practitioner. [Publication record](https://www.cs.ubc.ca/~murphy/papers/rm/computer.html) · [Paper](https://www.cs.ubc.ca/~murphy/papers/rm/rm-case-study.pdf)

### S10

Erik Arisholm, Lionel C. Briand, Siw Elisabeth Hove, and Yvan Labiche, *The Impact of UML Documentation on Software Maintenance: An Experimental Evaluation*, IEEE Transactions on Software Engineering, June 2006, sections 3.1 and 6. Two controlled student experiments tested code maintenance with and without UML documentation and counted diagram updates. Their task-specific findings motivate measuring total upkeep. [Paper](https://web-backend.simula.no/sites/default/files/publications/Arisholm.2006.3.pdf)

### S11

Vercel, Next.js #81088, merged July 31, 2025. The PR supplies recorded intent. The landed comparison and pinned code establish mode selection, request dispatch, and the navigation consumer for the selected path. [PR and rationale](https://github.com/vercel/next.js/pull/81088) · [Exact comparison](https://github.com/vercel/next.js/compare/4b0f74651e0d2b1b939fac8705c8122c292e0afc...1c5f64b99329b88638b27c14b3984a74450724ea) · [Flag conditions](https://github.com/vercel/next.js/blob/1c5f64b99329b88638b27c14b3984a74450724ea/packages/next/src/client/app-dir/link.tsx#L747-L783) · [Server dispatch](https://github.com/vercel/next.js/blob/1c5f64b99329b88638b27c14b3984a74450724ea/packages/next/src/server/app-render/app-render.tsx#L1823-L1830) · [Navigation consumer](https://github.com/vercel/next.js/blob/1c5f64b99329b88638b27c14b3984a74450724ea/packages/next/src/client/components/segment-cache-impl/navigation.ts#L177-L202)
