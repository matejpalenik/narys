import { createRequire } from 'node:module';
import { storybookTest } from "@storybook/addon-vitest/vitest-plugin";
import tailwindcss from "@tailwindcss/vite";
import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";

const requireFromUi = createRequire(import.meta.resolve('@narys/ui/legacy/workspace/projection-canvas/contracts'));

const chromium = (options?: Parameters<typeof playwright>[0]) => ({
  enabled: true,
  headless: true,
  provider: playwright(options),
  instances: [{ browser: "chromium" as const }],
});

export default defineConfig({
  resolve: { dedupe: ["react", "react-dom", "react-intl", "@ui-sdk/react"] },
  optimizeDeps: {
    include: [
      "@ui-sdk/react/agent",
      "@ui-sdk/react/alert-dialog",
      "@ui-sdk/react/avatar",
      "@ui-sdk/react/button",
      "@ui-sdk/react/calendar",
      "@ui-sdk/react/checkbox",
      "@ui-sdk/react/collapsible",
      "@ui-sdk/react/combobox",
      "@ui-sdk/react/dialog",
      "@ui-sdk/react/input",
      "@ui-sdk/react/menu",
      "@ui-sdk/react/otp-input",
      "@ui-sdk/react/popover",
      "@ui-sdk/react/primitive",
      "@ui-sdk/react/progress",
      "@ui-sdk/react/radio",
      "@ui-sdk/react/select",
      "@ui-sdk/react/separator",
      "@ui-sdk/react/shortcuts",
      "@ui-sdk/react/slider",
      "@ui-sdk/react/switch",
      "@ui-sdk/react/tabs",
      "@ui-sdk/react/toast",
      "@ui-sdk/react/tooltip",
      "react-email",
      requireFromUi.resolve('ajv/dist/2020'),
      requireFromUi.resolve('class-variance-authority'),
      requireFromUi.resolve('cn'),
    ],
  },
  test: {
    projects: [
      {
        extends: true,
        test: { name: "golden-contract", include: ["src/golden/*.test.ts"], testTimeout: 15_000 },
      },
      {
        extends: true,
        plugins: [storybookTest({ tags: { include: ["narys-catalog"] } })],
        test: {
          name: "storybook",
          browser: {
            ...chromium(),
            instances: [
              { browser: "chromium", name: "storybook-desktop", viewport: { width: 1440, height: 900 } },
              { browser: "chromium", name: "storybook-narrow", viewport: { width: 320, height: 720 } },
            ],
          },
        },
      },
      {
        extends: true,
        plugins: [tailwindcss()],
        oxc: { jsx: { runtime: "automatic" } },
        test: {
          name: "repository-localization",
          include: ["src/narys-repository/*.test.tsx"],
          browser: chromium({ contextOptions: { forcedColors: "active", reducedMotion: "reduce" } }),
        },
      },
    ],
  },
});
