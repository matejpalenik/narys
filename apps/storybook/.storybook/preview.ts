import type { Preview } from "@storybook/react-vite";
import "@fontsource-variable/geist";
import "@xyflow/react/dist/style.css";
import "@narys/ui/globals.css";
import "@narys/ui/legacy/styles/catalog-workspace.css";
import "@narys/ui/legacy/styles/catalog-schematic.css";
import "@narys/ui/legacy/workspace/repository-canvas/narys-repository/Primitives/primitives.css";
import "@narys/ui/legacy/workspace/repository-canvas/narys-repository/Primitives/carbon.css";
import "../src/better-auth-ui/preview.css";
import "./preview-theme.css";
import { localeNames, locales } from "@narys/ui/legacy/workspace/repository-canvas/narys-repository/messages";
import { withRepositoryLocale } from "./repository-locale";
import { withCatalogTheme } from "./preview-theme";
import { verifyCatalogLayout } from "./verify-catalog-layout";

const preview: Preview = {
  decorators: [withCatalogTheme, withRepositoryLocale],
  beforeEach: ({ title }) => {
    if (!title.includes("/Better Auth/")) return;
    const root = document.documentElement;
    root.setAttribute("data-better-auth-preview", "");
    return () => root.removeAttribute("data-better-auth-preview");
  },
  afterEach: verifyCatalogLayout,
  initialGlobals: { locale: "en", theme: "light" },
  globalTypes: {
    theme: {
      name: "Theme",
      toolbar: {
        title: "Theme",
        icon: "contrast",
        items: [
          { value: "light", title: "Light" },
          { value: "dark", title: "Dark" },
          { value: "system", title: "System" },
        ],
      },
    },
    locale: {
      name: "Language",
      toolbar: { icon: "globe", dynamicTitle: true, items: locales.map(value => ({ value, title: localeNames[value] })) },
    },
  },
  parameters: {
    a11y: { test: "error" },
    layout: "fullscreen",
    options: { storySort: { order: ["Narys", ["Architecture Canvas", "Primitives", "Components", "Screens", "Illustrations"]] } },
  },
};

export default preview;
