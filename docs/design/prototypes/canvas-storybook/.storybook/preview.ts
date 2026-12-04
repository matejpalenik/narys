import type { Preview } from "@storybook/react-vite";
import "@fontsource-variable/geist";
import "@xyflow/react/dist/style.css";
import "../src/workspace.css";
import "../src/schematic.css";
import "../src/narys-repository/Primitives/primitives.css";
import "../src/narys-repository/Primitives/carbon.css";
import { localeNames, locales } from "../src/narys-repository/messages";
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
    options: { storySort: { order: ["Narys", ["Architecture Canvas", "Primitives", "Components", "Illustrations", "Archive (deprecated)"]] } },
  },
};

export default preview;
