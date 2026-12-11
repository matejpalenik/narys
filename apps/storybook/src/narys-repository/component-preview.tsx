import type { Decorator } from "@storybook/react-vite";
import { CanvasTheme } from "@narys/ui/legacy/catalog/component-preview";

export const withCanvasTheme: Decorator = Story => (
  <CanvasTheme>
    <Story />
  </CanvasTheme>
);
