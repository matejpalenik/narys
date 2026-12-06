# Software glossary

Approved vocabulary. Existing definitions are reused verbatim. See `taxonomy.md` for class hierarchy.

| Term | Definition | Dimension | Origin |
|---|---|---|---|
| Software structural element | Identifiable constituent of a software system or its source-defined design. | Structure | New |
| Software system | Software under examination with an explicit system boundary. | Structure | New |
| Software application | Source-defined application or independently identifiable application boundary; does not assert a deployment. | Structure | New |
| Software component | Identifiable logical implementation unit with a source-supported responsibility and boundary; not an arbitrary presentation group. | Structure | New |
| Software resource | Identifiable logical resource consumed or provided by software, with an identity supported in the applicable context. | Structure | New |
| Data resource | Software resource that organizes or provides access to data. | Structure | New |
| Source module | Source unit that participates in module resolution at an identified repository revision and path. | Structure | nextjs_app_router |
| Type declaration | Identifiable source declaration of a type or data shape, independent of runtime instances. | Structure | New |
| Class declaration | Source declaration of a class, including its declared member scope. | Structure | New |
| Interface declaration | Source declaration of a type-level interface or contract; not necessarily an externally exposed API. | Structure | New |
| Callable | Identifiable program element that can be invoked in the source model. | Structure | backend |
| Operation | Source-described unit of externally or internally available behavior, with a contract or entry context; may be implemented by one or more callables. | Contract | New |
| Operation input | Source-described data that enters an operation and is accepted, inspected, or used by the behavior under study. | Contract | backend |
| Declared outcome | Possible externally visible operation result described by an interface declaration or implementation path. | Contract | backend |
| Data field | Named member of a declared data shape, not a runtime value or a SQL column by default. | Contract | New |
| Behavior element | Identifiable source occurrence of executable behavior in a particular callable. | Behavior | New |
| Behavior region | Source-supported structured executable region containing behavior elements. | Behavior | New |
| Sequence | Region representing an ordered block of statements or actions; source order does not imply execution of every child. | Behavior | New |
| Loop | Region that may repeat its body under source-defined iteration or termination semantics. | Behavior | New |
| Collection iteration | Loop that traverses elements provided by a source expression or iterator. | Behavior | New |
| Decision | Region that selects between alternatives on the result of a source-defined condition. | Behavior | New |
| Multi-way selection | Region dispatching among alternatives using source-defined cases or patterns, including applicable fallthrough. | Behavior | New |
| Branch region | Region that contains behavior for one alternative of a decision or multi-way selection. | Behavior | New |
| Exception boundary | Region describing protected behavior, applicable handlers and cleanup semantics. | Behavior | New |
| Catch clause | Region handling a matching exception in an exception boundary. | Behavior | New |
| Finally clause | Cleanup region entered according to the source language completion rules; may replace a pending completion. | Behavior | New |
| Control-flow endpoint | Endpoint of an intra-callable control-flow transition, either an action or an explicit synthetic control point. | Behavior | New |
| Action | Source occurrence of an executable action that may be a control-flow endpoint. | Behavior | New |
| Call site | Identifiable source occurrence that expresses an invocation. | Behavior | backend |
| Assignment | Source occurrence that initializes, assigns or updates a binding or storage location. | Behavior | New |
| Evaluation | Source occurrence of expression evaluation relevant to the model, including observable predicate evaluation. | Behavior | New |
| Return | Source occurrence that requests normal completion of a callable with an optional value; cleanup can intervene. | Behavior | New |
| Throw | Source occurrence that raises or propagates an exception; cleanup or handlers can intervene. | Behavior | New |
| Break | Source occurrence that requests exit of the applicable enclosing control structure. | Behavior | New |
| Continue | Source occurrence that requests progression to the next iteration or test of the applicable loop. | Behavior | New |
| Await | Source occurrence that awaits completion according to the source language semantics; not evidence of parallel execution. | Behavior | New |
| Control point | Synthetic boundary or dispatch point in a control-flow graph, grounded in an enclosing source construct; not a source statement. | Behavior | New |
| Control-flow transition | Source-supported possible transfer of control between two endpoints in one callable, with its applicable guard and completion context. | Behavior | New |
| Guard condition | Source-defined predicate whose result controls whether the relevant behavior can reach a call or outcome. | Behavior | backend |
| Behavior path | Source-supported route through the relevant control flow that explains one selected behavior. | Behavior | backend |
| Semantic role | Named reusable classification of purpose or responsibility defined by software or an extension vocabulary. | Semantics | New |
| Semantic role claim | Evidence-backed interpretation that an identified subject has a semantic role in an applicable context. | Semantics | New |
| Effect claim | Evidence-backed claim about a possible action on a target in a given execution context; not a runtime observation. | Semantics | New |
| Behavior group | Evidence-backed analytical grouping of existing behavior occurrences within a callable; does not establish a new executable region. | Semantics | New |
| Written callable reference | Written expression used to designate a callable in a source context. | Evidence | backend |
| Written call target reference | Written callable reference that designates the target of an invocation. | Evidence | backend |
| Target binding | Source-supported correspondence from a written callable reference to a particular callable in the applicable context. | Evidence | backend |
| Source revision | Exact repository source version used as evidence for an analysis. | Evidence | backend |
| Source span | Identified portion of a source file at a particular revision. | Evidence | backend |
| Analysis gap | Explicit description of a relevant unresolved or unanalysed fact about a known subject; absence of a claim is not proof of its negation. | Evidence | New |
| Written module reference | Source occurrence of a static import or re-export binding with a written module specifier and applicable written names. | Evidence | nextjs_app_router |
| Module reference resolution | Finding about what the available source establishes for the target of a written module reference in the checked application and configuration. | Evidence | nextjs_app_router |

Identifiers are recorded in `term-identifiers.json`; OWL identifiers are independent of labels.
