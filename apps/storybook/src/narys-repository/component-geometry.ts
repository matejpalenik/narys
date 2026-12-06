const pixelTolerance = 1;

function contains(outer: DOMRect, inner: DOMRect) {
  return inner.left >= outer.left - pixelTolerance && inner.right <= outer.right + pixelTolerance &&
    inner.top >= outer.top - pixelTolerance && inner.bottom <= outer.bottom + pixelTolerance;
}

function overlaps(a: DOMRect, b: DOMRect) {
  return Math.min(a.right, b.right) - Math.max(a.left, b.left) > pixelTolerance &&
    Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > pixelTolerance;
}

export function canvasControlOverflows(graph: HTMLElement): string[] {
  const issues: string[] = [];
  for (const card of graph.querySelectorAll<HTMLElement>(".posthog-flow-state")) {
    const bounds = card.getBoundingClientRect();
    const controls = Array.from(card.querySelectorAll<HTMLButtonElement>("button"))
      .filter(control => !control.closest('[role="dialog"]'))
      .map(control => ({
        control,
        bounds: control.getBoundingClientRect(),
        name: control.getAttribute("aria-label") ?? control.textContent?.trim() ?? "button",
      }));
    for (const [index, item] of controls.entries()) {
      if (!contains(bounds, item.bounds)) issues.push(`${item.name} extends outside its node`);
      for (const part of item.control.querySelectorAll("span, strong, small, svg")) {
        if (!contains(item.bounds, part.getBoundingClientRect())) {
          issues.push(`${part.tagName.toLowerCase()} extends outside ${item.name}`);
        }
      }
      for (const other of controls.slice(index + 1)) {
        if (overlaps(item.bounds, other.bounds)) issues.push(`${item.name} overlaps ${other.name}`);
      }
    }
  }
  return issues;
}
