import { composeStory, setProjectAnnotations } from "@storybook/react-vite";
import { within } from "storybook/test";
import { expect, test } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import preview from "../../.storybook/preview";
import type { ExpandableState } from "@narys/ui/legacy/workspace/repository-canvas/expandable-flow";
import repositoryMeta from "./Components/RepositoryLocalization.stories";
import { workflow } from "./component-fixtures";
import { canvasControlOverflows } from "./component-geometry";

setProjectAnnotations(preview);
const repository = composeStory({ args: { dragFromCard: true } }, repositoryMeta);

test("highlighting components preserves the canvas pan and zoom", async () => {
  await page.viewport(1280, 800);
  await repository.run();
  const canvas = within(document.body);
  const graphElement = canvas.getByRole("region", { name: "Algorithm control flow" });
  const graph = within(graphElement);
  const viewport = graphElement.querySelector<HTMLElement>(".react-flow__viewport");
  if (!viewport) throw new Error("Missing canvas viewport");

  await userEvent.click(graph.getByRole("button", { name: "Fit control flow" }));
  const fitted = viewport.style.transform;
  await userEvent.click(graph.getByRole("button", { name: "Zoom In" }));
  await expect.poll(() => viewport.style.transform).not.toBe(fitted);
  const zoomed = viewport.style.transform;
  await userEvent.click(graph.getByRole("button", { name: "Pan canvas" }));
  const panControls = within(canvas.getByRole("dialog", { name: "Pan canvas" }));
  await userEvent.click(panControls.getByRole("button", { name: "Pan right" }));
  await userEvent.keyboard("{Escape}");
  const positioned = viewport.style.transform;
  expect(positioned).not.toBe(zoomed);

  const server = graph.getByRole("button", { name: "Focus Next.js App Router Narys web server on canvas" });
  await userEvent.click(server);
  await expect.element(server).toHaveAttribute("aria-pressed", "true");
  expect(viewport.style.transform).toBe(positioned);

  const worker = graph.getByRole("button", { name: "Focus Background Node.js process Analysis worker on canvas" });
  await userEvent.click(worker);
  await expect.element(worker).toHaveAttribute("aria-pressed", "true");
  expect(viewport.style.transform).toBe(positioned);

  await userEvent.click(graph.getByRole("button", { name: "Clear focus" }));
  await expect.element(worker).toHaveAttribute("aria-pressed", "false");
  expect(viewport.style.transform).toBe(positioned);
});

test("opening and closing the source inspector preserves the canvas viewport", async () => {
  await page.viewport(1280, 800);
  await repository.run();
  const canvas = within(document.body);
  const graphElement = canvas.getByRole("region", { name: "Algorithm control flow" });
  const graph = within(graphElement);
  const viewport = graphElement.querySelector<HTMLElement>(".react-flow__viewport");
  if (!viewport) throw new Error("Missing canvas viewport");

  await userEvent.click(graph.getByRole("button", { name: "Fit control flow" }));
  await userEvent.click(graph.getByRole("button", { name: "Zoom Out" }));
  const position = viewport.style.transform;
  const source = graph.getByRole("button", { name: "Inspect GitHub" });
  await userEvent.click(source);
  const inspector = canvas.getByRole("complementary", { name: "GitHub" });
  await expect.element(within(inspector).getByRole("heading", { name: "GitHub" })).toHaveFocus();
  expect(viewport.style.transform).toBe(position);
  expect(source.getBoundingClientRect().left).toBeGreaterThan(graphElement.getBoundingClientRect().right);

  await userEvent.keyboard("{Escape}");
  await expect.element(inspector).not.toBeInTheDocument();
  await expect.element(source).toHaveFocus();
  expect(viewport.style.transform).toBe(position);

  await userEvent.click(source);
  await userEvent.click(graph.getByRole("button", { name: "Pan canvas" }));
  const pan = within(canvas.getByRole("dialog", { name: "Pan canvas" }));
  await userEvent.click(pan.getByRole("button", { name: "Pan right" }));
  await userEvent.keyboard("{Escape}");
  const panned = viewport.style.transform;
  expect(panned).not.toBe(position);
  await userEvent.click(canvas.getByRole("button", { name: "Close inspector" }));
  await expect.element(source).toHaveFocus();
  expect(viewport.style.transform).toBe(panned);
});

test("dragging a card body moves it while click and expansion remain separate", async () => {
  await page.viewport(1280, 800);
  await repository.run();
  const graph = within(within(document.body).getByRole("region", { name: "Algorithm control flow" }));
  await userEvent.click(graph.getByRole("button", { name: "Fit control flow" }));
  const worker = graph.getByRole("button", { name: "Focus Background Node.js process Analysis worker on canvas" });
  const workerNode = worker.closest<HTMLElement>(".react-flow__node")!;
  const initialPosition = workerNode.style.transform;
  await userEvent.dragAndDrop(worker, worker, { sourcePosition: { x: 16, y: 12 }, targetPosition: { x: 66, y: 12 }, steps: 8 });
  expect(workerNode.style.transform).not.toBe(initialPosition);
  await expect.element(worker).toHaveAttribute("aria-pressed", "false");

  const expand = graph.getByRole("button", { name: "Expand Analysis worker" });
  const inspect = graph.getByRole("button", { name: "Inspect Analysis worker" });
  const expandBounds = expand.getBoundingClientRect();
  const inspectBounds = inspect.getBoundingClientRect();
  expect(expandBounds.right).toBeCloseTo(worker.getBoundingClientRect().left);
  expect(expandBounds.height).toBeCloseTo(inspectBounds.height);
  expect(expandBounds.width).toBeCloseTo(inspectBounds.width);
  expect(getComputedStyle(expand).borderInlineEndWidth).toBe("1px");
  await userEvent.click(expand, { position: { x: expandBounds.width / 2, y: expandBounds.height - 3 } });
  await expect.element(expand).toHaveAttribute("aria-expanded", "true");
  await expect.element(worker).toHaveAttribute("aria-description", "Use the arrow keys to move this group and its contents.");
  expect(worker.closest("[data-group-header]")).not.toBeNull();
  const child = graph.getByRole("button", { name: "Focus Worker invocation Dispatch due work on canvas" });
  const childNode = child.closest<HTMLElement>(".react-flow__node")!;
  const region = workerNode.closest(".react-flow__nodes")?.querySelector('[data-id="expanded-worker"] [data-flow-region]');
  if (!region) throw new Error("Missing worker group frame");
  const headerBeforeDrag = workerNode.getBoundingClientRect();
  const regionBeforeDrag = region.getBoundingClientRect();
  const childBeforeDrag = childNode.getBoundingClientRect();
  expect(headerBeforeDrag.top).toBeCloseTo(regionBeforeDrag.top);
  expect(headerBeforeDrag.left).toBeCloseTo(regionBeforeDrag.left);
  expect(headerBeforeDrag.width).toBeCloseTo(regionBeforeDrag.width);
  await userEvent.dragAndDrop(worker, worker, { sourcePosition: { x: 16, y: 12 }, targetPosition: { x: 46, y: 12 }, steps: 8 });
  const regionAfterDrag = region.getBoundingClientRect();
  const headerAfterDrag = workerNode.getBoundingClientRect();
  expect(regionAfterDrag.left).toBeGreaterThan(regionBeforeDrag.left);
  expect(headerAfterDrag.left).toBeCloseTo(regionAfterDrag.left);
  expect(headerAfterDrag.top).toBeCloseTo(regionAfterDrag.top);
  expect(childNode.getBoundingClientRect().left - regionAfterDrag.left).toBeCloseTo(childBeforeDrag.left - regionBeforeDrag.left);
  await userEvent.click(expand);
  await expect.element(expand).toHaveAttribute("aria-expanded", "false");
  expect(worker.closest("[data-group-header]")).toBeNull();

  await userEvent.click(worker);
  await expect.element(worker).toHaveAttribute("aria-pressed", "true");
  const beforeKeyboardMove = workerNode.style.transform;
  await userEvent.keyboard("{ArrowDown}");
  expect(workerNode.style.transform).not.toBe(beforeKeyboardMove);

  await userEvent.click(graph.getByRole("button", { name: "Clear focus" }));
  await userEvent.click(graph.getByRole("button", { name: "Fit control flow" }));
  const leaf = graph.getByRole("button", { name: /Focus .*Workspace view contract on canvas/ });
  const leafNode = leaf.closest<HTMLElement>(".react-flow__node")!;
  const leafPosition = leafNode.style.transform;
  await userEvent.dragAndDrop(leaf, leaf, { sourcePosition: { x: 16, y: 12 }, targetPosition: { x: 66, y: 12 }, steps: 8 });
  expect(leafNode.style.transform).not.toBe(leafPosition);
  await expect.element(leaf).toHaveAttribute("aria-pressed", "false");
  expect(graph.queryByRole("button", { name: "Move Workspace view contract" })).toBeNull();
});

test("nested SQLite groups grow below stationary headers", async () => {
  await page.viewport(1440, 900);
  await repository.run();
  const canvas = within(document.body);
  const map = within(canvas.getByRole("navigation", { name: "Code map" }));
  const graphElement = canvas.getByRole("region", { name: "Algorithm control flow" });
  const graph = within(graphElement);
  const viewport = graphElement.querySelector<HTMLElement>(".react-flow__viewport");
  if (!viewport) throw new Error("Missing canvas viewport");
  const header = (id: string) => graphElement.querySelector(`[data-id="${id}"] .posthog-flow-state`)!;
  const frame = (id: string) => graphElement.querySelector(`[data-id="expanded-${id}"] [data-flow-region]`)!;
  const keepsPosition = (element: Element, before: DOMRect) => {
    const after = element.getBoundingClientRect();
    expect(after.top).toBeCloseTo(before.top);
    expect(after.left).toBeCloseTo(before.left);
    expect(after.width).toBeCloseTo(before.width);
    return after;
  };

  await userEvent.click(map.getByRole("button", { name: "Expand Workspace SQLite" }));
  await userEvent.click(graph.getByRole("button", { name: "Fit control flow" }));
  const sqliteHeader = header("sqlite");
  const sqliteFrame = frame("sqlite");
  const initialHeader = sqliteHeader.getBoundingClientRect();
  const initialFrame = sqliteFrame.getBoundingClientRect();
  const initialViewport = viewport.style.transform;

  const transaction = graph.getByRole("button", { name: "Expand Queue starting map atomically" });
  await userEvent.click(transaction);
  await expect.element(transaction).toHaveAttribute("aria-expanded", "true");
  keepsPosition(sqliteHeader, initialHeader);
  expect(keepsPosition(sqliteFrame, initialFrame).bottom).toBeGreaterThan(initialFrame.bottom);
  expect(viewport.style.transform).toBe(initialViewport);
  await userEvent.click(transaction);
  expect(keepsPosition(sqliteFrame, initialFrame).bottom).toBeCloseTo(initialFrame.bottom);

  await userEvent.click(map.getByRole("button", { name: "Expand Workspaces, jobs and grants" }));
  const tablesHeader = header("work-tables");
  const tablesFrame = frame("work-tables");
  const tableHeaderBefore = tablesHeader.getBoundingClientRect();
  const tableFrameBefore = tablesFrame.getBoundingClientRect();
  const sqliteFrameBefore = keepsPosition(sqliteFrame, initialFrame);
  await userEvent.click(map.getByRole("button", { name: /^Expand analysis_job$/ }));
  keepsPosition(sqliteHeader, initialHeader);
  keepsPosition(tablesHeader, tableHeaderBefore);
  expect(keepsPosition(tablesFrame, tableFrameBefore).bottom).toBeGreaterThan(tableFrameBefore.bottom);
  expect(keepsPosition(sqliteFrame, initialFrame).bottom).toBeGreaterThan(sqliteFrameBefore.bottom);
  expect(viewport.style.transform).toBe(initialViewport);
});

test.each(workflow.states.filter(state => state.body))("$title keeps its headers stable and drags as a group", async root => {
  await page.viewport(1440, 900);
  await repository.run();
  const canvas = within(document.body);
  const map = within(canvas.getByRole("navigation", { name: "Code map" }));
  const graph = canvas.getByRole("region", { name: "Algorithm control flow" });
  const viewport = graph.querySelector<HTMLElement>(".react-flow__viewport")!;
  const card = (id: string) => graph.querySelector<HTMLElement>(`[data-id="${id}"] .posthog-flow-state`)!;
  const frame = (id: string) => graph.querySelector<HTMLElement>(`[data-id="expanded-${id}"] [data-flow-region]`)!;

  const open = (group: ExpandableState) => userEvent.click(map.getByRole("button", { name: `Expand ${group.title}` }));
  const close = (group: ExpandableState) => userEvent.click(map.getByRole("button", { name: `Collapse ${group.title}` }));
  function bounds(group: ExpandableState) {
    const header = card(group.id).getBoundingClientRect();
    const region = frame(group.id).getBoundingClientRect();
    return { top: header.top, left: header.left, width: header.width, bottom: region.bottom };
  }

  async function checkNestedGroups(group: ExpandableState, ancestors: readonly ExpandableState[]) {
    for (const nested of group.body?.states.filter(state => state.body) ?? []) {
      const parents = [...ancestors, group];
      const initial = parents.map(bounds);
      const view = viewport.style.transform;
      await open(nested);
      for (const [index, parent] of parents.entries()) {
        const after = bounds(parent);
        expect(after.top, parent.title).toBeCloseTo(initial[index].top);
        expect(after.left, parent.title).toBeCloseTo(initial[index].left);
        expect(after.width, parent.title).toBeCloseTo(initial[index].width);
        expect(after.bottom, parent.title).toBeGreaterThan(initial[index].bottom);
      }
      expect(viewport.style.transform).toBe(view);
      await checkNestedGroups(nested, parents);
      await close(nested);
      expect(parents.map(bounds)).toEqual(initial);
      expect(viewport.style.transform).toBe(view);
    }
  }

  async function dragGroup(group: ExpandableState, members: readonly HTMLElement[]) {
    const surface = within(card(group.id)).getByRole("button", { name: /^Focus .* on canvas$/ });
    const before = members.map(element => element.getBoundingClientRect());
    const view = viewport.style.transform;
    await userEvent.dragAndDrop(surface, surface, { sourcePosition: { x: 12, y: 8 }, targetPosition: { x: 42, y: 15 }, steps: 8 });
    const moved = members[0].getBoundingClientRect();
    const dx = moved.left - before[0].left;
    const dy = moved.top - before[0].top;
    expect(dx, group.title).toBeGreaterThan(0);
    expect(dy, group.title).toBeGreaterThan(0);
    for (const [index, member] of members.entries()) {
      const after = member.getBoundingClientRect();
      expect(after.left - before[index].left, group.title).toBeCloseTo(dx, 1);
      expect(after.top - before[index].top, group.title).toBeCloseTo(dy, 1);
    }
    expect(viewport.style.transform).toBe(view);
  }

  await open(root);
  await checkNestedGroups(root, []);
  const children = root.body!.states;
  const nested = children.find(child => child.body);
  if (nested) await open(nested);
  await userEvent.click(within(graph).getByRole("button", { name: "Fit control flow" }));
  const descendants = nested ? [frame(nested.id), ...nested.body!.states.map(child => card(child.id))] : [];
  if (nested) await dragGroup(nested, [card(nested.id), ...descendants]);
  await dragGroup(root, [card(root.id), frame(root.id), ...children.map(child => card(child.id)), ...descendants]);
});

test.each([
  { width: 320, rootId: "worker", nestedId: "dispatch" },
  { width: 390, rootId: "worker", nestedId: "dispatch" },
  { width: 390, rootId: "sqlite", nestedId: "setup-tx" },
])("mobile touch gestures work for $rootId at $width px", async ({ width, rootId, nestedId }) => {
  const chrome = cdp();
  await page.viewport(width, 844);
  await chrome.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
  try {
    expect(window.innerWidth).toBe(width);
    expect(navigator.maxTouchPoints).toBe(1);
    await repository.run();
    const canvas = within(document.body);
    const map = within(canvas.getByRole("navigation", { name: "Code map" }));
    const graph = canvas.getByRole("region", { name: "Algorithm control flow" });
    const controls = within(graph);
    const viewport = graph.querySelector<HTMLElement>(".react-flow__viewport")!;
    const card = (id: string) => graph.querySelector<HTMLElement>(`[data-id="${id}"] .posthog-flow-state`)!;
    const frame = (id: string) => graph.querySelector<HTMLElement>(`[data-id="expanded-${id}"] [data-flow-region]`)!;

    function runnerPoint(x: number, y: number) {
      // CDP input uses coordinates relative to the test runner's top-level page.
      const runnerFrame = window.frameElement?.getBoundingClientRect();
      return { x: x + (runnerFrame?.left ?? 0), y: y + (runnerFrame?.top ?? 0) };
    }

    function touchPoint(element: HTMLElement) {
      const { left, top, width, height } = element.getBoundingClientRect();
      const x = Math.round(left + width / 2);
      const y = Math.round(top + height / 2);
      expect(element.contains(document.elementFromPoint(x, y)), element.getAttribute("aria-label") ?? undefined).toBe(true);
      return runnerPoint(x, y);
    }

    async function tap(element: HTMLElement) {
      await chrome.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [touchPoint(element)] });
      await chrome.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    }

    async function drag(start: { x: number; y: number }) {
      await chrome.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [start] });
      for (let step = 1; step <= 8; step++) {
        await chrome.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: start.x + step * 4, y: start.y + step * 3 }] });
      }
      await chrome.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    }

    async function dragGroup(surface: HTMLElement, members: readonly HTMLElement[]) {
      const elements = [surface, ...members];
      const beforeDrag = elements.map(element => element.getBoundingClientRect());
      const canvasBounds = graph.getBoundingClientRect();
      const transform = viewport.style.transform;
      await drag(touchPoint(surface));
      const afterDrag = surface.getBoundingClientRect();
      const dx = afterDrag.left - beforeDrag[0].left;
      const dy = afterDrag.top - beforeDrag[0].top;
      expect(dx).toBeGreaterThan(0);
      expect(dy).toBeGreaterThan(0);
      for (const [index, member] of elements.entries()) {
        const after = member.getBoundingClientRect();
        expect(after.left - beforeDrag[index].left).toBeCloseTo(dx, 1);
        expect(after.top - beforeDrag[index].top).toBeCloseTo(dy, 1);
      }
      expect(graph.getBoundingClientRect().toJSON()).toEqual(canvasBounds.toJSON());
      expect(viewport.style.transform).toBe(transform);
    }

    const root = workflow.states.find(state => state.id === rootId)!;
    const children = root.body!.states;
    const nestedGroup = children.find(state => state.id === nestedId)!;
    await userEvent.click(map.getByRole("button", { name: `Expand ${root.title}` }));
    await userEvent.click(map.getByRole("button", { name: `Focus ${root.title} on canvas` }));
    graph.scrollIntoView({ block: "end" });
    const header = within(card(rootId)).getByRole("button", { name: /^Focus .* on canvas$/ });
    const groupFrame = frame(rootId);
    const nested = controls.getByRole("button", { name: `Expand ${nestedGroup.title}` });
    const headerBefore = header.getBoundingClientRect();
    const frameBefore = groupFrame.getBoundingClientRect();
    const view = viewport.style.transform;

    await tap(nested);
    await expect.element(nested).toHaveAttribute("aria-expanded", "true");
    expect(header.getBoundingClientRect().toJSON()).toEqual(headerBefore.toJSON());
    expect(groupFrame.getBoundingClientRect().bottom).toBeGreaterThan(frameBefore.bottom);
    expect(viewport.style.transform).toBe(view);
    await tap(nested);
    await expect.element(nested).toHaveAttribute("aria-expanded", "false");
    expect(header.getBoundingClientRect().toJSON()).toEqual(headerBefore.toJSON());
    expect(groupFrame.getBoundingClientRect().toJSON()).toEqual(frameBefore.toJSON());
    expect(viewport.style.transform).toBe(view);

    await tap(nested);
    await expect.element(nested).toHaveAttribute("aria-expanded", "true");
    const nestedMembers = [frame(nestedId), ...nestedGroup.body!.states.map(state => card(state.id))];
    const nestedHeader = within(card(nestedId)).getByRole("button", { name: /^Focus .* on canvas$/ });
    await dragGroup(nestedHeader, nestedMembers);
    expect(header.getBoundingClientRect().left).toBeCloseTo(headerBefore.left);
    expect(header.getBoundingClientRect().top).toBeCloseTo(headerBefore.top);
    await dragGroup(header, [groupFrame, ...children.map(state => card(state.id)), ...nestedMembers]);

    const pane = graph.querySelector<HTMLElement>(".react-flow__pane")!;
    const { left, top, bottom } = pane.getBoundingClientRect();
    const emptyX = Math.ceil(left) + 10;
    let emptyY = Math.max(0, Math.ceil(top)) + 10;
    while (emptyY < Math.min(bottom, window.innerHeight) - 30 && document.elementFromPoint(emptyX, emptyY) !== pane) {
      emptyY += 10;
    }
    expect(document.elementFromPoint(emptyX, emptyY)).toBe(pane);
    const beforePan = new DOMMatrixReadOnly(viewport.style.transform);
    const headerBeforePan = header.getBoundingClientRect();
    await drag(runnerPoint(emptyX, emptyY));
    const afterPan = new DOMMatrixReadOnly(viewport.style.transform);
    const panX = afterPan.e - beforePan.e;
    const panY = afterPan.f - beforePan.f;
    expect(panX).toBeGreaterThan(0);
    expect(panY).toBeGreaterThan(0);
    expect(afterPan.a).toBe(beforePan.a);
    expect(header.getBoundingClientRect().left - headerBeforePan.left).toBeCloseTo(panX, 1);
    expect(header.getBoundingClientRect().top - headerBeforePan.top).toBeCloseTo(panY, 1);
  } finally {
    await chrome.send("Emulation.setTouchEmulationEnabled", { enabled: false });
    await page.viewport(1280, 800);
  }
});

test("pinching over a group header zooms around the fingers and leaves the canvas ready to pan", async () => {
  const chrome = cdp();
  await page.viewport(390, 844);
  await chrome.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 2 });
  try {
    await repository.run();
    const canvas = within(document.body);
    const map = within(canvas.getByRole("navigation", { name: "Code map" }));
    await userEvent.click(map.getByRole("button", { name: "Expand Analysis worker" }));
    await userEvent.click(map.getByRole("button", { name: "Focus Analysis worker on canvas" }));
    const graph = canvas.getByRole("region", { name: "Algorithm control flow" });
    graph.scrollIntoView({ block: "end" });

    const header = within(graph).getByRole("button", { name: "Focus Background Node.js process Analysis worker on canvas" });
    const pane = graph.querySelector<HTMLElement>(".react-flow__pane")!;
    const viewport = graph.querySelector<HTMLElement>(".react-flow__viewport")!;
    const transforms = () => [...graph.querySelectorAll<HTMLElement>(".react-flow__node")].map(node => node.style.transform);
    const positions = transforms();
    const bounds = header.getBoundingClientRect();
    const x = Math.round(bounds.left + bounds.width / 2 - 22);
    const y = Math.round(bounds.top + bounds.height / 2);
    const runner = window.frameElement?.getBoundingClientRect();
    const point = (x: number, y: number, id: number) => ({ x: x + (runner?.left ?? 0), y: y + (runner?.top ?? 0), id });
    const contacts = (radius: number, shift = 0) => [point(x - radius + shift, y, 0), point(x + radius + shift, y, 1)];
    expect(header.contains(document.elementFromPoint(x - 26, y))).toBe(true);
    expect(header.contains(document.elementFromPoint(x + 26, y))).toBe(true);
    const before = new DOMMatrixReadOnly(viewport.style.transform);

    await chrome.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: contacts(26) });
    for (let radius = 27; radius <= 36; radius++) {
      await chrome.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: contacts(radius, radius - 26) });
      expect(transforms()).toEqual(positions);
    }
    await chrome.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    const zoomed = new DOMMatrixReadOnly(viewport.style.transform);
    expect(zoomed.a).toBeGreaterThan(before.a);
    const localX = x - pane.getBoundingClientRect().left;
    const localY = y - pane.getBoundingClientRect().top;
    expect((localX + 10 - zoomed.e) / zoomed.a).toBeCloseTo((localX - before.e) / before.a, 1);
    expect((localY - zoomed.f) / zoomed.a).toBeCloseTo((localY - before.f) / before.a, 1);
    expect(transforms()).toEqual(positions);

    const panX = Math.ceil(pane.getBoundingClientRect().left) + 10;
    let panY = Math.ceil(pane.getBoundingClientRect().top) + 10;
    while (panY < Math.min(pane.getBoundingClientRect().bottom, window.innerHeight) - 30 && document.elementFromPoint(panX, panY) !== pane) {
      panY += 10;
    }
    expect(document.elementFromPoint(panX, panY)).toBe(pane);
    await chrome.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point(panX, panY, 0)] });
    await chrome.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [point(panX + 30, panY + 24, 0)] });
    await chrome.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    const panned = new DOMMatrixReadOnly(viewport.style.transform);
    expect(panned.e - zoomed.e).toBeCloseTo(30, 1);
    expect(panned.f - zoomed.f).toBeCloseTo(24, 1);
    expect(panned.a).toBe(zoomed.a);
    expect(transforms()).toEqual(positions);
  } finally {
    await chrome.send("Emulation.setTouchEmulationEnabled", { enabled: false });
    await page.viewport(1280, 800);
  }
});

test("all nested repository nodes contain their controls on desktop and phone", async () => {
  await page.viewport(1440, 900);
  try {
    await repository.run();
    const canvas = within(document.body);
    const map = within(canvas.getByRole("navigation", { name: "Code map" }));
    const graph = canvas.getByRole("region", { name: "Algorithm control flow" });
    const collapsedCount = graph.querySelectorAll(".posthog-flow-state").length;
    await expect.element(map.getByRole("button", { name: "Expand Narys web server" })).toBeVisible();

    let branch = map.queryAllByRole("button", { name: /^Expand / })[0];
    while (branch) {
      await userEvent.click(branch);
      await expect.element(branch).toHaveAttribute("aria-expanded", "true");
      branch = map.queryAllByRole("button", { name: /^Expand / })[0];
    }

    expect(graph.querySelectorAll(".posthog-flow-state").length).toBeGreaterThan(collapsedCount);
    expect(canvasControlOverflows(graph)).toEqual([]);

    for (const width of [1024, 320]) {
      await page.viewport(width, 720);
      expect(canvasControlOverflows(graph)).toEqual([]);
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
      for (const option of map.getAllByRole("radio")) {
        expect(option.getBoundingClientRect().height).toBeLessThanOrEqual(32);
      }
    }
  } finally {
    await page.viewport(1280, 800);
  }
}, 30_000);

test("focusing or inspecting a node highlights its visible container", async () => {
  await repository.run();
  const canvas = within(document.body);
  const map = within(canvas.getByRole("navigation", { name: "Code map" }));
  const graph = canvas.getByRole("region", { name: "Algorithm control flow" });
  const graphControls = within(graph);
  const region = (id: string) => {
    const frame = graph.querySelector<HTMLElement>(`[data-id="expanded-${id}"] [data-flow-region]`);
    if (!frame) throw new Error(`Missing expanded frame for ${id}`);
    return frame;
  };

  await userEvent.click(map.getByRole("button", { name: "Expand GitHub" }));
  await userEvent.click(map.getByRole("button", { name: "Expand Narys web server" }));
  const github = region("github");
  const server = region("server");
  const githubCard = graph.querySelector<HTMLElement>('[data-id="github"] .posthog-flow-state');
  if (!githubCard) throw new Error("Missing GitHub card");
  const card = githubCard.getBoundingClientRect();
  const frame = github.getBoundingClientRect();
  expect(card.top).toBeCloseTo(frame.top);
  expect(card.left).toBeCloseTo(frame.left);
  expect(card.width).toBeCloseTo(frame.width);

  await userEvent.click(graphControls.getByRole("button", { name: "Focus External system GitHub on canvas" }));
  await expect.element(github).toHaveAttribute("data-region-emphasis", "active");
  await expect.element(githubCard).toHaveTextContent("External system GitHub");
  expect(github.textContent).toBe("");
  expect(github.closest(".react-flow__node")?.classList.contains("posthog-flow-dimmed")).toBe(false);
  expect(server.closest(".react-flow__node")?.classList.contains("posthog-flow-dimmed")).toBe(true);

  await userEvent.click(map.getByRole("button", { name: "Focus GitHub sign-in and repository access on canvas" }));
  await expect.element(github).toHaveAttribute("aria-current", "true");
  const shortcut = graphControls.getByRole("button", { name: "Calls GitHub sign-in and repository access" });
  await expect.element(shortcut).toHaveAttribute("aria-description", "Go to GitHub sign-in and repository access");

  await userEvent.click(graphControls.getByRole("button", { name: "Inspect Sign in and check access" }));
  await expect.element(server).toHaveAttribute("data-region-emphasis", "active");
  await expect.element(github).not.toHaveAttribute("data-region-emphasis");
  await userEvent.click(canvas.getByRole("button", { name: "Close inspector" }));
  await expect.element(github).toHaveAttribute("data-region-emphasis", "active");

  await userEvent.click(map.getByRole("button", { name: "Expand POST /api/workspaces/{workspaceId}/setup" }));
  await userEvent.click(map.getByRole("button", { name: "Focus Validate the setup request on canvas" }));
  await expect.element(region("setup")).toHaveAttribute("data-region-emphasis", "active");
  await expect.element(server).toHaveAttribute("data-region-emphasis", "ancestor");

  await userEvent.click(graphControls.getByRole("button", { name: "Clear focus" }));
  expect(graph.querySelector("[data-region-emphasis]")).toBeNull();
});
