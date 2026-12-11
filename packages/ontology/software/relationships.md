# Software relationships

## Source-defined workflows

A workflow definition identifies a source-backed scope, objective, and one or more entry steps. A step refers to existing behavior at a verified occurrence. The same callable can participate at different occurrences under distinct step IDs.

A transition refers to two steps of the same workflow and identifies the source mechanism and its witness. An invocation cites its call site and applicable target binding. A local transition cites its canonical control-flow transition. A durable progression cites a specialist static handoff. Conditions retain source evidence. Branches, parallel transitions, and cycles can coexist within the workflow.

The component participation predicate expresses a contribution across ownership boundaries. Structural ownership continues to use the composition predicate. The semantic description field captures evidence-backed meaning independently of the display name.

Containment, control flow, contract, dependency, semantic claims and provenance remain distinct. Properties inherited from existing modules retain their original definitions and signatures.

| Property | Domain | Range | Definition | Origin |
|---|---|---|---|---|
| is in callable | Behavior path | Callable | Identifies the callable containing the source actions described by a behavior path segment. | Preserved |
| checks operation input | Guard condition | Operation input | Identifies an operation input used to evaluate a guard condition. | Preserved |
| requires guard true | Behavior path | Guard condition | Identifies a guard predicate whose true result is required for the selected path segment under the supported conditions. | Preserved |
| requires guard false | Behavior path | Guard condition | Identifies a guard predicate whose false result is required for the selected path segment under the supported conditions. | Preserved |
| has leading call site | Behavior path | Call site | Identifies the first relevant call site within the selected behavior path segment. | Preserved |
| continues with behavior path | Behavior path | Behavior path | Links a selected behavior path segment to its immediate source-supported continuation for that trace. | Preserved |
| has call site caller | Call site | Callable | Identifies the callable in whose source body a call site occurs. | Preserved |
| has call target reference | Call site | Written call target reference | Identifies the designation of the target as written at the call site. | Preserved |
| has selected call binding | Behavior path | Target binding | Identifies a supported target binding for the segment's leading call in the selected context. | Preserved |
| binding has reference | Target binding | Written callable reference | Identifies the written designation for which this binding was established. | Preserved |
| binding has callable | Target binding | Callable | Identifies the callable supported by this binding at its recorded resolution level. | Preserved |
| reaches declared outcome | Behavior path | Declared outcome | Identifies the source-declared outcome reachable along the selected behavior path segment under its applicable conditions. | Preserved |
| has source evidence | Unrestricted | Source span | Identifies a pinned source span used to support a recorded element or relationship occurrence. | Preserved |
| is at source revision | Source span | Source revision | Identifies the exact repository revision to which the source span belongs. | Preserved |
| has input name | Operation input | Literal or unrestricted | Source-supported name of the operation input in its applicable context. | Preserved |
| has guard expression | Guard condition | Literal or unrestricted | Predicate expression or declaration supported by the guard source. | Preserved |
| has callable name | Callable | Literal or unrestricted | Source-supported display name of the callable where available. | Preserved |
| has written reference text | Written callable reference | Literal or unrestricted | Target designation as written in the applicable source occurrence. | Preserved |
| has binding level | Target binding | Literal or unrestricted | Level of resolution supported for the binding's callable target. | Preserved |
| has repository identifier | Source revision | Literal or unrestricted | Repository identifier that scopes the checked revision. | Preserved |
| has revision identifier | Source revision | Literal or unrestricted | Immutable repository revision identifier used for the evidence. | Preserved |
| has source path | Source span | Literal or unrestricted | Path in the source revision for the cited span. | Preserved |
| has start line | Source span | Literal or unrestricted | Starting source line of the cited span. | Preserved |
| has end line | Source span | Literal or unrestricted | Ending source line of the cited span. | Preserved |
| is written in module | Written module reference | Source module | Identifies the source module in which the import or re-export binding is written. | Preserved |
| assesses module reference | Module reference resolution | Written module reference | Identifies the written binding whose target the finding checks in the selected application. | Preserved |
| has located module | Module reference resolution | Source module | Identifies the immediate module that the checked source establishes for the written specifier. | Preserved |
| continues with resolution | Module reference resolution | Module reference resolution | Identifies the next checked binding in a supported path through the immediate module. | Preserved |
| has module specifier | Written module reference | Literal or unrestricted | Records the module specifier in the written import or re-export. | Preserved |
| has written local name | Written module reference | Literal or unrestricted | Records the name introduced by an import or exposed by a re-export in the issuing module. | Preserved |
| has referenced export name | Written module reference | Literal or unrestricted | Records the export name requested by the written binding from the referenced module. | Preserved |
| has module reference kind | Written module reference | Literal or unrestricted | Records whether the written reference occurs in an import or a re-export. | Preserved |
| has module reference usage | Written module reference | Literal or unrestricted | Records the supported use of the binding as a value or its explicit restriction to type use. | Preserved |
| has module resolution outcome | Module reference resolution | Literal or unrestricted | Records whether the finding establishes the referenced export at the immediate module hop. | Preserved |
| has descriptive name | Unrestricted | xsd:string | Source name or evidence-backed descriptive name, not identity. | New |
| has structural part | Structure | Structure | Source-supported structural composition, not a dependency, deployment or canvas placement. | New |
| declares structural element | Module | Structure | Identifies an element declared by a source module. | New |
| depends on structural element | Structure | Structure | Source-supported structural dependency; does not imply a call or execution order. | New |
| exposes operation | Structure | Operation | Identifies an operation made available by a source-supported structural element. | New |
| is implemented by callable | Operation | Callable | Links a source-described operation to an applicable implementation when established. | New |
| has operation input | Operation | Input | Identifies source-described input of an operation. | New |
| has declared outcome | Operation | Outcome | Identifies a possible declared operation outcome. | New |
| has callable input | Callable | Input | Identifies a parameter or other source-described input of a callable. | New |
| has callable outcome | Callable | Outcome | Identifies a source-described outcome of a callable. | New |
| has callable kind | Callable | xsd:string | Source-language kind of the callable, not its architectural role. | New |
| has declared input type | Input | Type | Identifies the source-supported type declaration of an input. | New |
| declares data field | Type | Field | Identifies a member of a declared type or data shape. | New |
| has body | Callable | Region | Identifies the root executable region of a callable when source is available. | New |
| contains behavior | Behavior | Behavior | Identifies a directly nested behavior occurrence, including expression-level occurrences inside actions. Containment is distinct from control flow. | New |
| has source order | Behavior | xsd:integer | One-based ordering among direct executable children in their source representation; not execution order. | New |
| has flow owner | Unrestricted | Callable | Identifies the callable whose behavior graph contains this occurrence, point or transition. | New |
| has control point | Region | Point | Identifies a synthetic point grounded in the region. | New |
| has control point kind | Point | xsd:string | Identifies the modeled boundary or dispatch point. | New |
| has flow source | Transition | FlowNode | Identifies the source endpoint of a possible control-flow transfer. | New |
| has flow target | Transition | FlowNode | Identifies the destination endpoint of a possible control-flow transfer. | New |
| has flow kind | Transition | xsd:string | Classifies how control transfers between the endpoints. | New |
| has flow guard | Unrestricted | Guard | Identifies the predicate conditioning this transition or structured region. | New |
| has case expression | Unrestricted | xsd:string | Written case or pattern expression for the applicable alternative. | New |
| has branch kind | Branch | xsd:string | Identifies the alternative represented by the branch region. | New |
| has loop kind | Loop | xsd:string | Identifies loop evaluation semantics, not business purpose. | New |
| has iteration source | Iteration | xsd:string | Written expression supplying the elements or iterator. | New |
| has protected region | ExceptionBoundary | Region | Identifies the protected region within an exception boundary. | New |
| has catch clause | ExceptionBoundary | Catch | Identifies a catch clause within an exception boundary. | New |
| has finally clause | ExceptionBoundary | Finally | Identifies the cleanup clause within an exception boundary. | New |
| has pending completion | Transition | xsd:string | Qualifies a cleanup entry or resumption edge with the continuation context; pair within the same boundary and context. | New |
| has cleanup boundary | Transition | ExceptionBoundary | Identifies the exception boundary whose pending completion is represented on a cleanup transition. | New |
| has pending completion kind | Transition | xsd:string | Identifies the reason for the pending completion carried through cleanup. | New |
| has written expression | Unrestricted | xsd:string | Written expression relevant to the modeled occurrence, not an inferred runtime value. | New |
| has start column | Span | xsd:integer | Optional one-based inclusive start column of an exact source span. | New |
| has end column | Span | xsd:integer | Optional one-based inclusive end column of an exact source span. | New |
| has applicable call binding | Invocation | Binding | Links a call site to a source-supported binding; target is not necessarily a concrete implementation. | New |
| has claim subject | Unrestricted | Unrestricted | Identifies the source-defined element, operation or behavior interpreted by a claim. | New |
| has semantic role | RoleClaim | Role | Identifies a named role in the controlled vocabulary. | New |
| has effect kind | Effect | xsd:string | Named effect classification, defined by the applicable ontology; not a control-flow edge. | New |
| has effect target | Effect | Unrestricted | Identifies the source-supported target of a possible effect. | New |
| has claim basis | Unrestricted | xsd:string | Distinguishes source-supported interpretation from inferred interpretation; does not certify runtime truth. | New |
| groups behavior | Group | Behavior | Identifies existing behavior elements summarized by a group; does not transfer containment. | New |
| has group region | Group | Region | Identifies the common source region within which a group is interpreted. | New |
| has gap subject | Gap | Unrestricted | Identifies the subject whose analysis is incomplete. | New |
| has gap reason | Gap | xsd:string | Describes the specific unresolved or unanalysed fact. | New |
