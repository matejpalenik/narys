import { expect } from "storybook/test";
import type { AfterEach } from "storybook/internal/types";

export const verifyCatalogLayout: AfterEach = async ({ canvasElement, tags, viewMode }) => {
  if (viewMode !== "story" || !tags.includes("narys-catalog")) return;
  const root = canvasElement.ownerDocument.documentElement;
  await expect(root.scrollWidth, "The preview stays within its viewport").toBeLessThanOrEqual(root.clientWidth + 1);
};
