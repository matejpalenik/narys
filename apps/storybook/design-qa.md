# TaskBoard investigation

[Open the Storybook journey](http://127.0.0.1:6006/iframe.html?viewMode=story&id=narys-journeys-taskboard-investigation--change-project-access)

The study starts with a proposed change to `mayEdit`. Follow one of its three callers, expand a choice in the implementation and inspect the SQL associated with the selected table. Back restores the caller, its source, focus and canvas position.

## Visual comparison

- The combined design reference is `~/.codex/generated_images/01a273a0-13ea-7763-8e5e-b729fe50552d/exec-2890e55c-2791-4909-b917-d2daeb019d85.png`. The catalog links to the existing [PATCH save decision](https://www.figma.com/design/cJdCzvYlJVrjKhQux3pw1E/Narys-Design-System?node-id=207-8035).
- The local browser captures are `test-results/taskboard-callers.png`, `test-results/taskboard-switch.png` and `test-results/taskboard-investigation.png`. These local files are outside version control.
- Both the reference and the final Chromium capture measure 1586 × 992 pixels. The viewport was 1586 × 992 CSS pixels. I compared them at one image pixel per CSS pixel, without resizing or masking.
- The matched state uses the light theme with PATCH open, the loop collapsed, the save invocation visible and UPDATE selected for the tasks table.

![PATCH with the save decision and UPDATE source](test-results/taskboard-investigation.png)

### Full view

The implementation keeps the path from the loop through the save decision and both returns visible beside the table inspector. The service group spans about 714 pixels against 728 in the study. The inspector occupies 448 pixels against 458. The 64-pixel header and short hint leave space for the canvas. Coverage limits stay at the foot of the canvas when it moves.

### Focused checks and changes

| Finding                                                                                                 | Change                                                                                                  | Evidence after the change                                                                                                                                                                             |
| ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1. Opening the inspector resized the map and could undo the restored zoom.                             | Restore the saved viewport through the resize and return focus to the selected caller action.           | The browser test changes zoom, opens PATCH, inspects UPDATE and returns to line 69 with the same zoom and focus on Open PATCH.                                                                        |
| P2. The first rendering lacked the condition and a route to the file. The database took too much space. | Show the checked guard, tighten the database column and open the pinned file at the selected statement. | Compared `test-results/journey-before.png` and `test-results/journey-revised.png` with the study. The final image shows the guard, Yes and No exits, `saveAll`, line 38 and the file action together. |
| P2. Caller labels were crowded. Two labels extended beyond 320 pixels.                                  | Separate the method from the operation label and reserve space for the outside route.                   | The new bounds check failed at 368 pixels before the fix. All three labels now fit the 320-pixel preview.                                                                                             |
| P2. Scrolling could stop at the loading message.                                                        | Reveal the selected excerpt when its contents arrive.                                                   | In the narrow preview, the entire UPDATE excerpt and file action are visible. The test checks the code bounds against the inspector.                                                                  |

IBM Plex Sans, Geist Mono, the dotted canvas, action colors, focus rings and icons come from the shared UI. The standard inspector retains the filename, source details and exact SQL text. On a narrow display the inspector stacks below the map. Pan to reach the table and scroll the panel for the remaining detail.

## Verification and limits

- Tested pointer and keyboard navigation, zoom, Back, Escape, Reset, GET, POST, PATCH, COMPLETE, REOPEN, collapsing a selected branch and switching between source files. The final live reload and narrow walkthrough produced no new console errors or warnings.
- All 12 investigation tests passed in Chromium across light and dark themes at 1440 × 900 and 320 × 720. The full Storybook suite passed 1,348 tests in 208 files, including the TaskBoard source and projection checks before the browser tests. Type checking, build and the 263-story catalog check passed.
- The source and projection replay use TaskBoard snapshot `eb557d6d0bb73c20505417f63a511ea68419c6fffafabc2cad38775d4dfb23e2`. Direct callers and static SQL references have distinct evidence. The table lists fixture-wide reads and possible writes. An UPDATE excerpt does not establish that PATCH ran it. Loop coverage remains partial and the simplified canvas hides exceptions.
- No P0, P1 or P2 findings remain. A future study could compare text density at intermediate widths. This review covers the Storybook fixture only.

final result: passed

## Direct callers on the map and on a dedicated page

The [TaskBoard investigation](http://127.0.0.1:6006/?path=/story/narys-journeys-taskboard-investigation--change-project-access) opens with `mayEdit` selected. The [Inventory example](http://127.0.0.1:6006/?path=/story/narys-journeys-direct-callers--inventory) starts from TypeScript alone. Both use the same caller results, architecture components and source inspector.

| Action                              | Observed behavior                                                                                                                                                                 |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Show callers                        | Opens the focused graph. The selected PATCH caller leads to the workflow. Back restores the caller, source and zoom.                                                              |
| Highlight on map                    | Keeps the viewport and expansion state. Backend shows one connection for three calls. Expanding it reveals GET, POST and PATCH at lines 40, 48 and 69. The other components fade. |
| Select a site                       | The inspector can switch between the surrounding decision and the exact call. Opening the focused page carries the selected site with it. Escape clears highlights first.         |
| Inspect the two `canMove` functions | The declaration in `policy.ts` has two callers at three sites. The function in `audit.ts` has only the local caller. Selecting either call from `receive` opens its own excerpt.  |

### Visual comparison and verification

Compared the supplied PATCH screenshot with `test-results/callers-focus.png` at 1586 × 992. Both show the three callers on the left, the target to the right, PATCH selected, 118% zoom and the inspector at the same width. The hint explains that dynamic calls can be missing. The new link below the excerpt selects the invocation alone.

Reviewed `test-results/callers-highlight.png`, `test-results/callers-expanded-dark.png` and `test-results/callers-inventory-highlight.png`. Raised the label layer after finding that connections between expanded groups crossed the file names. At 320 × 720 the inspector scrolls below the canvas. A large graph can extend beyond the viewport. The call site list and Fit canvas remain available.

Exercised pointer and keyboard controls in the running catalog in light and dark themes. All 24 caller and investigation checks passed across the two themes at 1440 × 900 and 320 × 720. The full catalog passed 1,360 checks. The recorded examples use static bindings and verified source excerpts. They do not measure runtime frequency or prove a change will affect a caller.

final result: passed

## Possible reads and writes

[TaskBoard table access](http://127.0.0.1:6006/?path=/story/narys-journeys-taskboard-investigation--table-access) and [Warehouse](http://127.0.0.1:6006/?path=/story/narys-journeys-sql-access--warehouse) use the same table inspector. TaskBoard starts on the architecture map. Warehouse starts with projected statements and tables only. The first selection favors a table with the most known effects. Subsequent selections use the projected identities.

| Action                                                  | Expected result                                                                                                 |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Select the tasks table, then Show statements and UPDATE | The graph selects one statement and its connection. The inspector shows the SQL at database.ts line 38.         |
| Select sessions or project_members                      | The previous source closes. The read opens auth.ts line 10 or 17.                                               |
| Select users or projects                                | No known matches in this snapshot. No statement action appears.                                                 |
| Select stock in Warehouse                               | One read and three possible writes. The database coverage warning stays visible because of an unsupported join. |
| Select zones after inspecting DELETE                    | The DELETE excerpt and file close. Only the known zones read remains.                                           |

Reviewed the light and dark states at 1440 × 900 and 320 × 720 in Chromium. Select the SQL node surface to inspect the statement. Its location stays visible. On a narrow map, each connection label stays next to its source. Choosing a statement reveals its node and excerpt. The grouped rows expose their visible text as their accessible names. Keyboard and pointer checks cover selection, Back, Escape, collapse and focus restoration.

TaskBoard snapshot `874108f2fc36eb167d78238f88773f61390eca41297b70cd81d5bc48c76f5c7b` supersedes the earlier snapshot in this review on identical source bytes. The table and statement facts now come from the analyser. The surrounding TaskBoard architecture still includes authored facts. A statement can be prepared without executing. No connection in this view establishes an HTTP handler's responsibility or a committed change.

## Data access from one workflow

Open [Workflow access](http://127.0.0.1:6006/?path=/story/narys-journeys-taskboard-investigation--workflow-access) to switch entries. From the system map, expand **Backend**, inspect an operation and choose **Show data access**. The same action is available after following a direct caller. **Back to system** restores the expanded component and selection. The separate table view still lists statements across the snapshot.

| Selected entry                                                                                          | Possible reads                   | Possible writes  |
| ------------------------------------------------------------------------------------------------------- | -------------------------------- | ---------------- |
| GET                                                                                                     | project_members, sessions, tasks | None established |
| POST                                                                                                    | project_members, sessions        | INSERT tasks     |
| PATCH                                                                                                   | project_members, sessions, tasks | UPDATE tasks     |
| [Warehouse](http://127.0.0.1:6006/?path=/story/narys-journeys-sql-access--warehouse-workflow) reconcile | stock                            | UPDATE stock     |

Select **tasks UPDATE** to follow PATCH at route.ts line 71, execute at tasks.ts line 88 and saveAll at database.ts line 43. The SQL definition is on line 38. The path shows both save conditions. The verified label applies to the selected excerpt. The analysis still has gaps and does not prove execution or commit.

The light and dark Chromium checks cover pointer and keyboard selection, Escape, Back, switching entries and clearing stale source. At 1440 × 900 the graph includes the entry. At 320 × 720 the heading identifies the entry while the inspector retains the call path. The unsupported Warehouse join displays a limitation. Run `pnpm --filter @narys/storybook verify:sql-access` to compare complete and bounded reads with each recording and to execute the isolated Warehouse example.

The current TaskBoard pin is `2d7c685fda558bf8777d2ffe8d65ce8dc8d6c48bf752b9ae4fa5e2f69dc6c272` on the same six files. The operation labels and architecture remain authored. The Warehouse workflow uses TypeScript extraction without authored architecture or workflow facts.

## Branch navigation

### Node summaries and lineage

Open [Workflow overview](http://127.0.0.1:6006/iframe.html?viewMode=story&id=narys-journeys-taskboard--expand-in-place&args=start:operations) or select **Workflow overview** in [Branch navigation](http://127.0.0.1:6006/iframe.html?viewMode=story&id=narys-journeys-taskboard-investigation--branch-navigation). Check the counts with the pointer and keyboard in both themes.

1. Select **3 decisions** on PATCH. The list contains the handler's decisions. Close the preview and select **1 loop, 1 switch in execute**. Check **Workflow lineage** below **Values**. It starts at PATCH and goes through the call and the loop to the switch. **Reveal on canvas** has keyboard focus and the map stays collapsed.
2. Select **Reveal on canvas**. Check the operation, service, loop and switch. Select **COMPLETE** on the canvas. The title still identifies the switch. Open **Source** for **Complete task** to read the verified excerpt at line 76. Switching to REOPEN clears that source. **Back to preview** restores the map and focus.
3. Open [Project access](http://127.0.0.1:6006/iframe.html?viewMode=story&id=narys-journeys-taskboard-investigation--change-project-access). Select **1 decision** on `resolveSession`. **Token check failed?** has one condition. Select **Reveal on canvas** to see its two arrows. Check that the operation contains the decision once. Only the inspector shows the condition `!token`.
4. Inspect the operation and open **Expression checks**. **Initialize token** and **Return conditional result** each contain two checks. Inspecting either step shows only its checks. Open a check, confirm the step in its lineage and inspect the source. **Back to checks** restores keyboard focus. The map has no action counts or separate nodes for these checks. The `mayEdit` operation has no decision badge. Its expression check opens the membership test on line 19.
5. In [Parcel dispatch](http://127.0.0.1:6006/iframe.html?viewMode=story&id=narys-journeys-branch-navigation--dispatch), select **Workflow overview**. The summary starts at the callable. Check one decision, one switch, three explicit cases and four outcomes including the default. The two cases that share a destination stay separate.

### Local value origins

Compare the [reference states](https://www.figma.com/design/cJdCzvYlJVrjKhQux3pw1E/Narys-Design-System?node-id=259-1816) and [single-step branch](https://www.figma.com/design/cJdCzvYlJVrjKhQux3pw1E/Narys-Design-System?node-id=239-1510) with [Branch navigation](http://127.0.0.1:6006/iframe.html?viewMode=story&id=narys-journeys-taskboard-investigation--branch-navigation).

1. Inspect **Task missing or cannot apply?** and open **Values**. Select **task**. Check the two initializers on lines 62 and 68 and the use on line 69. Open line 68. Escape returns focus to the step.
2. Select **operation.type**. Check the parameter on line 61 and loop on line 67. The field’s last write remains unknown. Escape closes the trace and restores focus. Opening either trace keeps the camera and selected outcome in place.
3. Select **Anything processed and dry run off?**. The invocation stays visible without a disclosure. Open **Values** and select [**processed**](https://www.figma.com/design/cJdCzvYlJVrjKhQux3pw1E/Narys-Design-System?node-id=264-1928). Inspect the declaration on line 64, the increment on line 84, the loop exit on line 67 and the test on line 87. Check that the repeat and exit arrows highlight together. The bypass through `continue` must stay separate. The final count is unknown. With the loop collapsed, select **Show change on canvas**. Check that the increment appears, the decision stays in place and the camera does not move.
4. Open [Parcel dispatch](http://127.0.0.1:6006/iframe.html?viewMode=story&id=narys-journeys-branch-navigation--dispatch). Open **Values** and select **service** to inspect the parameter through the callable. Check keyboard, pointer, narrow layout and both themes.

### Branch paths

Open [Expand in place](http://127.0.0.1:6006/?path=/story/narys-journeys-taskboard--expand-in-place). Expand **Backend**, **Apply task operations**, the service, **For each operation** and **Select operation type**. [TaskBoard branches](http://127.0.0.1:6006/?path=/story/narys-journeys-taskboard-investigation--branch-navigation) opens the system map with the switch already expanded. Select the switch surface to inspect the expression and emphasize its case labels. Use the chevron to hide or reveal case steps without changing the selection.

Open [PATCH save decision](http://127.0.0.1:6006/iframe.html?viewMode=story&id=narys-journeys-taskboard--expand-in-place&args=start:save). On **Anything processed and dry run off?**, the Yes and No arrows stay visible when selecting the decision or a path. The single save call stays visible without a chevron on the decision. Check the expression under **Condition**. Open **Values** to inspect the origins of `processed` and `command.dryRun`. Their runtime values remain unknown.

1. Select **No** on the canvas. The arrow splits into two paths. If `processed > 0` is false, the dry run check is skipped. Otherwise a truthy `command.dryRun` skips the save. Both arrows enter one return. **Source** points to line 91.
2. Select **Yes** to highlight the save call. Open **Source** and check `this.repository.saveAll` on line 88. Use the file link in the header to read the decision on line 87. Switching labels clears the previous excerpt.
3. In [Branch navigation](http://127.0.0.1:6006/iframe.html?viewMode=story&id=narys-journeys-taskboard-investigation--branch-navigation), close the inspector. Expand **Task missing or cannot apply?** and click **Yes** on its arrow. Check that the two paths split beside the decision. Only one evaluates `task.canApply`. Both paths increment the skipped count and continue the loop. Click **No** to highlight the switch. Check **Workflow lineage** and **Source**. The inspector still identifies the decision.
4. Click **REOPEN** to inspect the call at line 79. Pan, zoom and expansion should stay fixed. On a narrow screen, check that the focused control is visible and the lineage wraps within the panel.

Select each label with the pointer and keyboard. Follow the highlighted transitions. Unrelated calls, dependencies and possible writes stay dim. Only the source excerpt carries the verification label.

| Selection                                                                                        | Expected evidence                                                                                                                                                             |
| ------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `execute` at tasks.ts line 69                                                                    | Both skip paths reach `continue`. The No arrow leads to the switch.                                                                                                           |
| `execute` at line 74                                                                             | COMPLETE and REOPEN have separate calls and breaks. **No match** bypasses both. All three reach the call on line 83. The loop coverage limitation remains visible.            |
| `execute` at line 87                                                                             | Only two true guards reach the save call. The other paths reach the same return through different tests.                                                                      |
| POST at route.ts line 50                                                                         | The Yes and No arrows stay visible. The inspector shows the full title condition. Five **Yes** paths reach the 400 response. The one **No** path reaches creation on line 58. |
| [Parcel dispatch](http://127.0.0.1:6006/?path=/story/narys-journeys-branch-navigation--dispatch) | Select **2 cases**. Only `air` falls through. It shares the queue call on line 9 with `express`. Pickup returns and default throws.                                           |
| Create a task on the frontend                                                                    | The negative outcome of **response.ok check failed?** reaches the explicit **Function exit** exit.                                                                                   |
| Parcel reschedule                                                                                | The unsupported loop leaves an inspectable decision, a limitation and no arrows in the incomplete decision test.                                                              |

Use Enter and pointer selection in both themes. Zoom before selecting a case. Change cases and press Escape to clear the path. The zoom, expanded groups and canvas must stay in place. Inspect the shared registration step while COMPLETE is highlighted. The **No match** path must stay inactive. Select the switch directly to inspect its expression. Collapse the enclosing loop to remove the hidden selection.

### Node selection and expansion

Compare [Decision selection](http://127.0.0.1:6006/iframe.html?viewMode=story&id=narys-journeys-taskboard--decision-selection) with [selection in Figma](https://www.figma.com/design/cJdCzvYlJVrjKhQux3pw1E/Narys-Design-System?node-id=233-1285) and [expansion in Figma](https://www.figma.com/design/cJdCzvYlJVrjKhQux3pw1E/Narys-Design-System?node-id=233-1292).

- Select a decision or switch to inspect its condition and highlight its visible outcomes. Keep the existing layout. When Yes and No are visible, omit the outcome count on the node.
- Click a visible branch label or focus it and press Enter or Space. This works from an empty selection and from another branch. The inspector opens on the decision or switch that owns the label.
- A chevron on an edge label reveals distinct paths to the same step. Compare the [examples in Figma](https://www.figma.com/design/cJdCzvYlJVrjKhQux3pw1E/Narys-Design-System?node-id=294-2118). Check that only common steps highlight. Hover or focus a path to see its ordered checks. Select a path to isolate it. Select it again to compare all paths. Select the edge label again or press Escape to collapse the paths. Keep the decision and the camera in place.
- In [the save decision](http://127.0.0.1:6006/iframe.html?viewMode=story&id=narys-journeys-taskboard--expand-in-place&args=start%3Asave), expand **No**. Compare **Nothing processed** with **Dry run enabled**. Only the first skips the dry run check. Tab to each caption to inspect its exact checks. Compare [the editable save decision](https://www.figma.com/design/cJdCzvYlJVrjKhQux3pw1E/Narys-Design-System?node-id=307-2124) and [the loop](https://www.figma.com/design/cJdCzvYlJVrjKhQux3pw1E/Narys-Design-System?node-id=243-1704).
- [The batch release test](fixtures/projection/path-labels.test.ts) extracts a second repository without an architecture map. It checks both reads and the labels on the shared return. Missing or stale interpretations must leave the exact checks available.
- Compare [the collapsed branch in Figma](https://www.figma.com/design/cJdCzvYlJVrjKhQux3pw1E/Narys-Design-System?node-id=329-809) with **Increment skipped · Continue**. Expand the decision. Check that the increment leads to the transfer and the transfer points back to the loop entry. The [node label tests](fixtures/projection/node-labels.test.ts) also check reversed steps, a different field name, unrelated conditions, stale evidence and locally defined response constructors.
- Show a destination in **Source** only when the paths agree on it. A connection without an associated branch highlights its two endpoints.
- Show a node chevron only when it reveals hidden nodes or replaces a group with multiple steps. Show a single branch step directly. A collapsed switch keeps its case summary. Its inspector explains how to reveal the steps on the canvas.

Compare the [expandable node](http://127.0.0.1:6006/iframe.html?viewMode=story&id=narys-components-architecture-node--expandable) with the [Figma node states](https://www.figma.com/design/cJdCzvYlJVrjKhQux3pw1E/Narys-Design-System?node-id=117-536) in both themes. Select the title, padding or empty space. The node stays collapsed and its inspector opens when available. The 16 px chevron has a transparent 44 × 44 px target at the top right. Tab to it and press Enter to expand. Press Space to collapse. When the node widens, the chevron follows its right edge. The header origin and camera stay in place. Leaves have no chevron.

In [inline expansion](http://127.0.0.1:6006/iframe.html?viewMode=story&id=narys-components-architecture-group--inline-expansion), select a child and collapse its parent. Selection returns to the visible parent. On the workflow canvas, check that a summary link still opens its preview independently.

Select a branch and inspect a step. Drag the canvas and zoom. The selection must stay active. Click the empty canvas. The inspector closes and the highlights clear. The expanded nodes, pan and zoom stay in place.

### Camera during expansion

On the system map, expand Backend and check that its header stays in place. Zoom and pan, then expand and collapse an operation with the pointer and Enter. Repeat on the switch with its inspector open. The canvas must keep both its pan and zoom through the inspector resize. The diagram can grow beyond the screen. **Fit canvas** shows the whole diagram and **Reset** restores the starting view. Keyboard navigation can still bring an off-screen control into view.

### Compact workflow inspector

The [current Storybook walkthrough in Figma](https://www.figma.com/design/cJdCzvYlJVrjKhQux3pw1E/Narys-Design-System?node-id=294-2118) compares both branches of a decision with a switch that has two cases leading to one call. The titles come from the same projection rules in both repositories. Select **Select service** and compare it with `switch (service)` on line 6. The **Call queue** node and its source on line 9 stay the same when you reveal both cases.

[Open the save decision](http://127.0.0.1:6006/iframe.html?viewMode=story&id=narys-journeys-taskboard--expand-in-place&args=start:save) and compare it with the [editable save decision](https://www.figma.com/design/cJdCzvYlJVrjKhQux3pw1E/Narys-Design-System?node-id=239-1510) and [value traces](https://www.figma.com/design/cJdCzvYlJVrjKhQux3pw1E/Narys-Design-System?node-id=259-1816) in Figma.

- Keep one header for the selected node. Show its kind, file link, close control and title. Keep the condition or switch expression readable above the sections.
- Keep branch controls on the canvas. Selecting an arrow label must highlight the path without adding a list of outcomes, steps or exceptions to the inspector. Escape clears the path first and retains the selected decision.
- Start **Values** closed. Opening it reveals the reference buttons. Choosing one shows its trace directly below the buttons. Switching references preserves the selected path. Closing the section clears the trace and its highlights.
- Keep **Workflow lineage** and **Source** in that order. Omit sections without applicable evidence. On simple actions and loops, open **Source** immediately. Keep coverage limits visible. Apply **Verified excerpt** only to the selected source.
- In the trace, open `processed++`. Escape returns to the visible increment row. A second Escape returns to the value button. The camera and selected path must stay in place.

Run `pnpm --filter @narys/storybook test:storybook` for desktop and narrow checks in both themes. **Inspector Sections** checks order, path selection and camera stability. **Branch Evidence** checks the selected source and confirms that the projection retains evaluation steps and possible exceptions. **Mutable Value** checks keyboard focus and the increment. Parcel dispatch exercises the shared controls on a second fixture.

<details>
<summary>Earlier inspector studies with an Outcomes section</summary>

These captures and checks document the earlier designs. Use the editable examples and checks above for the current inspector.

#### Visual comparison and checks

The [local comparison](test-results/inspector-compact-comparison.png) places the approved concept on the left and the rendered inspector on the right. The reference is `~/.codex/generated_images/01a273a0-13ea-7763-8e5e-b729fe50552d/exec-43e5d08f-a00e-4c49-ad52-3b54d943056b.png`. Both images use the same 372-pixel width. The [full view](test-results/inspector-compact-canvas.png) shows the inspector beside the selected decision at 1240 × 920. These screenshots are local review files.

The title uses 18-pixel type. The 14-pixel section headings share 40-pixel rows with aligned icons, counts and chevrons. The muted condition background separates code from navigation. Small source locations align on the right. The 372 × 856 panel fits both outcomes, the four trace steps and the full coverage note. The Outcomes button stayed at y = 211 pixels while switching between `processed` and `command.dryRun`. The canvas transform stayed the same.

At 320 × 720, the inspector scrolls vertically within the bottom sheet. The content width matched the 320-pixel panel in dark mode. Escape initially left the increment row 25 pixels above the top edge. After restoring the row to view, the [focused row](test-results/inspector-compact-focus.png) starts 9 pixels below the edge. The browser reported no errors during the clean reload and keyboard check.

Run `pnpm --filter @narys/storybook test:storybook` for the light and dark desktop and narrow checks. **Inspector Sections** checks the default order, canvas state and path selection. **Mutable Value** checks keyboard return and the increment. **Node Surface** checks the loop and the single-statement action. Parcel dispatch exercises the same controls on a second fixture.

In [Parcel dispatch](http://127.0.0.1:6006/iframe.html?viewMode=story&id=narys-journeys-branch-navigation--dispatch), all four switch outcomes stay visible with the parameter trace open at 1100 × 800. Selecting the parameter opens its verified declaration. Pressing Escape twice returns focus to `service`. The two journeys use the same section components and the existing projection evidence.

The UI and Storybook typechecks passed. The Storybook build matched 272 visible stories to the catalog. The Figma Code Connect dry run, repository boundaries, lint and formatting checks passed. The build reported warnings about large bundles, client directives and a deprecated Node API. This review covers the Storybook journey. The production application has no new inspector integration.

The projection parity test exceeded its 15-second limit once during a parallel run. It passed alone in 2.8 seconds. The complete rerun with `pnpm --filter @narys/storybook test:storybook --maxWorkers=2` passed all 1,516 tests in 220 files with the original timeouts.

final result: passed

## From an outcome to the exact operation

Open the [save decision](http://127.0.0.1:6006/iframe.html?viewMode=story&id=narys-journeys-taskboard--expand-in-place&args=start:save) and select **Yes**. The [Figma walkthrough](https://www.figma.com/design/cJdCzvYlJVrjKhQux3pw1E/Narys-Design-System?node-id=279-1989) shows four captures of the same selection in Storybook.

1. Follow the numbered actions. The selected path collects values, calls the save method and waits for it, then returns counts and dry-run status. Expand **Both checks must be true** to inspect the required results. Calls used to evaluate a condition belong in the execution details.
2. Open **Error handling**. The nine possible transfers here all leave the function through its exceptional exit. Six start before the save call, two at the call and its await, and one while building the result. The groups list alternative points of failure. Static analysis cannot establish whether a failure occurred or a write committed.
3. Choose **Show execution details**. Each of the 11 rows names the operation and displays the relevant expression. Compare the property read in row 5 with the invocation in row 6.
4. Open both rows. Their excerpts on line 88 must distinguish `changedTasks.values` from `changedTasks.values()`. **Source** gives the location once. Escape returns focus to the selected operation. Choose **Back to steps**. The selected outcome and canvas position must stay fixed.

The inspector uses the existing branch transitions and verified source bindings. It combines a call and its immediate await only when they refer to the same expression. It shows the three stages when a single awaited call and a shared exceptional exit support that grouping. Other paths retain their individual destinations. A repository without descriptive names gets general action labels. The controls also apply to [Parcel dispatch](http://127.0.0.1:6006/iframe.html?viewMode=story&id=narys-journeys-branch-navigation--dispatch), including case fallthrough and break.

### Visual review

The [comparison](test-results/outcome-steps-comparison.png) pairs each concept with the Storybook rendering at 372 pixels wide. The [full canvas](test-results/outcome-steps-canvas.png) measures 1360 × 1052. The 408-pixel inspector keeps the checks, three actions, error summary, remaining outcome and lower sections visible. The detailed view keeps the operation name above the code. Long calls wrap at argument boundaries. The path count and **All outcomes** remain available. Technical details can scroll within the inspector.

At 320 × 720, the last check initially exceeded the visible panel by 14 pixels. Increasing the space reserved below the active outcome kept both checks visible. In the [dark keyboard check](test-results/outcome-steps-narrow-focus.png), Escape restored the call row 9 pixels below the top edge. The panel had no horizontal overflow. The viewport transform stayed fixed at both tested sizes.

### Verification

`pnpm --filter @narys/storybook test:storybook --maxWorkers=2` passed 1,520 tests in 220 files, including the projection replays and interaction checks in light and dark themes. **Outcome Steps** verifies the three actions, the eleven operations, exact source selection and the three error groups. **Direct Branch Labels** checks that a condition call stays out of the subsequent actions. **Follow Dispatch** checks that the case fallthrough and break remain inspectable.

The Storybook typecheck and build passed. The catalog check matched 272 visible stories to the Figma inventory. The build retained warnings about bundle size, client directives and a deprecated Node API. Repository lint and boundary tasks passed from cache. Prettier passed for the repository targets and the changed Storybook files. This change uses the current projection output in Storybook. The production application and SIR contracts are unchanged.

final result: passed

</details>
