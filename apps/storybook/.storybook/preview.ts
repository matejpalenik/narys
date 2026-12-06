import type { Preview } from "@storybook/react-vite";
import "@fontsource-variable/geist";
import "@xyflow/react/dist/style.css";
import "@narys/ui/globals.css";
import "@narys/ui/legacy/styles/catalog-workspace.css";
import "@narys/ui/legacy/styles/catalog-schematic.css";
import "@narys/ui/legacy/workspace/repository-canvas/narys-repository/Primitives/primitives.css";
import "@narys/ui/legacy/workspace/repository-canvas/narys-repository/Primitives/carbon.css";
import { localeNames, locales } from "@narys/ui/legacy/workspace/repository-canvas/narys-repository/messages";
import { withRepositoryLocale } from "./repository-locale";
import { verifyCatalogLayout } from "./verify-catalog-layout";

const preview: Preview = {
  decorators: [withRepositoryLocale],
  afterEach: verifyCatalogLayout,
  initialGlobals: { locale: "en" },
  globalTypes: {
    locale: {
      name: "Language",
      toolbar: { icon: "globe", dynamicTitle: true, items: locales.map(value => ({ value, title: localeNames[value] })) },
    },
  },
  parameters: {
    a11y: { test: "error" },
    layout: "fullscreen",
    options: { storySort: { order: ["Narys", ["Architecture Canvas", "Primitives", "Components", "Illustrations"]] } },
  },
};

export default preview;
