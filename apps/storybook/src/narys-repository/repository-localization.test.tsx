import { composeStory, setProjectAnnotations } from "@storybook/react-vite";
import { createIntl } from "react-intl";
import { within } from "storybook/test";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import preview from "../../.storybook/preview";
import * as localization from "./Components/RepositoryLocalization.stories";
import { locales, messages } from "@narys/ui/legacy/workspace/repository-canvas/narys-repository/messages";

setProjectAnnotations(preview);
const czechOverview = composeStory({ ...localization.Czech, play: undefined }, localization.default);

test("each locale formats every interface message", () => {
  for (const locale of locales) {
    const intl = createIntl({
      locale, messages: messages[locale], onError: error => { throw error; },
    });
    for (const id of Object.keys(messages.en)) {
      expect(intl.formatMessage({ id }, {
        title: "ArchitectureWorkspace", path: "src/app.ts", revision: "f262cd0",
        count: 2, total: 698, from: "Server", to: "Worker", relation: "Calls", code: chunks => chunks.join(""),
      })).toMatch(/\S/);
    }
  }

  const czech = createIntl({ locale: "cs", messages: messages.cs });
  for (const [count, expected] of [[0, "0 souborů"], [1, "1 soubor"], [2, "2 soubory"], [5, "5 souborů"]] as const) {
    expect(czech.formatMessage({ id: "filesCount" }, { count })).toBe(expected);
  }
});

test("keyboard focus stays visible at 320 CSS pixels with forced colors and reduced motion", async () => {
  await page.viewport(320, 640);
  try {
    await czechOverview.run();
    expect(window.matchMedia("(forced-colors: active)").matches).toBe(true);
    expect(window.matchMedia("(prefers-reduced-motion: reduce)").matches).toBe(true);
    const canvas = within(document.body);
    const inspect = canvas.getByRole("button", { name: "Prozkoumat: Narys web server" });
    expect(getComputedStyle(inspect).transitionDuration).toBe("0s");
    inspect.focus();
    await userEvent.keyboard("{Enter}");
    const inspector = within(canvas.getByRole("complementary", { name: "Narys web server" }));
    const heading = inspector.getByRole("heading", { name: "Narys web server" });
    await expect.element(heading).toHaveFocus();
    expect(getComputedStyle(heading).outlineStyle).toBe("solid");
    const bounds = heading.getBoundingClientRect();
    expect(bounds.top).toBeGreaterThanOrEqual(0);
    expect(bounds.bottom).toBeLessThanOrEqual(window.innerHeight);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
    const close = inspector.getByRole("button", { name: "Zavřít inspektor" });
    const target = close.getBoundingClientRect();
    expect(Math.min(target.width, target.height)).toBeGreaterThanOrEqual(24);
    await userEvent.keyboard("{Escape}");
    await expect.element(inspect).toHaveFocus();

    await userEvent.click(canvas.getByRole("button", { name: "Posunout zobrazení" }));
    const panRight = canvas.getByRole("button", { name: "Posunout zobrazení doprava" });
    for (let step = 0; step < 5; step++) await userEvent.click(panRight);
    await userEvent.keyboard("{Escape}");
    const skip = canvas.getByRole("link", { name: "Přejít na graf" });
    skip.focus();
    await userEvent.keyboard("{Enter}");
    const graph = canvas.getByRole("region", { name: "Tok řízení algoritmu" });
    const firstMove = within(graph).getByRole("button", { name: "Přesunout: Workspace in the browser" });
    await userEvent.tab();
    await expect.element(firstMove).toHaveFocus();
    await expect.poll(() => {
      const area = graph.getBoundingClientRect();
      const button = firstMove.getBoundingClientRect();
      return button.left >= area.left && button.right <= area.right;
    }).toBe(true);
  } finally {
    await page.viewport(1280, 800);
  }
});

test("the localized file index and inspector reflow across phone and tablet breakpoints", async () => {
  await czechOverview.run();
  const canvas = within(document.body);
  const map = within(canvas.getByRole("navigation", { name: "Mapa kódu" }));
  await userEvent.click(map.getByRole("button", { name: "Zaměřit na mapě: Narys web server" }));
  const inspect = canvas.getByRole("button", { name: "Prozkoumat zaměřenou komponentu: Narys web server" });
  await userEvent.click(inspect);
  const inspector = canvas.getByRole("complementary", { name: "Narys web server" });
  try {
    for (const width of [390, 768, 1024]) {
      await page.viewport(width, 720);
      expect(document.documentElement.clientWidth).toBe(width);
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
      const bounds = inspector.getBoundingClientRect();
      expect(bounds.left).toBeGreaterThanOrEqual(0);
      expect(bounds.right).toBeLessThanOrEqual(width);
      const navigation = canvas.getByRole("navigation", { name: "Mapa kódu" });
      expect(navigation.scrollWidth).toBeLessThanOrEqual(navigation.clientWidth + 1);
    }
    await userEvent.click(map.getByRole("radio", { name: "Soubory" }));
    const filter = map.getByRole("searchbox", { name: "Hledat ve verzovaných souborech" });
    await userEvent.type(filter, "workspace-runtime.ts");
    await expect.element(map.getByRole("link", { name: /workspace-runtime.ts/ })).toBeVisible();
  } finally {
    await page.viewport(1280, 800);
  }
});
