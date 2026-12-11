import type { Decorator } from "@storybook/react-vite";
import { withCanvasTheme } from "../component-preview";

export const withPrimitivePreview: Decorator = (Story, context) =>
  withCanvasTheme(() => <div className="narys-primitive-preview"><Story /></div>, context);
