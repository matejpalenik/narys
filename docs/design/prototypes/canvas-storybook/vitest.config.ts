import { storybookTest } from "@storybook/addon-vitest/vitest-plugin";
import tailwindcss from "@tailwindcss/vite";
import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";

const chromium = (options?: Parameters<typeof playwright>[0]) => ({
  enabled: true,
  headless: true,
  provider: playwright(options),
  instances: [{ browser: "chromium" as const }],
});

export default defineConfig({
  resolve: { dedupe: ["react", "react-dom", "react-intl", "@ui-sdk/react"] },
  optimizeDeps: { include: ["@ui-sdk/react/popover"] },
  test: {
    projects: [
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
